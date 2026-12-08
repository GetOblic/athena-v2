/**
 * Page-side client for the versioned companion bridge.
 * Request ids are correlated. A late or duplicate response cannot settle another request.
 * A legacy status is less authoritative than a protocol-1 result for the same request.
 * The page's own status probe is not evidence of an older companion.
 * Update-required is only a confirmed protocol mismatch or a legacy-only companion.
 */

import type { AssistantProbe, AssistantReport } from "@/lib/monitor/browserAssistant";
import { LOGOUT_RELEASE_TIMEOUT_MS } from "@/lib/monitor/companionLogout";

const SOURCE = "athena-monitor-companion";
const PROTOCOL = 1;
const DEFAULT_TIMEOUT_MS = 2500;
/** Credential status waits on the session probe and the binding probe. Each uses the 12s companion ceiling. */
const STATUS_CONNECTION_TIMEOUT_MS = 26_000;

type BridgeEvent = { origin?: string; data?: unknown };

type Target = {
  origin: string;
  postMessage: (message: unknown, origin: string) => void;
  addEventListener: (type: "message", listener: (event: BridgeEvent) => void) => void;
  removeEventListener: (type: "message", listener: (event: BridgeEvent) => void) => void;
  timeoutMs?: number;
  /** How long a protocol-1 status may wait after a legacy reply. Defaults to the session plus binding ceiling. */
  connectionTimeoutMs?: number;
  createId?: () => string;
  bridgePresent?: () => boolean;
  onBridgeReady?: () => void;
};

type CommandName =
  | "status"
  | "pair"
  | "revoke"
  | "open-registered-retailer"
  | "discover-registered-retailer"
  | "collect-assigned"
  | "continue-assigned"
  | "cancel-assigned"
  | "focus-owned-retailer"
  | "release-connection";

type Settlement =
  | { shape: "probe"; probe: AssistantProbe }
  | {
      shape: "command";
      ok: boolean;
      errorCode: string | null;
      credentialPresent: boolean | null;
      pairingGeneration: string | null;
      synchronized: boolean;
      categoryCount: number;
      revoked: boolean;
      localRemoved: boolean;
      opened: boolean;
    };

type Pending = {
  requestId: string;
  command: CommandName;
  resolve: (result: Settlement) => void;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
  invalidated: boolean;
  legacy: boolean;
  sawBridge: boolean;
  protocolBridge: boolean;
  extended: boolean;
};

export type BridgeCommandResult = {
  ok: boolean;
  errorCode: string | null;
  credentialPresent: boolean | null;
  pairingGeneration: string | null;
  synchronized: boolean;
  categoryCount: number;
  revoked: boolean;
  localRemoved: boolean;
  opened: boolean;
};

export type CompanionBridgeClient = {
  probe: (input?: { checkConnection?: boolean }) => Promise<AssistantProbe>;
  pair: (token: string, language: string | null, replace?: boolean) => Promise<BridgeCommandResult>;
  revoke: (input: { credentialId?: string; pairingGeneration?: string }) => Promise<BridgeCommandResult>;
  release: () => Promise<BridgeCommandResult>;
  discover: (sourceId: string) => Promise<BridgeCommandResult>;
  collect: () => Promise<BridgeCommandResult>;
  continueCollection: () => Promise<BridgeCommandResult>;
  cancelCollection: () => Promise<BridgeCommandResult>;
  focusRetailer: () => Promise<BridgeCommandResult>;
  dispose: () => void;
};

function presented(result: Settlement): BridgeCommandResult {
  if (result.shape !== "command") {
    return {
      ok: false,
      errorCode: "unavailable",
      credentialPresent: null,
      pairingGeneration: null,
      synchronized: false,
      categoryCount: 0,
      revoked: false,
      localRemoved: false,
      opened: false,
    };
  }
  return {
    ok: result.ok,
    errorCode: result.errorCode,
    credentialPresent: result.credentialPresent,
    pairingGeneration: result.pairingGeneration,
    synchronized: result.synchronized,
    categoryCount: result.categoryCount,
    revoked: result.revoked,
    localRemoved: result.localRemoved,
    opened: result.opened,
  };
}

function commandSettlement(record: Record<string, unknown>, ok: boolean, errorCode: string | null): Settlement {
  return {
    shape: "command",
    ok,
    errorCode,
    credentialPresent: record.credentialPresent === true ? true : record.credentialPresent === false ? false : null,
    pairingGeneration: typeof record.pairingGeneration === "string" ? record.pairingGeneration : null,
    synchronized: record.synchronized === true,
    categoryCount: typeof record.categoryCount === "number" ? record.categoryCount : 0,
    revoked: record.revoked === true,
    localRemoved: record.localRemoved === true,
    opened: record.opened === true,
  };
}

function emptyCommand(errorCode: string): Settlement {
  return commandSettlement({}, false, errorCode);
}

function requestId(createId: () => string): string {
  const raw = createId().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
  const id = raw.startsWith("amc_") || raw.length < 8 ? `r${Date.now().toString(36)}${raw}` : `r${raw}`;
  return id.slice(0, 64);
}

function permissionState(value: unknown): "granted" | "missing" | "unknown" {
  if (value === "granted" || value === "missing" || value === "unknown") return value;
  return "unknown";
}

function readReport(envelope: Record<string, unknown>): AssistantReport | null {
  const status = envelope.status;
  if (!status || typeof status !== "object" || Array.isArray(status)) return null;
  const record = status as Record<string, unknown>;
  if (JSON.stringify(record).includes("amc_")) return null;
  const companion = record.companion && typeof record.companion === "object" ? (record.companion as Record<string, unknown>) : {};
  const connection = record.connection && typeof record.connection === "object" ? (record.connection as Record<string, unknown>) : {};
  const permissions = record.retailerPermissions && typeof record.retailerPermissions === "object" ? (record.retailerPermissions as Record<string, unknown>) : {};
  const active = record.activeCollection && typeof record.activeCollection === "object" ? (record.activeCollection as Record<string, unknown>) : {};
  return {
    version: typeof companion.version === "string" ? companion.version : null,
    protocolVersion: typeof companion.protocolVersion === "number" ? companion.protocolVersion : null,
    credentialPresent: record.credentialPresent === true,
    connectionState: typeof connection.state === "string" ? connection.state : "unavailable",
    workspaceBinding: typeof connection.workspaceBinding === "string" ? connection.workspaceBinding : "unverified",
    credentialId: typeof record.bindingCredentialId === "string" ? record.bindingCredentialId : null,
    activeCollection: active.known === true,
    activeDiscovery: record.activeDiscovery === true,
    retailerMissing: Object.values(permissions).includes("missing"),
    connectionRecovery: record.connectionRecovery === "renew" ? "renew" : null,
    retailerPermissions: {
      bonobo: permissionState(permissions.bonobo),
      breal: permissionState(permissions.breal),
      "cache-cache": permissionState(permissions["cache-cache"]),
    },
  };
}

function legacyCompanionReply(record: Record<string, unknown>): boolean {
  return typeof record.connected === "boolean";
}

export function createCompanionBridgeClient(target: Target): CompanionBridgeClient {
  const timeoutMs = target.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const connectionTimeoutMs = target.connectionTimeoutMs ?? STATUS_CONNECTION_TIMEOUT_MS;
  const createId = target.createId ?? (() => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  const pending = new Map<string, Pending>();
  const inFlight = new Map<string, Promise<unknown>>();
  let protocolBridgeSeen = false;
  let listening = false;
  let disposed = false;

  function settle(entry: Pending, result: Settlement): void {
    if (!pending.has(entry.requestId)) return;
    clearTimeout(entry.timer);
    pending.delete(entry.requestId);
    entry.resolve(result);
  }

  function onMessage(event: BridgeEvent): void {
    if (event.origin !== target.origin) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;
    const record = data as Record<string, unknown>;
    if (record.source !== SOURCE) return;
    if (record.type === "bridge-ready") {
      const protocolBridge = record.protocol === PROTOCOL;
      if (protocolBridge) protocolBridgeSeen = true;
      for (const entry of pending.values()) {
        entry.sawBridge = true;
        if (protocolBridge) entry.protocolBridge = true;
      }
      target.onBridgeReady?.();
      return;
    }
    if (record.type === "status" || record.type === "paired") {
      if (!legacyCompanionReply(record)) return;
      for (const entry of pending.values()) {
        if (entry.command !== "status") continue;
        if (record.reason === "context-invalidated") {
          entry.invalidated = true;
          entry.sawBridge = true;
          continue;
        }
        entry.legacy = true;
      }
      return;
    }
    if (record.type !== "command-result") return;
    const requestId = typeof record.requestId === "string" ? record.requestId : "";
    const entry = pending.get(requestId);
    if (!entry) return;
    const error = record.error && typeof record.error === "object" ? (record.error as { code?: unknown }).code : null;
    const errorCode = typeof error === "string" ? error : null;
    if (record.protocol !== PROTOCOL || errorCode === "PROTOCOL_UNSUPPORTED") {
      settle(entry, entry.command === "status" ? { shape: "probe", probe: { kind: "incompatible" } } : commandSettlement(record, false, "PROTOCOL_UNSUPPORTED"));
      return;
    }
    if (errorCode === "CONTEXT_INVALIDATED") {
      entry.invalidated = true;
      entry.sawBridge = true;
      return;
    }
    if (record.ok !== true) {
      settle(
        entry,
        entry.command === "status"
          ? { shape: "probe", probe: { kind: "unavailable" } }
          : commandSettlement(record, false, errorCode),
      );
      return;
    }
    if (entry.command === "status") {
      const report = readReport(record);
      settle(entry, { shape: "probe", probe: report ? { kind: "status", report } : { kind: "unavailable" } });
      return;
    }
    settle(entry, commandSettlement(record, true, null));
  }

  function ensureListener(): void {
    if (listening || disposed) return;
    target.addEventListener("message", onMessage);
    listening = true;
  }
  ensureListener();

  function send(command: CommandName, payload: Record<string, unknown>, legacyStatus: boolean, commandTimeout = timeoutMs): Promise<Settlement> {
    if (disposed) {
      return Promise.resolve(
        command === "status"
          ? { shape: "probe", probe: { kind: "unavailable" } }
          : emptyCommand("unavailable"),
      );
    }
    const id = uniqueId();
    const flightKey = command === "discover-registered-retailer" || command === "open-registered-retailer" ? `${command}:${id}` : command;
    const existing = inFlight.get(flightKey);
    if (existing) return existing as Promise<Settlement>;
    ensureListener();
    const promise = new Promise<Settlement>((resolve) => {
      const protocolBridge = target.bridgePresent?.() === true || protocolBridgeSeen;
      const entry: Pending = {
        requestId: id,
        command,
        resolve,
        timer: setTimeout(() => finishTimeout(entry), commandTimeout),
        startedAt: Date.now(),
        invalidated: false,
        legacy: false,
        sawBridge: protocolBridge,
        protocolBridge,
        extended: false,
      };
      pending.set(id, entry);
      target.postMessage(
        { source: SOURCE, type: "command", protocol: PROTOCOL, requestId: id, command, payload },
        target.origin,
      );
      if (legacyStatus) {
        target.postMessage({ source: SOURCE, type: "status" }, target.origin);
      }
    }).finally(() => {
      if (inFlight.get(flightKey) === promise) inFlight.delete(flightKey);
    });
    inFlight.set(flightKey, promise);
    return promise;
  }

  function finishTimeout(entry: Pending): void {
    if (!pending.has(entry.requestId)) return;
    if (entry.command !== "status") {
      const errorCode = entry.invalidated ? "invalidated" : "timeout";
      settle(entry, emptyCommand(errorCode));
      return;
    }
    const elapsed = Date.now() - entry.startedAt;
    if (entry.protocolBridge && !entry.extended && elapsed < connectionTimeoutMs) {
      entry.extended = true;
      entry.timer = setTimeout(() => finishTimeout(entry), Math.max(connectionTimeoutMs - elapsed, 0));
      return;
    }
    if (entry.invalidated) {
      settle(entry, { shape: "probe", probe: { kind: "invalidated" } });
      return;
    }
    if (entry.legacy && !entry.protocolBridge) {
      settle(entry, { shape: "probe", probe: { kind: "legacy" } });
      return;
    }
    settle(entry, { shape: "probe", probe: entry.sawBridge || entry.protocolBridge ? { kind: "timeout" } : { kind: "no_signal" } });
  }

  function uniqueId(): string {
    let id = requestId(createId);
    while (pending.has(id)) id = requestId(createId);
    return id;
  }

  return {
    async probe(input) {
      const result = await send("status", { checkConnection: input?.checkConnection === true }, true);
      return result.shape === "probe" ? result.probe : { kind: "unavailable" };
    },
    async pair(token, language, replace = false) {
      const payload: Record<string, unknown> = replace ? { token, replace: true } : { token };
      if (language) payload.language = language;
      const result = await send("pair", payload, false);
      return presented(result);
    },
    async release() {
      const result = await send("release-connection", {}, false, LOGOUT_RELEASE_TIMEOUT_MS);
      return presented(result);
    },
    async revoke(input) {
      const payload: Record<string, unknown> = {};
      if (input.credentialId) payload.credentialId = input.credentialId;
      if (input.pairingGeneration) payload.pairingGeneration = input.pairingGeneration;
      return presented(await send("revoke", payload, false));
    },
    async collect() {
      return presented(await send("collect-assigned", {}, false, 45_000));
    },
    async continueCollection() {
      return presented(await send("continue-assigned", {}, false, 45_000));
    },
    async cancelCollection() {
      return presented(await send("cancel-assigned", {}, false, 8_000));
    },
    async focusRetailer() {
      return presented(await send("focus-owned-retailer", {}, false, 8_000));
    },
    async discover(sourceId) {
      const result = await send("discover-registered-retailer", { sourceId }, false, 80_000);
      if (result.shape !== "command") {
        return presented(result);
      }
      const synchronized = result.ok && result.synchronized && result.categoryCount > 0;
      return {
        ok: synchronized || (result.ok && result.categoryCount === 0),
        errorCode: synchronized ? null : result.ok ? "NONE_FOUND" : result.errorCode,
        credentialPresent: result.credentialPresent,
        pairingGeneration: null,
        synchronized,
        categoryCount: result.categoryCount,
        revoked: false,
        localRemoved: false,
        opened: result.opened,
      };
    },
    dispose() {
      disposed = true;
      for (const entry of [...pending.values()]) {
        settle(entry, entry.command === "status" ? { shape: "probe", probe: { kind: "unavailable" } } : emptyCommand("unavailable"));
      }
      if (listening) {
        target.removeEventListener("message", onMessage);
        listening = false;
      }
    },
  };
}
