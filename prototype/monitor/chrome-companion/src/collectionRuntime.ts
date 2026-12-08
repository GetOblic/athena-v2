/**
 * Opens the server-assigned retailer and starts the existing content-script collector.
 * The page does not supply the job, the categories, or the URL.
 */

import {
  authorizeCollection,
  claimCollectionTurn,
  collectionEpoch,
  COLLECTION_OWNERSHIP_KEY,
  parseCollectionOwnership,
  planCollectionAdmission,
  planCollectionTab,
  planNavigationAbort,
  planServerContinuation,
  readServerAssignment,
  releaseCollectionTurn,
  type CollectionCommandName,
  type CollectionOwner,
  type CollectionOwnership,
  type ServerAssignment,
} from "./collectionAdmission";
import { operationBlockedByQuarantine, parseConnectionQuarantine } from "../../../../lib/monitor/companionLogout";
import { commandFailure, COMPANION_PROTOCOL_VERSION, type CommandErrorCode, type RetailerPermissionState } from "./commandProtocol";
import { DISCOVERY_FRESH_MS, DISCOVERY_READY_MS, discoveryTurnHeld, OWNED_TAB_KEY, parseDiscoveryRun } from "./discoveryControl";
import { parseSupervision, type SupervisionRecord } from "./supervision";

export type CollectionRuntimeDeps = {
  readSession: () => Promise<unknown>;
  readBinding: () => Promise<unknown>;
  readCredential: () => Promise<unknown>;
  permission: (sourceId: string) => Promise<RetailerPermissionState>;
  readSupervision: () => Promise<unknown>;
  ping: (record: SupervisionRecord) => Promise<boolean>;
  readOwnership: () => Promise<unknown>;
  writeOwnership: (record: CollectionOwnership | null) => Promise<void>;
  readDiscovery: () => Promise<unknown>;
  readOwnedTab: () => Promise<{ tabId: number; sourceId: string; ownerToken: string } | null>;
  writeOwnedTab: (tabId: number, sourceId: string, ownerToken: string) => Promise<void>;
  readTab: (tabId: number) => Promise<{ id?: number; url?: string; status?: string } | null>;
  openTab: (url: string) => Promise<number | null>;
  navigateTab: (tabId: number, url: string) => Promise<boolean>;
  focusTab: (tabId: number) => Promise<boolean>;
  readPageToken: (tabId: number) => Promise<string | null>;
  stampToken: (tabId: number, token: string) => Promise<void>;
  inject: (tabId: number) => Promise<boolean>;
  startCollector: (tabId: number) => void;
  epoch: () => number;
  now: () => number;
  readQuarantine?: () => Promise<unknown>;
  delay?: (ms: number) => Promise<void>;
  readyMs?: number;
  newToken?: () => string;
};

async function quarantined(deps: { readQuarantine?: () => Promise<unknown> }): Promise<boolean> {
  if (!deps.readQuarantine) return false;
  return operationBlockedByQuarantine(parseConnectionQuarantine(await deps.readQuarantine()));
}

function fail(requestId: string, command: string, code: CommandErrorCode): Record<string, unknown> {
  return commandFailure(requestId, command as "collect-assigned", code);
}

function success(requestId: string, command: string, assignment: ServerAssignment, joined: boolean): Record<string, unknown> {
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command,
    ok: true,
    started: !joined,
    joined,
    jobId: assignment.jobId,
    sourceId: assignment.sourceId,
  };
}

function stopped(requestId: string, command: string): Record<string, unknown> {
  return fail(requestId, command, "EXECUTION_STOPPED");
}

async function collectorLiveness(
  deps: CollectionRuntimeDeps,
  supervision: SupervisionRecord | null,
): Promise<boolean | "unknown"> {
  if (!supervision || (supervision.phase !== "collecting" && supervision.phase !== "finalizing")) return false;
  try {
    return await deps.ping(supervision);
  } catch {
    return "unknown";
  }
}

function discoveryActive(value: unknown, nowMs: number): boolean {
  if (discoveryTurnHeld()) return true;
  const record = parseDiscoveryRun(value);
  if (!record) return false;
  const age = nowMs - record.startedAt;
  return age >= 0 && age < DISCOVERY_FRESH_MS;
}

async function waitForAssignedPage(
  deps: CollectionRuntimeDeps,
  tabId: number,
  sourceId: string,
  epoch: number,
): Promise<{ ok: true; url: string } | { ok: false; code: CommandErrorCode }> {
  const delay = deps.delay ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const limit = Math.max(1, Math.ceil((deps.readyMs ?? DISCOVERY_READY_MS) / 20));
  for (let attempt = 0; attempt < limit; attempt += 1) {
    if (planNavigationAbort({ startedEpoch: epoch, currentEpoch: deps.epoch(), serverCancelled: false })) {
      return { ok: false, code: "EXECUTION_STOPPED" };
    }
    const tab = await deps.readTab(tabId);
    if (!tab || tab.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
    const url = typeof tab.url === "string" ? tab.url : "";
    if (tab.status === "complete" && url && !url.startsWith("about:")) {
      const assignment = readServerAssignment({
        ok: true,
        assignment: { jobId: "pending", sourceId, categoryUrls: [url], cancellationRequested: false },
      });
      if (!assignment.ok) return { ok: false, code: "NAVIGATION_REJECTED" };
      return { ok: true, url };
    }
    await delay(20);
  }
  return { ok: false, code: "DISCOVERY_TIMEOUT" };
}

export async function executeAssignedCollection(input: {
  command: CollectionCommandName;
  requestId: string;
  owner: CollectionOwner;
  epoch: number;
  manualTabId?: number | null;
  deps: CollectionRuntimeDeps;
}): Promise<Record<string, unknown>> {
  const command = input.command;
  const requestId = input.requestId;
  if (await quarantined(input.deps)) return fail(requestId, command, "CREDENTIAL_QUARANTINED");
  if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
    return stopped(requestId, command);
  }
  const credential = await input.deps.readCredential();
  const session = await input.deps.readSession();
  const parsed = readServerAssignment(session);
  if (!parsed.ok) return fail(requestId, command, parsed.code);
  const assignment = parsed.assignment;
  if (assignment.cancellationRequested) return stopped(requestId, command);
  const binding = await input.deps.readBinding();
  const permission = await input.deps.permission(assignment.sourceId);
  const authority = authorizeCollection({
    credentialPresent: credential != null,
    probe: session,
    binding,
    permission,
  });
  if (!authority.ok) return fail(requestId, command, authority.code);
  if (discoveryActive(await input.deps.readDiscovery(), input.deps.now())) return fail(requestId, command, "DISCOVERY_ACTIVE");
  const supervision = parseSupervision(await input.deps.readSupervision());
  const alive = await collectorLiveness(input.deps, supervision);
  const decision = planCollectionAdmission({
    existing: await input.deps.readOwnership(),
    supervision: supervision
      ? { phase: supervision.phase, jobId: supervision.jobId, sourceId: supervision.sourceId, generation: supervision.generation }
      : null,
    collectorAlive: alive,
    requestId,
    owner: input.owner,
    command,
    server: { jobId: assignment.jobId, sourceId: assignment.sourceId, cancelled: assignment.cancellationRequested },
    discoveryActive: false,
    nowIso: new Date(input.deps.now()).toISOString(),
  });
  if (decision.action === "reject") return fail(requestId, command, decision.code);
  if (decision.action === "join") return success(requestId, command, assignment, true);
  if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
    return stopped(requestId, command);
  }
  let wrote = false;
  let started = false;
  try {
  await input.deps.writeOwnership(decision.ownership);
  wrote = true;
  if (input.deps.epoch() !== input.epoch) return stopped(requestId, command);
  const owned = await input.deps.readOwnedTab();
  const live = owned ? await input.deps.readTab(owned.tabId) : null;
  const liveUrl = typeof live?.url === "string" ? live.url : null;
  const pageToken = owned && live?.id === owned.tabId && liveUrl ? await input.deps.readPageToken(owned.tabId) : null;
  const manual = input.manualTabId == null ? null : await input.deps.readTab(input.manualTabId);
  const tabPlan = planCollectionTab({
    ownedTabId: owned?.tabId ?? null,
    ownedSourceId: owned?.sourceId ?? null,
    liveTabId: live?.id ?? null,
    liveUrl,
    storedToken: owned?.ownerToken ?? null,
    pageToken,
    assignedSourceId: assignment.sourceId,
    assignedUrl: assignment.entryUrl,
    manualTabId: manual?.id ?? null,
    manualUrl: typeof manual?.url === "string" ? manual.url : null,
  });
  const token = tabPlan.action === "create" ? (input.deps.newToken?.() ?? newOwnerToken()) : (owned?.ownerToken ?? newOwnerToken());
  let tabId: number;
  if (tabPlan.action === "create") {
    const created = await input.deps.openTab(assignment.entryUrl);
    if (created == null) return fail(requestId, command, "UNAVAILABLE");
    tabId = created;
  } else if (tabPlan.action === "navigate") {
    const moved = await input.deps.navigateTab(tabPlan.tabId, assignment.entryUrl);
    if (!moved) return fail(requestId, command, "UNAVAILABLE");
    tabId = tabPlan.tabId;
  } else {
    tabId = tabPlan.tabId;
  }
  await input.deps.writeOwnedTab(tabId, assignment.sourceId, token);
  const ready = await waitForAssignedPage(input.deps, tabId, assignment.sourceId, input.epoch);
  if (!ready.ok) return fail(requestId, command, ready.code);
  const again = await input.deps.readSession();
  const confirmed = readServerAssignment(again);
  if (!confirmed.ok) return fail(requestId, command, confirmed.code);
  if (confirmed.assignment.cancellationRequested || confirmed.assignment.jobId !== assignment.jobId || confirmed.assignment.sourceId !== assignment.sourceId) {
    return stopped(requestId, command);
  }
  const rebound = authorizeCollection({
    credentialPresent: credential != null,
    probe: again,
    binding: await input.deps.readBinding(),
    permission: await input.deps.permission(assignment.sourceId),
  });
  if (!rebound.ok) return fail(requestId, command, rebound.code);
  if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
    return stopped(requestId, command);
  }
  await input.deps.stampToken(tabId, token);
  const current = await input.deps.readTab(tabId);
  const currentUrl = typeof current?.url === "string" ? current.url : "";
  if (!current || current.id !== tabId) return fail(requestId, command, "TAB_CLOSED");
  if (!readServerAssignment({ ok: true, assignment: { jobId: assignment.jobId, sourceId: assignment.sourceId, categoryUrls: [currentUrl], cancellationRequested: false } }).ok) {
    return fail(requestId, command, "NAVIGATION_REJECTED");
  }
  const injected = await input.deps.inject(tabId);
  if (!injected) return fail(requestId, command, "CONTEXT_INVALIDATED");
  const after = await input.deps.readTab(tabId);
  const afterUrl = typeof after?.url === "string" ? after.url : "";
  if (!after || after.id !== tabId) return fail(requestId, command, "TAB_CLOSED");
  if (!readServerAssignment({ ok: true, assignment: { jobId: assignment.jobId, sourceId: assignment.sourceId, categoryUrls: [afterUrl], cancellationRequested: false } }).ok) {
    return fail(requestId, command, "NAVIGATION_REJECTED");
  }
  await input.deps.writeOwnership({ ...decision.ownership, phase: "running", tabId });
  input.deps.startCollector(tabId);
  started = true;
  return success(requestId, command, assignment, false);
  } finally {
    if (wrote && !started) {
      const current = parseCollectionOwnership(await input.deps.readOwnership());
      if (current?.requestId === requestId) await input.deps.writeOwnership(null);
    }
  }
}

export async function noteAssignedCancellation(input: {
  requestId: string;
  readOwnership: () => Promise<unknown>;
  writeOwnership: (record: CollectionOwnership | null) => Promise<void>;
}): Promise<Record<string, unknown>> {
  const existing = parseCollectionOwnership(await input.readOwnership());
  if (existing) await input.writeOwnership({ ...existing, continuationAllowed: false });
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId: input.requestId,
    command: "cancel-assigned",
    ok: true,
    continuation: false,
  };
}

export async function focusOwnedRetailer(input: {
  requestId: string;
  readOwnedTab: CollectionRuntimeDeps["readOwnedTab"];
  readTab: CollectionRuntimeDeps["readTab"];
  focusTab: CollectionRuntimeDeps["focusTab"];
}): Promise<Record<string, unknown>> {
  const owned = await input.readOwnedTab();
  if (!owned) return fail(input.requestId, "focus-owned-retailer", "UNAVAILABLE");
  const tab = await input.readTab(owned.tabId);
  const url = typeof tab?.url === "string" ? tab.url : "";
  if (!tab || tab.id !== owned.tabId || !url) return fail(input.requestId, "focus-owned-retailer", "TAB_CLOSED");
  const page = readServerAssignment({
    ok: true,
    assignment: { jobId: "owned", sourceId: owned.sourceId, categoryUrls: [url], cancellationRequested: false },
  });
  if (!page.ok) return fail(input.requestId, "focus-owned-retailer", "NAVIGATION_REJECTED");
  const focused = await input.focusTab(owned.tabId);
  if (!focused) return fail(input.requestId, "focus-owned-retailer", "UNAVAILABLE");
  return { protocol: COMPANION_PROTOCOL_VERSION, requestId: input.requestId, command: "focus-owned-retailer", ok: true, focused: true };
}

export async function continueSettledCollection(input: {
  requestId: string;
  jobId: unknown;
  sourceId: unknown;
  generation: unknown;
  deps: CollectionRuntimeDeps;
}): Promise<Record<string, unknown>> {
  if (await quarantined(input.deps)) return fail(input.requestId, "continue-assigned", "CREDENTIAL_QUARANTINED");
  if (!claimCollectionTurn()) return fail(input.requestId, "continue-assigned", "COLLECTION_ACTIVE");
  try {
    const supervision = parseSupervision(await input.deps.readSupervision());
    if (!supervision || supervision.phase !== "settled") return stopped(input.requestId, "continue-assigned");
    if (supervision.jobId !== input.jobId || supervision.sourceId !== input.sourceId) return stopped(input.requestId, "continue-assigned");
    if (typeof input.generation === "number" && supervision.generation !== input.generation) return stopped(input.requestId, "continue-assigned");
    const ownership = parseCollectionOwnership(await input.deps.readOwnership());
    const alive = await collectorLiveness(input.deps, supervision);
    const session = await input.deps.readSession();
    const parsed = readServerAssignment(session);
    const binding = await input.deps.readBinding();
    const authority = authorizeCollection({
      credentialPresent: (await input.deps.readCredential()) != null,
      probe: session,
      binding,
      permission: parsed.ok ? await input.deps.permission(parsed.assignment.sourceId) : "granted",
    });
    const plan = planServerContinuation({
      continuationAllowed: ownership?.continuationAllowed === true,
      supervision: { phase: supervision.phase, jobId: supervision.jobId, sourceId: supervision.sourceId, generation: supervision.generation },
      collectorAlive: alive,
      server: parsed.ok
        ? { jobId: parsed.assignment.jobId, sourceId: parsed.assignment.sourceId, cancelled: parsed.assignment.cancellationRequested }
        : null,
      bindingOk: authority.ok,
    });
    if (plan !== "continue" || !parsed.ok) return stopped(input.requestId, "continue-assigned");
    return await executeAssignedCollection({
      command: "continue-assigned",
      requestId: input.requestId,
      owner: "continuation",
      epoch: input.deps.epoch(),
      deps: input.deps,
    });
  } finally {
    releaseCollectionTurn();
  }
}

function newOwnerToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

type CollectionChrome = {
  tabs: {
    get: (tabId: number) => Promise<{ id?: number; url?: string; status?: string }>;
    create: (properties: { url: string; active: boolean }) => Promise<{ id?: number }>;
    update: (tabId: number, properties: { url?: string; active?: boolean }) => Promise<{ id?: number }>;
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
  };
  scripting: {
    executeScript: (details: {
      target: { tabId: number };
      files?: string[];
      func?: (...args: string[]) => unknown;
      args?: string[];
    }) => Promise<Array<{ result?: unknown }>>;
  };
  storage: {
    local: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

export type BrowserCollectionHost = {
  chrome: () => CollectionChrome;
  session: () => Promise<unknown>;
  binding: () => Promise<unknown>;
  credential: () => Promise<unknown>;
  quarantine: () => Promise<unknown>;
  permission: (sourceId: string) => Promise<RetailerPermissionState>;
  supervision: () => Promise<unknown>;
  ping: (record: SupervisionRecord) => Promise<boolean>;
  discovery: () => Promise<unknown>;
};

export function createBrowserCollectionController(host: BrowserCollectionHost): {
  deps: () => CollectionRuntimeDeps;
  run: (input: { command: CollectionCommandName; requestId: string; owner: CollectionOwner; epoch: number; manualTabId?: number | null }) => Promise<Record<string, unknown>>;
  cancel: (requestId: string) => Promise<Record<string, unknown>>;
  focus: (requestId: string) => Promise<Record<string, unknown>>;
  settle: (input: { jobId: unknown; sourceId: unknown; generation: unknown }) => Promise<Record<string, unknown>>;
} {
  function chromeApi(): CollectionChrome {
    return host.chrome();
  }
  async function readOwnedTab(): Promise<{ tabId: number; sourceId: string; ownerToken: string } | null> {
    const stored = await chromeApi().storage.local.get(OWNED_TAB_KEY);
    const value = stored[OWNED_TAB_KEY];
    if (!value || typeof value !== "object") return null;
    const tabId = (value as { tabId?: unknown }).tabId;
    const sourceId = (value as { sourceId?: unknown }).sourceId;
    const ownerToken = (value as { ownerToken?: unknown }).ownerToken;
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return null;
    if (typeof sourceId !== "string" || typeof ownerToken !== "string") return null;
    return { tabId, sourceId, ownerToken };
  }
  function deps(): CollectionRuntimeDeps {
    return {
      readSession: host.session,
      readBinding: host.binding,
      readCredential: host.credential,
      readQuarantine: host.quarantine,
      permission: host.permission,
      readSupervision: host.supervision,
      ping: host.ping,
      readOwnership: async () => (await chromeApi().storage.local.get(COLLECTION_OWNERSHIP_KEY))[COLLECTION_OWNERSHIP_KEY] ?? null,
      writeOwnership: async (record) => {
        await chromeApi().storage.local.set({ [COLLECTION_OWNERSHIP_KEY]: record });
      },
      readDiscovery: host.discovery,
      readOwnedTab,
      writeOwnedTab: async (tabId, sourceId, ownerToken) => {
        await chromeApi().storage.local.set({ [OWNED_TAB_KEY]: { version: 1, tabId, sourceId, ownerToken } });
      },
      readTab: async (tabId) => {
        try {
          return (await chromeApi().tabs.get(tabId)) ?? null;
        } catch {
          return null;
        }
      },
      openTab: async (url) => {
        try {
          const created = await chromeApi().tabs.create({ url, active: false });
          return typeof created?.id === "number" ? created.id : null;
        } catch {
          return null;
        }
      },
      navigateTab: async (tabId, url) => {
        try {
          await chromeApi().tabs.update(tabId, { url, active: false });
          return true;
        } catch {
          return false;
        }
      },
      focusTab: async (tabId) => {
        try {
          await chromeApi().tabs.update(tabId, { active: true });
          return true;
        } catch {
          return false;
        }
      },
      readPageToken: async (tabId) => {
        try {
          const [injected] = await chromeApi().scripting.executeScript({
            target: { tabId },
            func: () => sessionStorage.getItem("athenaCompanionOwner"),
          });
          return typeof injected?.result === "string" ? injected.result : null;
        } catch {
          return null;
        }
      },
      stampToken: async (tabId, token) => {
        try {
          await chromeApi().scripting.executeScript({
            target: { tabId },
            func: (value: string) => {
              sessionStorage.setItem("athenaCompanionOwner", value);
            },
            args: [token],
          });
        } catch {
          // The next transition opens a new tab when this stamp cannot be read.
        }
      },
      inject: async (tabId) => {
        try {
          await chromeApi().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
          return true;
        } catch {
          return false;
        }
      },
      startCollector: (tabId) => {
        void chromeApi().tabs.sendMessage(tabId, { type: "collect-assigned" }).then(
          async () => {
            const record = parseSupervision(await host.supervision());
            if (!record || record.phase !== "settled") return;
            await continueSettledCollection({
              requestId: `c${Date.now().toString(36)}`,
              jobId: record.jobId,
              sourceId: record.sourceId,
              generation: record.generation,
              deps: deps(),
            });
          },
          () => undefined,
        );
      },
      epoch: collectionEpoch,
      now: () => Date.now(),
    };
  }
  return {
    deps,
    run: (command) => executeAssignedCollection({ ...command, deps: deps() }),
    cancel: (requestId) => noteAssignedCancellation({ requestId, readOwnership: deps().readOwnership, writeOwnership: deps().writeOwnership }),
    focus: (requestId) => focusOwnedRetailer({ requestId, readOwnedTab, readTab: deps().readTab, focusTab: deps().focusTab }),
    settle: (settled) => {
      const runtime = deps();
      return continueSettledCollection({
        requestId: `c${Date.now().toString(36)}`,
        jobId: settled.jobId,
        sourceId: settled.sourceId,
        generation: settled.generation,
        deps: runtime,
      });
    },
  };
}
