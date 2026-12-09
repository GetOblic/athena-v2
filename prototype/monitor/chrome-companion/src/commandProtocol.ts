/**
 * Versioned companion command envelope.
 * The page supplies a command. It does not supply organization, user, script, or outcome.
 * A stored credential is not described as a verified connection to the current workspace.
 */

import { credentialOverwritePlan } from "../../../../lib/monitor/companionLogout";
import { COMPANION_PROTOCOL_VERSION, COMPANION_VERSION } from "../../../../lib/monitor/companionCommandProtocol";
import { approvedAthenaOrigin, PRODUCTION_ATHENA_ORIGIN } from "./athenaOrigin";
import { DEVELOPMENT_ATHENA_MATCHES } from "./distributionProfile";
import { COMPANION_ACQUISITION_CONTRACT, COMPANION_SEQUENTIAL_CONTRACT } from "./interaction";
import { parseSupervision } from "./supervision";

export { COMPANION_PROTOCOL_VERSION, COMPANION_VERSION };

/**
 * Content-script and bridge-injection matches. Retailer pages are not included.
 * Commercial builds keep only the production Athena origin.
 */
export const ATHENA_BRIDGE_MATCH_PATTERNS: readonly string[] = [
  ...DEVELOPMENT_ATHENA_MATCHES,
  `${PRODUCTION_ATHENA_ORIGIN}/*`,
];

export const COMPANION_COLLECTION_CONTRACTS = [COMPANION_ACQUISITION_CONTRACT, COMPANION_SEQUENTIAL_CONTRACT] as const;

export const IMPLEMENTED_COMMANDS = [
  "status",
  "pair",
  "revoke",
  "open-registered-retailer",
  "discover-registered-retailer",
  "collect-assigned",
  "continue-assigned",
  "cancel-assigned",
  "focus-owned-retailer",
  "release-connection",
] as const;

/** Kept so older callers can see that no command is still reserved. */
export const RESERVED_COMMANDS = [] as const;

export const BRIDGE_COMMANDS = [...IMPLEMENTED_COMMANDS, ...RESERVED_COMMANDS] as const;

export type BridgeCommand = (typeof BRIDGE_COMMANDS)[number];

export type CommandErrorCode =
  | "INVALID_REQUEST"
  | "PROTOCOL_UNSUPPORTED"
  | "UNKNOWN_COMMAND"
  | "UNEXPECTED_FIELD"
  | "INVALID_PAYLOAD"
  | "FOREIGN_ORIGIN"
  | "UNSUPPORTED_RETAILER"
  | "HOST_PERMISSION_REQUIRED"
  | "HOST_PERMISSION_UNKNOWN"
  | "COMMAND_NOT_ACTIVATED"
  | "CONTEXT_INVALIDATED"
  | "COLLECTION_ACTIVE"
  | "UNAVAILABLE"
  | "CREDENTIAL_REQUIRED"
  | "CREDENTIAL_EXPIRED"
  | "CREDENTIAL_REVOKED"
  | "ACCOUNT_MISMATCH"
  | "ENTITLEMENT_REQUIRED"
  | "CREDENTIAL_MISMATCH"
  | "CREDENTIAL_QUARANTINED"
  | "DISCOVERY_ACTIVE"
  | "NAVIGATION_REJECTED"
  | "TAB_CLOSED"
  | "ACCESS_DENIED"
  | "SYNC_UNCONFIRMED"
  | "DISCOVERY_TIMEOUT"
  | "STALE_RESPONSE"
  | "NONE_FOUND"
  | "EXECUTION_STOPPED"
  | "ASSIGNMENT_REJECTED";

export type RegisteredRetailerId = "bonobo" | "breal" | "cache-cache";

export type RetailerPermissionState = "granted" | "missing" | "unknown";

const REGISTERED_RETAILERS: readonly {
  sourceId: RegisteredRetailerId;
  hosts: readonly string[];
}[] = [
  { sourceId: "bonobo", hosts: ["bonoboplanet.com", "www.bonoboplanet.com"] },
  { sourceId: "breal", hosts: ["breal.net", "www.breal.net"] },
  { sourceId: "cache-cache", hosts: ["cache-cache.fr", "www.cache-cache.fr"] },
];

const SERVER_ONLY_SOURCES = new Set(["toscane"]);

const HOST_TO_SOURCE = new Map<string, RegisteredRetailerId>(
  REGISTERED_RETAILERS.flatMap((retailer) => retailer.hosts.map((host) => [host, retailer.sourceId] as const)),
);

export const RETAILER_HOST_PERMISSIONS = REGISTERED_RETAILERS.flatMap((retailer) =>
  retailer.hosts.map((host) => `https://${host}/*`),
);

const ENVELOPE_KEYS = new Set(["type", "protocol", "requestId", "command", "payload"]);
const SECRET_KEY = /token|authorization|bearer|cookie|password|secret/i;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type ConnectionState = "not_checked" | "absent" | "accepted" | "expired" | "revoked" | "rejected" | "unavailable";

/** A stored credential stays unverified until the binding route accepts it for the current session. */
export type WorkspaceBinding = "unverified" | "bound" | "mismatch" | "unentitled" | "unavailable";

export type ConnectionReport = {
  checked: boolean;
  state: ConnectionState;
  credentialAccepted: boolean;
  workspaceBinding: WorkspaceBinding;
};

export type ActiveCollectionReport =
  | { known: false }
  | { known: true; phase: "collecting" | "finalizing"; jobId: string; sourceId: string };

export type StatusReport = {
  companion: {
    responding: true;
    version: typeof COMPANION_VERSION;
    protocolVersion: typeof COMPANION_PROTOCOL_VERSION;
    contracts: readonly string[];
  };
  credentialPresent: boolean;
  connection: ConnectionReport;
  retailerPermissions: Record<RegisteredRetailerId, RetailerPermissionState>;
  activeCollection: ActiveCollectionReport;
  /** True while a category discovery operation is still recorded. */
  activeDiscovery: boolean;
  /** Present only after the binding route accepts this credential. Never a bearer token. */
  bindingCredentialId: string | null;
  /** Set only when the stored credential must be replaced before it can be used again. */
  connectionRecovery?: "renew";
};

/**
 * Origins that may receive the Athena bridge.
 * A retailer URL, a lookalike host, and any non-approved tab are rejected.
 */
export function bridgeInjectionPlan(tabUrls: readonly unknown[]): { origins: string[]; rejected: number } {
  const origins: string[] = [];
  let rejected = 0;
  for (const value of tabUrls) {
    const origin = typeof value === "string" ? approvedAthenaOrigin(value) : null;
    if (!origin) {
      rejected += 1;
      continue;
    }
    if (!origins.includes(origin)) origins.push(origin);
  }
  return { origins, rejected };
}

/**
 * Tabs that may receive bridge.js.
 * The caller must already have queried only approved Athena match patterns.
 * A missing URL, a retailer URL, or a repeated tab is rejected before injection.
 */
export function selectBridgeInjectionTabs(
  tabs: readonly { id?: unknown; url?: unknown }[],
): { targets: Array<{ tabId: number; origin: string }>; rejected: number } {
  const targets: Array<{ tabId: number; origin: string }> = [];
  let rejected = 0;
  const seen = new Set<number>();
  for (const tab of tabs) {
    const origin = typeof tab.url === "string" ? approvedAthenaOrigin(tab.url) : null;
    const tabId = tab.id;
    if (!origin || typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0 || seen.has(tabId)) {
      rejected += 1;
      continue;
    }
    seen.add(tabId);
    targets.push({ tabId, origin });
  }
  return { targets, rejected };
}

export function safeRequestId(value: unknown): string | null {
  if (typeof value !== "string" || !REQUEST_ID.test(value)) return null;
  if (value.startsWith("amc_")) return null;
  return value;
}

export function recognizedCommand(value: unknown): BridgeCommand | null {
  return typeof value === "string" && BRIDGE_COMMANDS.some((command) => command === value) ? (value as BridgeCommand) : null;
}

export function commandFailure(requestId: string | null, command: BridgeCommand | null, code: CommandErrorCode): Record<string, unknown> {
  return {
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId,
    command,
    ok: false,
    error: { code },
  };
}

export function isCommandResult(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const requestIdOk = record.requestId == null || typeof record.requestId === "string";
  const commandOk = record.command == null || typeof record.command === "string";
  return typeof record.ok === "boolean" && record.protocol === COMPANION_PROTOCOL_VERSION && requestIdOk && commandOk;
}

export function omitSecrets(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/amc_[A-Za-z0-9_-]{40,80}/g, "[redacted]");
  if (Array.isArray(value)) return value.map((item) => omitSecrets(item));
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    output[key] = omitSecrets(item);
  }
  return output;
}

/**
 * Companion 0.3.5 status for the popup and the current Monitor page.
 * A stored credential is connected only for the Athena origin that stored it.
 * The popup has no Athena sender, so it still reports a stored credential.
 * A different Athena origin receives neither connected nor the stored origin.
 */
export function legacyConnectionStatus(input: {
  credentialPresent: boolean;
  athenaOrigin: string | null;
  language: string | null;
  senderOrigin?: string | null;
}): { ok: true; connected: boolean; athenaOrigin: string | null; language: string | null } {
  const stored = input.credentialPresent && input.athenaOrigin ? approvedAthenaOrigin(input.athenaOrigin) : null;
  const sender = input.senderOrigin ? approvedAthenaOrigin(input.senderOrigin) : null;
  const foreign = stored != null && sender != null && stored !== sender;
  return {
    ok: true,
    connected: input.credentialPresent && !foreign,
    athenaOrigin: foreign ? null : input.athenaOrigin,
    language: input.language,
  };
}

/**
 * Monitor-3 pairing cannot authorize replacement.
 * The same credential on the same origin is idempotent. Anything else is refused.
 */
export function resolveLegacyPairing(input: {
  quarantined: boolean;
  stored: { token: string; athenaOrigin: string } | null;
  incoming: { token: string; athenaOrigin: string } | null;
  activeCollection: boolean;
}): { action: "store" | "keep" | "refuse"; response: { ok: boolean; connected: boolean } } {
  if (input.quarantined || !input.incoming) {
    return { action: "refuse", response: { ok: false, connected: false } };
  }
  const storedOrigin = input.stored ? approvedAthenaOrigin(input.stored.athenaOrigin) : null;
  const incomingOrigin = approvedAthenaOrigin(input.incoming.athenaOrigin);
  const sameCredential =
    input.stored != null &&
    storedOrigin != null &&
    incomingOrigin != null &&
    storedOrigin === incomingOrigin &&
    input.stored.token === input.incoming.token;
  const plan = credentialOverwritePlan({
    stored: input.stored != null,
    sameToken: sameCredential,
    explicitReplace: false,
    activeCollection: input.activeCollection,
  });
  if (plan === "store") return { action: "store", response: { ok: true, connected: true } };
  if (plan === "keep") return { action: "keep", response: { ok: true, connected: true } };
  return { action: "refuse", response: { ok: false, connected: false } };
}

export function retailerPermissionPatterns(sourceId: string): readonly string[] | null {
  const retailer = REGISTERED_RETAILERS.find((item) => item.sourceId === sourceId);
  if (!retailer) return null;
  return retailer.hosts.map((host) => `https://${host}/*`);
}

export function canonicalRetailerOrigin(sourceId: string): string | null {
  const retailer = REGISTERED_RETAILERS.find((item) => item.sourceId === sourceId);
  const host = retailer?.hosts.find((item) => item.startsWith("www."));
  return host ? `https://${host}` : null;
}

/** Apex homepage from the registered host list. The page does not supply this URL. */
export function registeredRetailerEntryUrl(sourceId: string): string | null {
  const retailer = REGISTERED_RETAILERS.find((item) => item.sourceId === sourceId);
  const host = retailer?.hosts.find((item) => !item.startsWith("www."));
  return host ? `https://${host}/` : null;
}

export function registeredRetailerIdForHost(hostname: string): RegisteredRetailerId | null {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const retailer = REGISTERED_RETAILERS.find((item) => item.hosts.some((candidate) => candidate.replace(/^www\./, "") === host));
  return retailer?.sourceId ?? null;
}

export function isCredentialId(value: unknown): value is string {
  return typeof value === "string" && CREDENTIAL_ID.test(value);
}

export function isPairingGeneration(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) && !value.startsWith("amc_");
}

export function exactRetailerPage(value: string): { sourceId: RegisteredRetailerId; origin: string } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  const sourceId = HOST_TO_SOURCE.get(url.hostname);
  if (!sourceId) return null;
  return { sourceId, origin: url.origin };
}

/** The tab origin must be an exact approved origin for the registered source about to be used. */
export function retailerInjectionTarget(tabUrl: string, sourceId: string): string | null {
  const page = exactRetailerPage(tabUrl);
  if (!page || page.sourceId !== sourceId) return null;
  return page.origin;
}

/**
 * The first category URL from a server assignment.
 * The page does not choose it. A foreign host, a credential, or a non-HTTPS URL is rejected.
 */
export function authorizedAssignmentEntry(sourceId: string, categoryUrls: readonly unknown[]): { ok: true; url: string } | { ok: false } {
  const value = categoryUrls[0];
  if (typeof value !== "string" || !value.trim()) return { ok: false };
  const page = exactRetailerPage(value);
  if (!page || page.sourceId !== sourceId) return { ok: false };
  return { ok: true, url: value };
}

export function classifyRetailerSource(sourceId: unknown): "registered" | "server-only" | "rejected" {
  if (typeof sourceId !== "string" || sourceId.length === 0 || sourceId.length > 64 || sourceId !== sourceId.trim()) return "rejected";
  if (SERVER_ONLY_SOURCES.has(sourceId)) return "server-only";
  if (REGISTERED_RETAILERS.some((retailer) => retailer.sourceId === sourceId)) return "registered";
  return "rejected";
}

export function activeCollectionFromSupervision(value: unknown): ActiveCollectionReport {
  const record = parseSupervision(value);
  if (!record || (record.phase !== "collecting" && record.phase !== "finalizing")) return { known: false };
  return { known: true, phase: record.phase, jobId: record.jobId, sourceId: record.sourceId };
}

/**
 * Classify a companion session response.
 * Acceptance means Athena still accepts this credential for the organization it was issued to.
 */
export function classifyCredentialProbe(response: unknown): { state: ConnectionState; credentialAccepted: boolean } {
  if (!response || typeof response !== "object") return { state: "unavailable", credentialAccepted: false };
  const record = response as { ok?: unknown; error?: { code?: unknown } };
  const code = record.error && typeof record.error === "object" && typeof record.error.code === "string" ? record.error.code : "";
  if (code === "CREDENTIAL_EXPIRED") return { state: "expired", credentialAccepted: false };
  if (code === "CREDENTIAL_REVOKED") return { state: "revoked", credentialAccepted: false };
  if (code === "CREDENTIAL_REQUIRED") return { state: "rejected", credentialAccepted: false };
  if (code === "NOT_FOUND" || record.ok === true) return { state: "accepted", credentialAccepted: true };
  return { state: "unavailable", credentialAccepted: false };
}

export function uncheckedConnection(): ConnectionReport {
  return { checked: false, state: "not_checked", credentialAccepted: false, workspaceBinding: "unverified" };
}

const CREDENTIAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Read the binding route without copying the bearer, the hash, or the session.
 * A leaked token-shaped id is not treated as a bound workspace.
 */
export function interpretBindingResponse(response: unknown): {
  workspaceBinding: WorkspaceBinding;
  credentialId: string | null;
  connectionState: "expired" | "revoked" | null;
} {
  const unavailable = { workspaceBinding: "unavailable" as const, credentialId: null, connectionState: null };
  if (!response || typeof response !== "object" || Array.isArray(response)) return unavailable;
  const record = response as Record<string, unknown>;
  const error = record.error;
  const code = error && typeof error === "object" && typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : "";
  if (code === "CREDENTIAL_EXPIRED") return { workspaceBinding: "unverified", credentialId: null, connectionState: "expired" };
  if (code === "CREDENTIAL_REVOKED") return { workspaceBinding: "unverified", credentialId: null, connectionState: "revoked" };
  if (code === "ACCOUNT_MISMATCH" || code === "CROSS_ORGANIZATION") {
    return { workspaceBinding: "mismatch", credentialId: null, connectionState: null };
  }
  if (code === "ENTITLEMENT_REQUIRED") return { workspaceBinding: "unentitled", credentialId: null, connectionState: null };
  if (record.ok === true && record.bound === true && typeof record.credentialId === "string" && CREDENTIAL_ID.test(record.credentialId)) {
    return { workspaceBinding: "bound", credentialId: record.credentialId, connectionState: null };
  }
  return unavailable;
}

export function envelopeIssues(message: unknown): { requestId: string | null; command: BridgeCommand | null; code: CommandErrorCode } | null {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return { requestId: null, command: null, code: "INVALID_REQUEST" };
  }
  const record = message as Record<string, unknown>;
  const requestId = safeRequestId(record.requestId);
  const command = recognizedCommand(record.command);
  if (Object.keys(record).some((key) => !ENVELOPE_KEYS.has(key) || key === "__proto__" || key === "constructor" || key === "prototype")) {
    return { requestId, command: null, code: "UNEXPECTED_FIELD" };
  }
  if (record.type != null && record.type !== "companion-command") {
    return { requestId, command: null, code: "INVALID_REQUEST" };
  }
  if (record.protocol !== COMPANION_PROTOCOL_VERSION) {
    return { requestId, command, code: "PROTOCOL_UNSUPPORTED" };
  }
  if (!requestId) return { requestId: null, command, code: "INVALID_REQUEST" };
  if (!command) return { requestId, command: null, code: "UNKNOWN_COMMAND" };
  return null;
}

export function plainPayload(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => key === "__proto__" || key === "constructor" || key === "prototype")) return null;
  return record;
}

export function unexpectedPayloadKey(payload: Record<string, unknown>, allowed: readonly string[]): string | null {
  const allow = new Set(allowed);
  return Object.keys(payload).find((key) => !allow.has(key)) ?? null;
}

export function emptyStatusPermissions(): Record<RegisteredRetailerId, RetailerPermissionState> {
  return { bonobo: "unknown", breal: "unknown", "cache-cache": "unknown" };
}

export function statusReport(input: {
  credentialPresent: boolean;
  connection: ConnectionReport;
  retailerPermissions: Record<RegisteredRetailerId, RetailerPermissionState>;
  activeCollection: ActiveCollectionReport;
  activeDiscovery?: boolean;
  bindingCredentialId?: string | null;
  connectionRecovery?: "renew" | null;
}): StatusReport {
  return {
    companion: {
      responding: true,
      version: COMPANION_VERSION,
      protocolVersion: COMPANION_PROTOCOL_VERSION,
      contracts: [...COMPANION_COLLECTION_CONTRACTS],
    },
    credentialPresent: input.credentialPresent,
    connection: { ...input.connection },
    retailerPermissions: input.retailerPermissions,
    activeCollection: input.activeCollection,
    activeDiscovery: input.activeDiscovery === true,
    bindingCredentialId: input.connection.workspaceBinding === "bound" ? (input.bindingCredentialId ?? null) : null,
    ...(input.connectionRecovery === "renew" ? { connectionRecovery: "renew" as const } : {}),
  };
}
