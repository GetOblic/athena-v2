/**
 * One admission path for Athena start, Athena resume, automatic continuation,
 * and the popup. The synchronous turn serializes callers inside one service
 * worker. Durable ownership plus a live-collector ping decide whether that
 * record may change. A timer never replaces ownership while a collector is alive.
 */

import {
  authorizedAssignmentEntry,
  classifyCredentialProbe,
  exactRetailerPage,
  interpretBindingResponse,
  type CommandErrorCode,
  type RetailerPermissionState,
} from "./commandProtocol";

export const COLLECTION_OWNERSHIP_KEY = "athenaCompanionCollectionOwnership";

export type CollectionOwner = "athena" | "popup" | "continuation";
export type CollectionCommandName = "collect-assigned" | "continue-assigned";

export type CollectionOwnership = {
  version: 1;
  requestId: string;
  jobId: string;
  sourceId: string;
  generation: number | null;
  owner: CollectionOwner;
  phase: "admitted" | "running";
  tabId: number | null;
  admittedAt: string;
  continuationAllowed: boolean;
};

export type ServerAssignment = {
  jobId: string;
  sourceId: string;
  categoryUrls: string[];
  entryUrl: string;
  cancellationRequested: boolean;
};

export type AdmissionSupervision = {
  phase: "collecting" | "finalizing" | "settled" | "interrupted";
  jobId: string;
  sourceId: string;
  generation: number;
};

export type AdmissionDecision =
  | { action: "reject"; code: "COLLECTION_ACTIVE" | "DISCOVERY_ACTIVE" | "EXECUTION_STOPPED" }
  | { action: "join"; ownership: CollectionOwnership }
  | { action: "admit"; ownership: CollectionOwnership };

const OWNERSHIP_KEYS = new Set([
  "version",
  "requestId",
  "jobId",
  "sourceId",
  "generation",
  "owner",
  "phase",
  "tabId",
  "admittedAt",
  "continuationAllowed",
]);

let turnHeld = false;
let admissionEpoch = 0;

/** Synchronous. Two messages cannot both pass before the first await. */
export function claimCollectionTurn(): boolean {
  if (turnHeld) return false;
  turnHeld = true;
  return true;
}

export function releaseCollectionTurn(): void {
  turnHeld = false;
}

/**
 * Drop ownership only for the assignment Athena has confirmed is finished.
 * A live collector, another retailer, or a newer generation keeps its record and continuation.
 */
export function obsoleteCollectionRelease(input: {
  ownership: CollectionOwnership | null;
  jobId: string;
  sourceId: string;
  generation: number;
  collectorAlive: boolean;
}): "keep" | "release" {
  if (input.collectorAlive) return "keep";
  const ownership = input.ownership;
  if (!ownership) return "release";
  if (ownership.jobId !== input.jobId || ownership.sourceId !== input.sourceId) return "keep";
  if (ownership.generation != null && ownership.generation !== input.generation) return "keep";
  return "release";
}

export function collectionTurnHeld(): boolean {
  return turnHeld;
}

/** Cancellation bumps this before any await so an in-flight start can abort. */
export function bumpCollectionEpoch(): number {
  admissionEpoch += 1;
  return admissionEpoch;
}

export function collectionEpoch(): number {
  return admissionEpoch;
}

export function resetCollectionAdmissionForTests(): void {
  turnHeld = false;
  admissionEpoch = 0;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || trimmed.startsWith("amc_")) return null;
  return trimmed;
}

export function parseCollectionOwnership(value: unknown): CollectionOwnership | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !OWNERSHIP_KEYS.has(key))) return null;
  if (record.version !== 1) return null;
  const requestId = text(record.requestId, 64);
  const jobId = text(record.jobId, 80);
  const sourceId = text(record.sourceId, 64);
  const owner = record.owner === "athena" || record.owner === "popup" || record.owner === "continuation" ? record.owner : null;
  const phase = record.phase === "admitted" || record.phase === "running" ? record.phase : null;
  const admittedAt = text(record.admittedAt, 40);
  if (!requestId || !jobId || !sourceId || !owner || !phase || !admittedAt) return null;
  if (Number.isNaN(Date.parse(admittedAt))) return null;
  if (record.tabId != null && (typeof record.tabId !== "number" || !Number.isInteger(record.tabId) || record.tabId < 0)) return null;
  const generation =
    record.generation == null
      ? null
      : typeof record.generation === "number" && Number.isInteger(record.generation) && record.generation >= 0
        ? record.generation
        : Number.NaN;
  if (Number.isNaN(generation)) return null;
  if (typeof record.continuationAllowed !== "boolean") return null;
  return {
    version: 1,
    requestId,
    jobId,
    sourceId,
    generation,
    owner,
    phase,
    tabId: record.tabId == null ? null : record.tabId,
    admittedAt,
    continuationAllowed: record.continuationAllowed,
  };
}

export function authorizeCollection(input: {
  credentialPresent: boolean;
  probe: unknown;
  binding: unknown;
  permission: RetailerPermissionState;
}): { ok: true; credentialId: string } | { ok: false; code: CommandErrorCode } {
  if (!input.credentialPresent) return { ok: false, code: "CREDENTIAL_REQUIRED" };
  const credential = classifyCredentialProbe(input.probe);
  if (credential.state === "expired") return { ok: false, code: "CREDENTIAL_EXPIRED" };
  if (credential.state === "revoked" || credential.state === "rejected") return { ok: false, code: "CREDENTIAL_REVOKED" };
  if (!credential.credentialAccepted) return { ok: false, code: "UNAVAILABLE" };
  const binding = interpretBindingResponse(input.binding);
  if (binding.connectionState === "expired") return { ok: false, code: "CREDENTIAL_EXPIRED" };
  if (binding.connectionState === "revoked") return { ok: false, code: "CREDENTIAL_REVOKED" };
  if (binding.workspaceBinding === "mismatch") return { ok: false, code: "ACCOUNT_MISMATCH" };
  if (binding.workspaceBinding === "unentitled") return { ok: false, code: "ENTITLEMENT_REQUIRED" };
  if (binding.workspaceBinding !== "bound" || !binding.credentialId) return { ok: false, code: "UNAVAILABLE" };
  if (input.permission === "unknown") return { ok: false, code: "HOST_PERMISSION_UNKNOWN" };
  if (input.permission !== "granted") return { ok: false, code: "HOST_PERMISSION_REQUIRED" };
  return { ok: true, credentialId: binding.credentialId };
}

export function readServerAssignment(response: unknown): { ok: true; assignment: ServerAssignment } | { ok: false; code: CommandErrorCode } {
  if (!response || typeof response !== "object") return { ok: false, code: "UNAVAILABLE" };
  const record = response as { ok?: unknown; assignment?: unknown; error?: { code?: unknown } };
  const errorCode = record.error && typeof record.error === "object" && typeof record.error.code === "string" ? record.error.code : "";
  if (errorCode === "CREDENTIAL_EXPIRED") return { ok: false, code: "CREDENTIAL_EXPIRED" };
  if (errorCode === "CREDENTIAL_REVOKED" || errorCode === "CREDENTIAL_REQUIRED") return { ok: false, code: "CREDENTIAL_REVOKED" };
  if (errorCode === "ACCOUNT_MISMATCH" || errorCode === "CROSS_ORGANIZATION") return { ok: false, code: "ACCOUNT_MISMATCH" };
  if (errorCode === "ENTITLEMENT_REQUIRED") return { ok: false, code: "ENTITLEMENT_REQUIRED" };
  if (errorCode === "NOT_FOUND" || record.assignment == null) return { ok: false, code: "EXECUTION_STOPPED" };
  if (!record.assignment || typeof record.assignment !== "object") return { ok: false, code: "UNAVAILABLE" };
  const assignment = record.assignment as Record<string, unknown>;
  const jobId = text(assignment.jobId, 80);
  const sourceId = text(assignment.sourceId, 64);
  const categoryUrls = Array.isArray(assignment.categoryUrls) ? assignment.categoryUrls.filter((item): item is string => typeof item === "string") : [];
  if (!jobId || !sourceId) return { ok: false, code: "EXECUTION_STOPPED" };
  const entry = authorizedAssignmentEntry(sourceId, categoryUrls);
  if (!entry.ok) return { ok: false, code: "ASSIGNMENT_REJECTED" };
  return {
    ok: true,
    assignment: {
      jobId,
      sourceId,
      categoryUrls,
      entryUrl: entry.url,
      cancellationRequested: assignment.cancellationRequested === true,
    },
  };
}

function nextOwnership(input: {
  requestId: string;
  jobId: string;
  sourceId: string;
  owner: CollectionOwner;
  nowIso: string;
  continuationAllowed: boolean;
}): CollectionOwnership {
  return {
    version: 1,
    requestId: input.requestId,
    jobId: input.jobId,
    sourceId: input.sourceId,
    generation: null,
    owner: input.owner,
    phase: "admitted",
    tabId: null,
    admittedAt: input.nowIso,
    continuationAllowed: input.continuationAllowed,
  };
}

function liveCollector(input: { supervision: AdmissionSupervision | null; collectorAlive: boolean | "unknown" }): boolean {
  if (!input.supervision) return false;
  if (input.supervision.phase !== "collecting" && input.supervision.phase !== "finalizing") return false;
  return input.collectorAlive !== false;
}

/**
 * Admit, join, or reject. Does not consult a lease timeout.
 * A live collector always rejects a different request.
 */
export function planCollectionAdmission(input: {
  existing: unknown;
  supervision: AdmissionSupervision | null;
  collectorAlive: boolean | "unknown";
  requestId: string;
  owner: CollectionOwner;
  command: CollectionCommandName;
  server: { jobId: string; sourceId: string; cancelled: boolean } | null;
  discoveryActive: boolean;
  nowIso: string;
}): AdmissionDecision {
  if (input.discoveryActive) return { action: "reject", code: "DISCOVERY_ACTIVE" };
  if (!input.server || input.server.cancelled) return { action: "reject", code: "EXECUTION_STOPPED" };
  const existing = parseCollectionOwnership(input.existing);
  const server = input.server;
  const continuationAllowed =
    input.owner === "athena" || input.owner === "continuation" || existing?.continuationAllowed === true;
  const ownership = nextOwnership({
    requestId: input.requestId,
    jobId: server.jobId,
    sourceId: server.sourceId,
    owner: input.owner === "continuation" ? "continuation" : input.owner,
    nowIso: input.nowIso,
    continuationAllowed,
  });
  if (existing && existing.requestId === input.requestId && existing.jobId === server.jobId) {
    return { action: "join", ownership: existing };
  }
  if (liveCollector(input)) return { action: "reject", code: "COLLECTION_ACTIVE" };
  if (input.collectorAlive === "unknown" && input.supervision && (input.supervision.phase === "collecting" || input.supervision.phase === "finalizing")) {
    return { action: "reject", code: "COLLECTION_ACTIVE" };
  }
  if (existing && existing.jobId === server.jobId && existing.sourceId === server.sourceId && existing.requestId !== input.requestId) {
    const recoverable =
      input.collectorAlive === false &&
      (input.supervision == null || input.supervision.sourceId === server.sourceId);
    if (!recoverable) return { action: "reject", code: "COLLECTION_ACTIVE" };
  }
  if (input.command === "continue-assigned" && input.owner === "continuation") {
    if (!existing?.continuationAllowed) return { action: "reject", code: "EXECUTION_STOPPED" };
    if (!input.supervision || input.supervision.phase !== "settled") return { action: "reject", code: "EXECUTION_STOPPED" };
    if (input.supervision.jobId !== server.jobId || input.supervision.sourceId === server.sourceId) {
      return { action: "reject", code: "EXECUTION_STOPPED" };
    }
  }
  return { action: "admit", ownership };
}

/**
 * Automatic transition reads the server. The same open retailer is not treated as the next one.
 * A live collector, a cancelled execution, or a failed binding stops the transition.
 */
export function planServerContinuation(input: {
  continuationAllowed: boolean;
  supervision: AdmissionSupervision | null;
  collectorAlive: boolean | "unknown";
  server: { jobId: string; sourceId: string; cancelled: boolean } | null;
  bindingOk: boolean;
}): "continue" | "stop" {
  if (!input.continuationAllowed || !input.bindingOk) return "stop";
  if (!input.server || input.server.cancelled) return "stop";
  if (input.collectorAlive !== false) return "stop";
  if (!input.supervision || input.supervision.phase !== "settled") return "stop";
  if (input.supervision.jobId !== input.server.jobId) return "stop";
  if (input.supervision.sourceId === input.server.sourceId) return "stop";
  return "continue";
}

export function planNavigationAbort(input: { startedEpoch: number; currentEpoch: number; serverCancelled: boolean }): boolean {
  return input.currentEpoch !== input.startedEpoch || input.serverCancelled;
}

function ownedToken(value: string | null): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

function sameEntry(liveUrl: string, assignedUrl: string, sourceId: string): boolean {
  const live = exactRetailerPage(liveUrl);
  const assigned = exactRetailerPage(assignedUrl);
  if (!live || !assigned || live.sourceId !== sourceId || assigned.sourceId !== sourceId) return false;
  try {
    const left = new URL(liveUrl);
    const right = new URL(assignedUrl);
    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return false;
  }
}

/**
 * Reuse the Assistant tab when its id still shows a retailer this Assistant opened.
 * A missing sessionStorage token after a cross-origin navigation does not by itself
 * abandon that tab. An unrelated URL is left alone and a new tab is created.
 */
export function planCollectionTab(input: {
  ownedTabId: number | null;
  ownedSourceId: string | null;
  liveTabId: number | null;
  liveUrl: string | null;
  storedToken: string | null;
  pageToken: string | null;
  assignedSourceId: string;
  assignedUrl: string;
  manualTabId: number | null;
  manualUrl: string | null;
}): { action: "create" } | { action: "navigate"; tabId: number } | { action: "use"; tabId: number } {
  if (
    input.manualTabId != null &&
    input.manualUrl &&
    sameEntry(input.manualUrl, input.assignedUrl, input.assignedSourceId)
  ) {
    return { action: "use", tabId: input.manualTabId };
  }
  if (input.ownedTabId == null || input.liveTabId == null || input.liveTabId !== input.ownedTabId || !input.liveUrl) {
    return { action: "create" };
  }
  const page = exactRetailerPage(input.liveUrl);
  if (!page) return { action: "create" };
  const tokenMatches = ownedToken(input.storedToken) && input.pageToken === input.storedToken;
  const knownRetailer = page.sourceId === input.ownedSourceId || page.sourceId === input.assignedSourceId;
  if (!tokenMatches && !knownRetailer) return { action: "create" };
  if (sameEntry(input.liveUrl, input.assignedUrl, input.assignedSourceId)) return { action: "use", tabId: input.ownedTabId };
  return { action: "navigate", tabId: input.ownedTabId };
}
