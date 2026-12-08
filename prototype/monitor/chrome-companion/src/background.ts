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

import {
  CONNECTION_QUARANTINE_STORAGE_KEY,
  operationBlockedByQuarantine,
  parseConnectionQuarantine,
  type ConnectionQuarantine,
} from "../../../../lib/monitor/companionLogout";
import { acceptCompanionPairing, approvedAthenaOrigin, companionApiDestination } from "./athenaOrigin";
import { injectApprovedAthenaBridges } from "./bridgeInjection";
import { dispatchCompanionCommand, dispatchExtensionDiscovery, dispatchPopupCollection, type CompanionCommandDeps } from "./commandDispatch";
import { COLLECTION_OWNERSHIP_KEY, obsoleteCollectionRelease, parseCollectionOwnership } from "./collectionAdmission";
import { createBrowserCollectionController } from "./collectionRuntime";
import {
  activeCollectionFromSupervision,
  commandFailure,
  isCredentialId,
  legacyConnectionStatus,
  resolveLegacyPairing,
  retailerPermissionPatterns,
  safeRequestId,
  type CommandErrorCode,
  type RegisteredRetailerId,
  type RetailerPermissionState,
} from "./commandProtocol";
import { authorizeRegisteredDiscovery, DISCOVERY_FRESH_MS, OWNED_TAB_KEY, parseDiscoveryRun, type DiscoveryRunRecord } from "./discoveryControl";
import { runRegisteredRetailerOperation } from "./discoveryRuntime";
import { acceptedCompanionLanguage } from "./copy";
import { confirmCompanionFinish } from "./finalization";
import { LANGUAGE_KEY } from "./model";
import { ACQUISITION_TIMEOUTS_MS, fetchWithTimeout, isAcquisitionRequestError } from "./requestBounds";
import {
  commitTerminalSettlement,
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
const BOUND_ID_KEY = "athenaCompanionBoundCredentialId";
const PAIRING_GENERATION_KEY = "athenaCompanionPairingGeneration";
const DISCOVERY_KEY = "athenaCompanionDiscoveryRun";

type StoredCredential = {
  token: string;
  athenaOrigin: string;
};

type ChromeMessage = {
  type?: string;
  token?: string;
  athenaOrigin?: string;
  language?: unknown;
  protocol?: unknown;
  requestId?: unknown;
  command?: unknown;
  payload?: unknown;
  path?: string;
  method?: string;
  body?: unknown;
  timeoutMs?: unknown;
  record?: unknown;
  jobId?: unknown;
  sourceId?: unknown;
  generation?: unknown;
  at?: unknown;
  tabId?: unknown;
};

type MessageSender = { tab?: { id?: number; url?: string }; url?: string };

type ChromeApi = {
  runtime: {
    onMessage: {
      addListener: (
        listener: (message: ChromeMessage, sender: MessageSender, sendResponse: (response: unknown) => void) => boolean | void,
      ) => void;
    };
    onInstalled: { addListener: (listener: (details?: { reason?: string }) => void) => void };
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
    query: (query: { url: string[] }) => Promise<Array<{ id?: number; url?: string }>>;
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
    onRemoved: { addListener: (listener: (tabId: number) => void) => void };
    onUpdated: { addListener: (listener: (tabId: number, changeInfo: { status?: string }) => void) => void };
  };
  scripting?: {
    executeScript: (details: { target: { tabId: number }; files: string[]; world?: "MAIN" | "ISOLATED" }) => Promise<unknown>;
  };
  alarms: {
    create: (name: string, info: { periodInMinutes: number }) => void;
    onAlarm: { addListener: (listener: (alarm: { name?: string }) => void) => void };
  };
  permissions?: {
    contains: (permissions: { origins: string[] }) => Promise<boolean>;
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

async function readQuarantine(): Promise<ConnectionQuarantine | null> {
  const stored = await chromeApi().storage.local.get(CONNECTION_QUARANTINE_STORAGE_KEY);
  return parseConnectionQuarantine(stored[CONNECTION_QUARANTINE_STORAGE_KEY]);
}

async function writeQuarantine(record: ConnectionQuarantine | null): Promise<void> {
  if (!record) {
    await chromeApi().storage.local.remove(CONNECTION_QUARANTINE_STORAGE_KEY);
    return;
  }
  await chromeApi().storage.local.set({ [CONNECTION_QUARANTINE_STORAGE_KEY]: record });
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

/**
 * Binding needs the Athena session and the companion bearer on one request.
 * Extension fetches with host permission and credentials include carry the
 * existing SameSite=Lax session cookies, including HttpOnly cookies.
 * The bearer stays in this service worker. It is not returned to the page.
 */
async function callBinding(): Promise<unknown> {
  if (operationBlockedByQuarantine(await readQuarantine())) {
    return { ok: false, error: { code: "CREDENTIAL_QUARANTINED" } };
  }
  const credential = await readCredential();
  if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
  const destination = companionApiDestination(credential.athenaOrigin, "/api/monitor/companion/binding");
  if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
  try {
    const response = await fetchWithTimeout(
      destination,
      {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: { Authorization: `Bearer ${credential.token}` },
      },
      ACQUISITION_TIMEOUTS_MS.session,
    );
    return response.json();
  } catch (error) {
    const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
    return { ok: false, error: { code } };
  }
}

/**
 * Release uses the stored bearer and the Athena session together.
 * The bearer is not returned to the page. A body credential id is not sent.
 */
async function callRelease(): Promise<unknown> {
  const credential = await readCredential();
  if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
  const destination = companionApiDestination(credential.athenaOrigin, "/api/monitor/companion/connection/release");
  if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
  try {
    const response = await fetchWithTimeout(
      destination,
      {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${credential.token}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      },
      6_000,
    );
    return response.json();
  } catch (error) {
    const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
    return { ok: false, error: { code } };
  }
}

function haltCollector(): void {
  void (async () => {
    const [stored, supervision] = await Promise.all([chromeApi().storage.local.get(OWNED_TAB_KEY), readSupervision()]);
    const ids = new Set<number>();
    const owned = stored[OWNED_TAB_KEY];
    if (owned && typeof owned === "object") {
      const tabId = (owned as { tabId?: unknown }).tabId;
      if (typeof tabId === "number" && Number.isInteger(tabId) && tabId >= 0) ids.add(tabId);
    }
    if (supervision && (supervision.phase === "collecting" || supervision.phase === "finalizing") && supervision.tabId >= 0) {
      ids.add(supervision.tabId);
    }
    await Promise.all(
      [...ids].map((tabId) => chromeApi().tabs.sendMessage(tabId, { type: "halt-collection" }).catch(() => undefined)),
    );
  })();
}

async function callAthena(message: ChromeMessage): Promise<unknown> {
  if (operationBlockedByQuarantine(await readQuarantine())) {
    return { ok: false, error: { code: "CREDENTIAL_QUARANTINED" } };
  }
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

async function applyTerminalSettlement(expected: SupervisionRecord): Promise<void> {
  const latest = await readSupervision();
  const settled = commitTerminalSettlement({
    latest,
    expectedJobId: expected.jobId,
    expectedSourceId: expected.sourceId,
    expectedGeneration: expected.generation,
    collectorAlive: false,
  });
  if (!settled) return;
  const stored = await chromeApi().storage.local.get(COLLECTION_OWNERSHIP_KEY);
  const ownership = parseCollectionOwnership(stored[COLLECTION_OWNERSHIP_KEY]);
  const requestId = ownership?.requestId ?? null;
  const release = obsoleteCollectionRelease({
    ownership,
    jobId: expected.jobId,
    sourceId: expected.sourceId,
    generation: expected.generation,
    collectorAlive: false,
  });
  const again = await readSupervision();
  if (
    !commitTerminalSettlement({
      latest: again,
      expectedJobId: expected.jobId,
      expectedSourceId: expected.sourceId,
      expectedGeneration: expected.generation,
      collectorAlive: false,
    })
  ) {
    return;
  }
  await writeSupervision(settled);
  if (release !== "release") return;
  const freshStored = await chromeApi().storage.local.get(COLLECTION_OWNERSHIP_KEY);
  const fresh = parseCollectionOwnership(freshStored[COLLECTION_OWNERSHIP_KEY]);
  if ((fresh?.requestId ?? null) !== requestId) return;
  if (
    obsoleteCollectionRelease({
      ownership: fresh,
      jobId: expected.jobId,
      sourceId: expected.sourceId,
      generation: expected.generation,
      collectorAlive: false,
    }) !== "release"
  ) {
    return;
  }
  await chromeApi().storage.local.remove(COLLECTION_OWNERSHIP_KEY);
}

async function reconcileConfirmedSession(sessionResponse: unknown): Promise<void> {
  const record = await readSupervision();
  if (!record || (record.phase !== "collecting" && record.phase !== "finalizing")) return;
  const plan = planCollectionSupervision({
    record,
    event: "wake",
    pingAlive: await pingCollection(record),
    session: sessionFromResponse(sessionResponse),
  });
  if (plan.action !== "settle-terminal") return;
  await applyTerminalSettlement(record);
}

async function reconcile(event: SupervisionEvent, tabId?: number): Promise<void> {
  if (reconciling) return;
  if (operationBlockedByQuarantine(await readQuarantine())) return;
  reconciling = true;
  try {
    const record = await readSupervision();
    if (!record || record.phase === "settled" || record.phase === "interrupted") return;
    if ((event === "tab-removed" || event === "document-changed") && tabId !== record.tabId) return;
    const pingAlive = await pingCollection(record);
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
    if (plan.action === "settle-terminal") {
      await applyTerminalSettlement(record);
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

async function retailerPermission(sourceId: string): Promise<RetailerPermissionState> {
  const patterns = retailerPermissionPatterns(sourceId);
  if (!patterns) return "missing";
  try {
    const permissions = chromeApi().permissions;
    if (!permissions || typeof permissions.contains !== "function") return "unknown";
    const granted = await permissions.contains({ origins: [...patterns] });
    return granted ? "granted" : "missing";
  } catch {
    return "unknown";
  }
}

async function rememberBoundCredential(id: string | null): Promise<void> {
  if (!id || !isCredentialId(id)) {
    await chromeApi().storage.local.remove(BOUND_ID_KEY);
    return;
  }
  await chromeApi().storage.local.set({ [BOUND_ID_KEY]: id });
}

async function readBoundCredential(): Promise<string | null> {
  const stored = await chromeApi().storage.local.get(BOUND_ID_KEY);
  return isCredentialId(stored[BOUND_ID_KEY]) ? stored[BOUND_ID_KEY] : null;
}

async function readPairingGeneration(): Promise<string | null> {
  const stored = await chromeApi().storage.local.get(PAIRING_GENERATION_KEY);
  const value = stored[PAIRING_GENERATION_KEY];
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}

async function rotatePairingGeneration(): Promise<string> {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const generation = `g${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  await chromeApi().storage.local.set({ [PAIRING_GENERATION_KEY]: generation });
  await chromeApi().storage.local.remove(BOUND_ID_KEY);
  return generation;
}

async function readDiscovery(): Promise<unknown> {
  const stored = await chromeApi().storage.local.get(DISCOVERY_KEY);
  return stored[DISCOVERY_KEY] ?? null;
}

async function writeDiscovery(record: DiscoveryRunRecord | null): Promise<void> {
  if (!record) {
    await chromeApi().storage.local.remove(DISCOVERY_KEY);
    return;
  }
  await chromeApi().storage.local.set({ [DISCOVERY_KEY]: record });
}

async function revalidateDiscovery(sourceId: RegisteredRetailerId): Promise<{ ok: true } | { ok: false; code: CommandErrorCode }> {
  const credential = await readCredential();
  const probe = credential ? await callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }) : null;
  let binding: unknown = { ok: false, error: { code: "UNAVAILABLE" } };
  if (credential) {
    try {
      binding = await callBinding();
    } catch {
      binding = { ok: false, error: { code: "REQUEST_NETWORK" } };
    }
  }
  const authorized = authorizeRegisteredDiscovery({
    credentialPresent: credential != null,
    probe,
    binding,
    permission: await retailerPermission(sourceId),
    activeCollection: activeCollectionFromSupervision(await readSupervision()).known,
  });
  return authorized.ok ? { ok: true } : authorized;
}

function collectionController() {
  return createBrowserCollectionController({
    chrome: chromeApi as unknown as Parameters<typeof createBrowserCollectionController>[0]["chrome"],
    session: () => callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }),
    binding: () => callBinding(),
    credential: readCredential,
    quarantine: readQuarantine,
    permission: retailerPermission,
    supervision: readSupervision,
    ping: pingCollection,
    discovery: readDiscovery,
  });
}

function commandDeps(): CompanionCommandDeps {
  return {
    readCredential,
    rememberPairing: async (paired, language) => {
      await Promise.all([chromeApi().storage.local.set({ [STORAGE_KEY]: paired }), rememberLanguage(language)]);
    },
    forgetPairing: async () => {
      await Promise.all([
        chromeApi().storage.local.remove(STORAGE_KEY),
        chromeApi().storage.local.remove(BOUND_ID_KEY),
        chromeApi().storage.local.remove(PAIRING_GENERATION_KEY),
        chromeApi().storage.local.remove(CONNECTION_QUARANTINE_STORAGE_KEY),
      ]);
    },
    readSupervision,
    reconcileTerminalSession: reconcileConfirmedSession,
    probeCredential: () => callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }),
    probeWorkspaceBinding: () => callBinding(),
    retailerPermission,
    rememberBoundCredential,
    readBoundCredential,
    readPairingGeneration,
    rotatePairingGeneration,
    readDiscovery,
    writeDiscovery,
    releaseOnServer: callRelease,
    haltCollector,
    readQuarantine,
    writeQuarantine,
    runDiscovery: (input) =>
      runRegisteredRetailerOperation({
        ...input,
        revalidate: () => revalidateDiscovery(input.sourceId),
        permission: () => retailerPermission(input.sourceId),
      }),
    runCollection: (input) => collectionController().run(input),
    cancelCollection: (requestId) => collectionController().cancel(requestId),
    focusOwnedRetailer: (requestId) => collectionController().focus(requestId),
  };
}

chromeApi().runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "popup-collection") {
    if (sender.tab?.id != null) {
      sendResponse(commandFailure(safeRequestId(message.requestId), null, "FOREIGN_ORIGIN"));
      return true;
    }
    void dispatchPopupCollection({
      requestId: typeof message.requestId === "string" ? message.requestId : "",
      command: message.command,
      tabId: message.tabId,
      deps: commandDeps(),
    }).then(sendResponse, () => {
      sendResponse(commandFailure(safeRequestId(message.requestId), null, "UNAVAILABLE"));
    });
    return true;
  }
  if (message?.type === "collection-settled") {
    if (typeof sender.tab?.id !== "number") {
      sendResponse({ ok: false });
      return false;
    }
    void collectionController()
      .settle({ jobId: message.jobId, sourceId: message.sourceId, generation: message.generation })
      .then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "popup-discover") {
    if (sender.tab?.id != null) {
      sendResponse(commandFailure(safeRequestId(message.requestId), "discover-registered-retailer", "FOREIGN_ORIGIN"));
      return true;
    }
    void dispatchExtensionDiscovery({
      requestId: typeof message.requestId === "string" ? message.requestId : "",
      sourceId: message.sourceId,
      deps: commandDeps(),
    }).then(sendResponse, () => {
      sendResponse(commandFailure(safeRequestId(message.requestId), "discover-registered-retailer", "UNAVAILABLE"));
    });
    return true;
  }
  if (message?.type === "companion-command") {
    void dispatchCompanionCommand({
      message,
      senderOrigin: senderUrl(sender),
      deps: commandDeps(),
    }).then(sendResponse, () => {
      sendResponse(commandFailure(safeRequestId(message.requestId), null, "UNAVAILABLE"));
    });
    return true;
  }
  if (message?.type === "pair") {
    void (async () => {
      const paired = acceptCompanionPairing({
        senderUrl: senderUrl(sender),
        token: message.token,
        athenaOrigin: message.athenaOrigin,
      });
      const [stored, quarantine, supervision] = await Promise.all([readCredential(), readQuarantine(), readSupervision()]);
      const decision = resolveLegacyPairing({
        quarantined: operationBlockedByQuarantine(quarantine),
        stored,
        incoming: paired,
        activeCollection: activeCollectionFromSupervision(supervision).known,
      });
      if (decision.action === "store" && paired) {
        await Promise.all([
          chromeApi().storage.local.set({ [STORAGE_KEY]: paired }),
          rememberLanguage(message.language),
        ]);
      } else if (decision.action === "keep") {
        await rememberLanguage(message.language);
      }
      sendResponse(decision.response);
    })().catch(() => {
      sendResponse({ ok: false, connected: false });
    });
    return true;
  }
  if (message?.type === "revoke-local") {
    sendResponse({ ok: false, secure: false });
    return true;
  }
  if (message?.type === "connection-status") {
    void rememberLanguage(message.language)
      .then(() => Promise.all([readCredential(), readLanguage(), readQuarantine()]))
      .then(([credential, language, quarantine]) => {
        const blocked = operationBlockedByQuarantine(quarantine);
        sendResponse(
          legacyConnectionStatus({
            credentialPresent: credential != null && !blocked,
            athenaOrigin: blocked ? null : (credential?.athenaOrigin ?? null),
            language,
            senderOrigin: senderUrl(sender),
          }),
        );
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

chromeApi().runtime.onInstalled.addListener((details) => {
  rememberAlarm();
  void reconcile("wake");
  const reason = details?.reason;
  if (reason == null || reason === "install" || reason === "update" || reason === "chrome_update") {
    void injectApprovedAthenaBridges(chromeApi());
  }
});

chromeApi().runtime.onStartup.addListener(() => {
  rememberAlarm();
  void reconcile("wake");
});

async function recoverInterruptedDiscovery(): Promise<void> {
  const existing = parseDiscoveryRun(await readDiscovery());
  if (!existing) return;
  if (Date.now() - existing.startedAt >= DISCOVERY_FRESH_MS) await writeDiscovery(null);
}

rememberAlarm();
void recoverInterruptedDiscovery();
// Chrome does not fire onInstalled for an extension reload, and it does not
// reinject content scripts into tabs that are already open. A worker start
// installs the current bridge into approved Athena tabs. A later start replaces
// that listener. This is not a polling loop.
void injectApprovedAthenaBridges(chromeApi());

export {};
