/**
 * Holds the companion credential and calls Athena.
 * The retailer page never receives the token. Organization id is not sent.
 * Pairing and observation payloads go only to an approved Athena origin.
 *
 * Acquisition lifecycle is supervised here because a destroyed retailer content script
 * cannot run its own finally handler. State lives in assignment-scoped storage.
 * chrome.alarms is the supported wake after a service worker is suspended.
 * The alarm does not keep the worker alive and does not extend a collection deadline.
 */

import { acceptCompanionPairing, approvedAthenaOrigin, companionApiDestination } from "./athenaOrigin";
import { acceptedCompanionLanguage } from "./copy";
import { confirmCompanionFinish } from "./finalization";
import { LANGUAGE_KEY } from "./model";
import { ACQUISITION_TIMEOUTS_MS, fetchWithTimeout, isAcquisitionRequestError } from "./requestBounds";
import {
  diagnosticStorageKey,
  mergeDiagnostic,
  parseSupervision,
  planCollectionSupervision,
  sessionFromResponse,
  SUPERVISION_ALARM,
  SUPERVISION_STORAGE_KEY,
  type SupervisionEvent,
  type SupervisionRecord,
} from "./supervision";

const STORAGE_KEY = "athenaCompanionCredential";

type StoredCredential = {
  token: string;
  athenaOrigin: string;
};

type ChromeMessage = {
  type?: string;
  token?: string;
  athenaOrigin?: string;
  language?: unknown;
  path?: string;
  method?: string;
  body?: unknown;
  timeoutMs?: unknown;
  record?: unknown;
  jobId?: unknown;
  sourceId?: unknown;
  generation?: unknown;
  at?: unknown;
};

type MessageSender = { tab?: { id?: number; url?: string }; url?: string };

type ChromeApi = {
  runtime: {
    onMessage: {
      addListener: (
        listener: (message: ChromeMessage, sender: MessageSender, sendResponse: (response: unknown) => void) => boolean | void,
      ) => void;
    };
    onInstalled: { addListener: (listener: () => void) => void };
    onStartup: { addListener: (listener: () => void) => void };
  };
  storage: {
    local: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
      remove: (keys: string) => Promise<void>;
    };
  };
  tabs: {
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
    onRemoved: { addListener: (listener: (tabId: number) => void) => void };
    onUpdated: { addListener: (listener: (tabId: number, changeInfo: { status?: string }) => void) => void };
  };
  alarms: {
    create: (name: string, info: { periodInMinutes: number }) => void;
    onAlarm: { addListener: (listener: (alarm: { name?: string }) => void) => void };
  };
};

function chromeApi(): ChromeApi {
  return (globalThis as unknown as { chrome: ChromeApi }).chrome;
}

function senderUrl(sender: MessageSender): string {
  return sender.tab?.url ?? sender.url ?? "";
}

function timeoutFor(path: string, requested: unknown): number {
  if (typeof requested === "number" && Number.isFinite(requested) && requested > 0) return requested;
  if (path.includes("/observations")) return ACQUISITION_TIMEOUTS_MS.batch;
  if (path.includes("/finish")) return ACQUISITION_TIMEOUTS_MS.finish;
  if (path.includes("/categories")) return ACQUISITION_TIMEOUTS_MS.categories;
  return ACQUISITION_TIMEOUTS_MS.session;
}

async function readLanguage(): Promise<string | null> {
  const stored = await chromeApi().storage.local.get(LANGUAGE_KEY);
  return acceptedCompanionLanguage(stored[LANGUAGE_KEY]);
}

async function rememberLanguage(value: unknown): Promise<void> {
  const language = acceptedCompanionLanguage(value);
  if (!language) return;
  await chromeApi().storage.local.set({ [LANGUAGE_KEY]: language });
}

async function readCredential(): Promise<StoredCredential | null> {
  const stored = await chromeApi().storage.local.get(STORAGE_KEY);
  const value = stored[STORAGE_KEY];
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<StoredCredential>;
  if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
  const origin = approvedAthenaOrigin(record.athenaOrigin);
  if (!origin) return null;
  return { token: record.token, athenaOrigin: origin };
}

async function callAthena(message: ChromeMessage): Promise<unknown> {
  const credential = await readCredential();
  if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
  const path = typeof message.path === "string" ? message.path : "";
  const destination = companionApiDestination(credential.athenaOrigin, path);
  if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
  const method = message.method === "POST" ? "POST" : "GET";
  try {
    const response = await fetchWithTimeout(
      destination,
      {
        method,
        headers: {
          Authorization: `Bearer ${credential.token}`,
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        body: method === "POST" ? JSON.stringify(message.body ?? {}) : undefined,
      },
      timeoutFor(path, message.timeoutMs),
    );
    return response.json();
  } catch (error) {
    const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
    return { ok: false, error: { code } };
  }
}

async function readSupervision(): Promise<SupervisionRecord | null> {
  const stored = await chromeApi().storage.local.get(SUPERVISION_STORAGE_KEY);
  return parseSupervision(stored[SUPERVISION_STORAGE_KEY]);
}

async function writeSupervision(record: SupervisionRecord): Promise<void> {
  await chromeApi().storage.local.set({ [SUPERVISION_STORAGE_KEY]: record });
}

function rememberAlarm(): void {
  chromeApi().alarms.create(SUPERVISION_ALARM, { periodInMinutes: 1 });
}

async function noteDiagnostic(record: SupervisionRecord, patch: Parameters<typeof mergeDiagnostic>[1]): Promise<void> {
  const key = diagnosticStorageKey(record.jobId, record.sourceId);
  const stored = await chromeApi().storage.local.get(key);
  await chromeApi().storage.local.set({ [key]: mergeDiagnostic(stored[key], patch) });
}

async function pingCollection(record: SupervisionRecord): Promise<boolean> {
  try {
    const response = await chromeApi().tabs.sendMessage(record.tabId, {
      type: "collection-ping",
      jobId: record.jobId,
      sourceId: record.sourceId,
      generation: record.generation,
    });
    const alive = response && typeof response === "object" ? (response as { alive?: unknown; generation?: unknown }) : null;
    return alive?.alive === true && alive.generation === record.generation;
  } catch {
    return false;
  }
}

let reconciling = false;

async function reconcile(event: SupervisionEvent, tabId?: number): Promise<void> {
  if (reconciling) return;
  reconciling = true;
  try {
    const record = await readSupervision();
    if (!record || record.phase === "settled" || record.phase === "interrupted") return;
    if ((event === "tab-removed" || event === "document-changed") && tabId !== record.tabId) return;
    const pingAlive = await pingCollection(record);
    if (pingAlive) return;
    const sessionResponse = await callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" });
    const plan = planCollectionSupervision({
      record,
      event,
      tabId,
      pingAlive,
      session: sessionFromResponse(sessionResponse),
    });
    if (plan.action === "retain") {
      await noteDiagnostic(record, {
        jobId: record.jobId,
        sourceId: record.sourceId,
        generation: record.generation,
        contextLost: pingAlive === false,
        stopReason: plan.reason,
      });
      return;
    }
    if (plan.action !== "finalize") return;
    const claimed = { ...record, phase: "finalizing" as const, finishAttempts: record.finishAttempts + 1 };
    await writeSupervision(claimed);
    const confirmation = await confirmCompanionFinish({
      send: () =>
        callAthena({
          type: "companion-api",
          path: "/api/monitor/companion/finish",
          method: "POST",
          timeoutMs: ACQUISITION_TIMEOUTS_MS.finish,
          body: {
            jobId: plan.jobId,
            sourceId: plan.sourceId,
            outcome: plan.outcome,
            categories: [],
            contract: record.contract,
          },
        }),
    });
    const latest = await readSupervision();
    if (!latest || latest.generation !== record.generation || latest.jobId !== record.jobId || latest.sourceId !== record.sourceId) {
      return;
    }
    const exhausted = claimed.finishAttempts >= 3 || confirmation.confirmed || confirmation.error != null;
    await writeSupervision({
      ...latest,
      finishAttempts: claimed.finishAttempts,
      phase: confirmation.confirmed || exhausted ? "interrupted" : "collecting",
    });
    await noteDiagnostic(record, {
      jobId: record.jobId,
      sourceId: record.sourceId,
      generation: record.generation,
      contextLost: true,
      stopReason: "context-lost",
      finalizationAttempted: true,
      finalizationStatus: confirmation.serverStatus,
      retailerTransition: confirmation.nextRetailer,
    });
  } finally {
    reconciling = false;
  }
}

chromeApi().runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "pair") {
    const paired = acceptCompanionPairing({
      senderUrl: senderUrl(sender),
      token: message.token,
      athenaOrigin: message.athenaOrigin,
    });
    if (!paired) {
      sendResponse({ ok: false });
      return false;
    }
    void Promise.all([
      chromeApi().storage.local.set({ [STORAGE_KEY]: paired }),
      rememberLanguage(message.language),
    ]).then(() => {
      sendResponse({ ok: true, connected: true });
    });
    return true;
  }
  if (message?.type === "revoke-local") {
    void chromeApi().storage.local.remove(STORAGE_KEY).then(() => sendResponse({ ok: true, connected: false }));
    return true;
  }
  if (message?.type === "connection-status") {
    void rememberLanguage(message.language).then(() => Promise.all([readCredential(), readLanguage()])).then(([credential, language]) => {
      sendResponse({
        ok: true,
        connected: credential != null,
        athenaOrigin: credential?.athenaOrigin ?? null,
        language,
      });
    });
    return true;
  }
  if (message?.type === "companion-api") {
    void callAthena(message).then(sendResponse);
    return true;
  }
  if (message?.type === "supervise-start") {
    const tabId = sender.tab?.id;
    const record = parseSupervision({ ...(message.record as object), tabId: tabId ?? 0 });
    if (!record || tabId == null) {
      sendResponse({ ok: false });
      return false;
    }
    void writeSupervision({ ...record, tabId, phase: "collecting" }).then(() => {
      rememberAlarm();
      sendResponse({ ok: true });
    });
    return true;
  }
  if (message?.type === "supervise-progress" || message?.type === "supervise-phase") {
    void readSupervision().then(async (current) => {
      const generation = typeof message.generation === "number" ? message.generation : null;
      const incoming = message.record ? parseSupervision(message.record) : null;
      const jobId = typeof message.jobId === "string" ? message.jobId : incoming?.jobId;
      const sourceId = typeof message.sourceId === "string" ? message.sourceId : incoming?.sourceId;
      const same =
        current &&
        current.jobId === jobId &&
        current.sourceId === sourceId &&
        (generation == null || current.generation === generation) &&
        (incoming == null || current.generation === incoming.generation);
      if (same && current) {
        const phase = incoming?.phase ?? current.phase;
        await writeSupervision({
          ...current,
          phase,
          lastProgressAt: typeof message.at === "string" ? message.at : new Date().toISOString(),
        });
      }
      sendResponse({ ok: true });
    });
    return true;
  }
  return false;
});

chromeApi().tabs.onRemoved.addListener((tabId) => {
  void reconcile("tab-removed", tabId);
});

chromeApi().tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "loading") return;
  void reconcile("document-changed", tabId);
});

chromeApi().alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SUPERVISION_ALARM) return;
  void reconcile("wake");
});

chromeApi().runtime.onInstalled.addListener(() => {
  rememberAlarm();
  void reconcile("wake");
});

chromeApi().runtime.onStartup.addListener(() => {
  rememberAlarm();
  void reconcile("wake");
});

rememberAlarm();

export {};
