/**
 * Admission, navigation, and synchronization decisions for Athena-controlled
 * category discovery. Chrome calls stay in the service worker.
 * One in-memory turn serializes admission. A durable record only lets a
 * restarted worker reject or replace an interrupted operation.
 */

import {
  classifyCredentialProbe,
  interpretBindingResponse,
  exactRetailerPage,
  registeredRetailerEntryUrl,
  retailerInjectionTarget,
  type CommandErrorCode,
  type ConnectionState,
  type RegisteredRetailerId,
  type RetailerPermissionState,
} from "./commandProtocol";

export const DISCOVERY_FRESH_MS = 60_000;
export const DISCOVERY_READY_MS = 20_000;
export const DISCOVERY_RESPONSE_MS = 40_000;
/** One Assistant-owned retailer tab. Discovery and collection share it. */
export const OWNED_TAB_KEY = "athenaCompanionOwnedTab";

export type DiscoveryOwner = "athena" | "popup";

export type DiscoveryRunRecord = {
  version: 1;
  requestId: string;
  sourceId: RegisteredRetailerId;
  owner: DiscoveryOwner;
  startedAt: number;
  tabId: number | null;
};

export type RetailerOperationResult =
  | { ok: true; opened: true; synchronized: false; categoryCount: 0 }
  | { ok: true; opened: true; synchronized: true; categoryCount: number }
  | { ok: false; code: CommandErrorCode };

const RECORD_KEYS = new Set(["version", "requestId", "sourceId", "owner", "startedAt", "tabId"]);
const SOURCES = new Set<RegisteredRetailerId>(["bonobo", "breal", "cache-cache"]);

export function parseDiscoveryRun(value: unknown): DiscoveryRunRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !RECORD_KEYS.has(key))) return null;
  if (record.version !== 1) return null;
  if (typeof record.requestId !== "string" || record.requestId.length === 0 || record.requestId.length > 64) return null;
  if (typeof record.sourceId !== "string" || !SOURCES.has(record.sourceId as RegisteredRetailerId)) return null;
  if (record.owner !== "athena" && record.owner !== "popup") return null;
  if (typeof record.startedAt !== "number" || !Number.isFinite(record.startedAt)) return null;
  if (record.tabId != null && (typeof record.tabId !== "number" || !Number.isInteger(record.tabId) || record.tabId < 0)) return null;
  return {
    version: 1,
    requestId: record.requestId,
    sourceId: record.sourceId as RegisteredRetailerId,
    owner: record.owner,
    startedAt: record.startedAt,
    tabId: record.tabId == null ? null : record.tabId,
  };
}

export function planDurableDiscovery(input: {
  existing: unknown;
  requestId: string;
  sourceId: RegisteredRetailerId;
  owner: DiscoveryOwner;
  nowMs: number;
  freshMs?: number;
}): { action: "reject"; code: "DISCOVERY_ACTIVE" } | { action: "start"; record: DiscoveryRunRecord; interruptedPrevious: boolean } {
  const freshMs = input.freshMs ?? DISCOVERY_FRESH_MS;
  const existing = parseDiscoveryRun(input.existing);
  const next: DiscoveryRunRecord = {
    version: 1,
    requestId: input.requestId,
    sourceId: input.sourceId,
    owner: input.owner,
    startedAt: input.nowMs,
    tabId: null,
  };
  if (!existing) return { action: "start", record: next, interruptedPrevious: false };
  const age = input.nowMs - existing.startedAt;
  if (age >= 0 && age < freshMs) return { action: "reject", code: "DISCOVERY_ACTIVE" };
  return { action: "start", record: next, interruptedPrevious: true };
}

let discoveryHeld = false;

/** Synchronous claim. Two admissions cannot both pass before the first await. */
export function claimDiscoveryTurn(): boolean {
  if (discoveryHeld) return false;
  discoveryHeld = true;
  return true;
}

export function releaseDiscoveryTurn(): void {
  discoveryHeld = false;
}

export function discoveryTurnHeld(): boolean {
  return discoveryHeld;
}

let sessionReleaseEpoch = 0;

/** Logout bumps this before any await so an in-flight discovery can stop without syncing categories. */
export function beginSessionRelease(): number {
  sessionReleaseEpoch += 1;
  return sessionReleaseEpoch;
}

export function currentSessionRelease(): number {
  return sessionReleaseEpoch;
}

export function resetSessionReleaseForTests(): void {
  sessionReleaseEpoch = 0;
}

export function authorizeRegisteredDiscovery(input: {
  credentialPresent: boolean;
  probe: unknown;
  binding: unknown;
  permission: RetailerPermissionState;
  activeCollection: boolean;
}): { ok: true; credentialId: string } | { ok: false; code: CommandErrorCode } {
  if (input.activeCollection) return { ok: false, code: "COLLECTION_ACTIVE" };
  if (!input.credentialPresent) return { ok: false, code: "CREDENTIAL_REQUIRED" };
  const credential = classifyCredentialProbe(input.probe);
  const expiredOrRevoked = credentialFailure(credential.state);
  if (expiredOrRevoked) return { ok: false, code: expiredOrRevoked };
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

function credentialFailure(state: ConnectionState): CommandErrorCode | null {
  if (state === "expired") return "CREDENTIAL_EXPIRED";
  if (state === "revoked" || state === "rejected") return "CREDENTIAL_REVOKED";
  if (state === "absent") return "CREDENTIAL_REQUIRED";
  return null;
}

export function acceptRetailerNavigation(finalUrl: string, sourceId: string): { ok: true; origin: string } | { ok: false } {
  const origin = retailerInjectionTarget(finalUrl, sourceId);
  if (!origin) return { ok: false };
  const entry = registeredRetailerEntryUrl(sourceId);
  if (!entry) return { ok: false };
  return { ok: true, origin };
}

function ownedToken(value: string | null): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

/**
 * A matching tab id is not ownership. Chrome reuses ids, and the URL must be
 * one of the registered retailer origins. The page token is written only by
 * the Assistant into a tab it opened.
 */
export function planOwnedTab(input: {
  ownedTabId: number | null;
  liveTabId: number | null;
  liveUrl: string | null;
  storedToken: string | null;
  pageToken: string | null;
}): { action: "create" } | { action: "reuse"; tabId: number } {
  if (input.ownedTabId == null || input.liveTabId == null || input.liveTabId !== input.ownedTabId) return { action: "create" };
  if (!input.liveUrl || !exactRetailerPage(input.liveUrl)) return { action: "create" };
  if (!ownedToken(input.storedToken) || input.pageToken !== input.storedToken) return { action: "create" };
  return { action: "reuse", tabId: input.ownedTabId };
}

/** Close only a tab whose id and Assistant owner token both match. The runtime does not close tabs. */
export function planTabClose(input: {
  ownedTabId: number | null;
  tabId: number;
  storedToken: string | null;
  pageToken: string | null;
}): "close" | "leave" {
  if (input.ownedTabId == null || input.tabId !== input.ownedTabId) return "leave";
  if (!ownedToken(input.storedToken) || input.pageToken !== input.storedToken) return "leave";
  return "close";
}

export function confirmSynchronizedDiscovery(
  response: unknown,
  requestId: string,
): { ok: true; synchronized: true; categoryCount: number } | { ok: true; synchronized: false; categoryCount: 0 } | { ok: false; code: CommandErrorCode } {
  if (!response || typeof response !== "object") return { ok: false, code: "SYNC_UNCONFIRMED" };
  const record = response as Record<string, unknown>;
  if (record.requestId !== requestId) return { ok: false, code: "STALE_RESPONSE" };
  const error = typeof record.error === "string" ? record.error : "";
  if (error === "NONE_FOUND") return { ok: true, synchronized: false, categoryCount: 0 };
  if (error === "ACCESS_DENIED" || /challenge|denying access|HTTP \d+/i.test(error)) return { ok: false, code: "ACCESS_DENIED" };
  if (error === "COLLECTION_ACTIVE") return { ok: false, code: "COLLECTION_ACTIVE" };
  if (record.ok !== true || record.synchronized !== true) return { ok: false, code: "SYNC_UNCONFIRMED" };
  const categoryCount = record.categoryCount;
  if (typeof categoryCount !== "number" || !Number.isInteger(categoryCount) || categoryCount < 1) {
    return { ok: false, code: "SYNC_UNCONFIRMED" };
  }
  return { ok: true, synchronized: true, categoryCount };
}

export function localCredentialRemoval(input: {
  serverConfirmed: boolean;
  requestedId: string | null;
  storedId: string | null;
  requestedGeneration: string | null;
  storedGeneration: string | null;
}): { action: "keep" } | { action: "remove" } | { action: "mismatch" } {
  if (!input.serverConfirmed && !input.requestedGeneration) return { action: "keep" };
  if (input.requestedGeneration) {
    if (!input.storedGeneration || input.storedGeneration !== input.requestedGeneration) return { action: "mismatch" };
    return { action: "remove" };
  }
  if (!input.requestedId || !input.storedId || input.storedId !== input.requestedId) return { action: "mismatch" };
  return { action: "remove" };
}
