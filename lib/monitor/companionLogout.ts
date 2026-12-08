/**
 * Decisions for signing out of Athena while a Browser Assistant may be connected.
 * The page never receives the bearer. The extension presents it to Athena,
 * and Athena revokes only the credential that bearer identifies.
 */

export const LOGOUT_RELEASE_TIMEOUT_MS = 8_000;

export function logoutSubmissionPlan(bridgePresent: boolean): "immediate" | "release" {
  return bridgePresent ? "release" : "immediate";
}

export function credentialOverwritePlan(input: {
  stored: boolean;
  sameToken: boolean;
  explicitReplace: boolean;
  activeCollection: boolean;
}): "store" | "keep" | "replace" | "refuse" {
  if (input.activeCollection && !(input.stored && input.sameToken)) return "refuse";
  if (!input.stored) return "store";
  if (input.sameToken) return "keep";
  if (!input.explicitReplace) return "refuse";
  return "replace";
}

/** Local removal follows a confirmed server revocation. A rejected owner keeps the stored credential. */
export function localRemovalAfterRelease(input: {
  serverRevoked: boolean;
  alreadyRevoked: boolean;
  ownershipRejected: boolean;
}): boolean {
  return (
    releaseLocalDisposition({
      credentialPresent: true,
      serverRevoked: input.serverRevoked,
      alreadyRevoked: input.alreadyRevoked,
      ownershipRejected: input.ownershipRejected,
    }) === "remove"
  );
}

/**
 * Unconfirmed revocation keeps the credential and quarantines it.
 * Ownership rejection leaves another account's credential untouched.
 */
export function releaseLocalDisposition(input: {
  credentialPresent: boolean;
  serverRevoked: boolean;
  alreadyRevoked: boolean;
  ownershipRejected: boolean;
}): "remove" | "retain" | "quarantine" {
  if (!input.credentialPresent || input.ownershipRejected) return "retain";
  if (input.serverRevoked || input.alreadyRevoked) return "remove";
  return "quarantine";
}

/** Durable across service-worker suspension. The bearer is never stored here. */
export const CONNECTION_QUARANTINE_STORAGE_KEY = "athenaCompanionConnectionQuarantine";

export type ConnectionQuarantine = {
  version: 1;
  reason: "revocation_unconfirmed";
  athenaOrigin: string;
  credentialId: string | null;
  quarantinedAt: string;
};

const QUARANTINE_KEYS = new Set(["version", "reason", "athenaOrigin", "credentialId", "quarantinedAt"]);
const CREDENTIAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function plainText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || trimmed.includes("amc_")) return null;
  return trimmed;
}

function athenaOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.username !== "" || url.password !== "") return null;
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.origin.includes("amc_")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function connectionQuarantineRecord(input: {
  athenaOrigin: string;
  credentialId: string | null;
  quarantinedAt: string;
}): ConnectionQuarantine | null {
  const origin = athenaOrigin(input.athenaOrigin);
  const quarantinedAt = plainText(input.quarantinedAt, 40);
  if (!origin || !quarantinedAt || Number.isNaN(Date.parse(quarantinedAt))) return null;
  const credentialId =
    input.credentialId == null ? null : CREDENTIAL_ID.test(input.credentialId) ? input.credentialId : null;
  return {
    version: 1,
    reason: "revocation_unconfirmed",
    athenaOrigin: origin,
    credentialId,
    quarantinedAt,
  };
}

export function parseConnectionQuarantine(value: unknown): ConnectionQuarantine | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !QUARANTINE_KEYS.has(key))) return null;
  if (record.version !== 1 || record.reason !== "revocation_unconfirmed") return null;
  const origin = typeof record.athenaOrigin === "string" ? athenaOrigin(record.athenaOrigin) : null;
  const quarantinedAt = plainText(record.quarantinedAt, 40);
  if (!origin || !quarantinedAt || Number.isNaN(Date.parse(quarantinedAt))) return null;
  if (record.athenaOrigin !== origin) return null;
  if (record.credentialId != null && (typeof record.credentialId !== "string" || !CREDENTIAL_ID.test(record.credentialId))) return null;
  return {
    version: 1,
    reason: "revocation_unconfirmed",
    athenaOrigin: origin,
    credentialId: record.credentialId == null ? null : record.credentialId,
    quarantinedAt,
  };
}

export function operationBlockedByQuarantine(quarantine: ConnectionQuarantine | null): boolean {
  return quarantine != null;
}

/** Explicit replace is recovery. The same stored credential is not reused on its own. */
export function quarantinedCredentialRecovery(input: {
  quarantined: boolean;
  explicitReplace: boolean;
}): "open" | "recover" | "blocked" {
  if (!input.quarantined) return "open";
  if (input.explicitReplace) return "recover";
  return "blocked";
}

export function secureDisconnectConfirmed(input: { revoked: boolean; localRemoved: boolean }): boolean {
  return input.revoked && input.localRemoved;
}

/**
 * A stored credential is connected only when Athena has verified it for this session.
 * Another account does not inherit collection, categories, or observations.
 */
export function accountTransitionConnection(input: {
  sessionUserId: string | null;
  credentialUserId: string | null;
  credentialRevoked: boolean;
  bindingVerified: boolean;
}): "connected" | "activation_required" | "expired_or_revoked" | "different_account" | "unverified" {
  if (!input.bindingVerified) return "unverified";
  if (!input.credentialUserId) return "activation_required";
  if (input.credentialRevoked) return "expired_or_revoked";
  if (!input.sessionUserId || input.sessionUserId !== input.credentialUserId) return "different_account";
  return "connected";
}

export function popupDisconnectPlan(): {
  removeLocal: false;
  claimSecureDisconnect: false;
  openAthena: true;
} {
  return { removeLocal: false, claimSecureDisconnect: false, openAthena: true };
}

export function retailerAttentionGuidance(input: {
  kind: "discovery" | "analysis";
  jobTerminal: boolean;
}): { focusOwnedRetailer: true; followUp: "retry-discovery" | "resume-analysis" | "new-analysis" } {
  if (input.kind === "discovery") return { focusOwnedRetailer: true, followUp: "retry-discovery" };
  if (input.jobTerminal) return { focusOwnedRetailer: true, followUp: "new-analysis" };
  return { focusOwnedRetailer: true, followUp: "resume-analysis" };
}

const CANCELLATION = new Set(["none", "requested", "terminal", "unconfirmed"]);

export function readReleaseCancellation(value: unknown): "none" | "requested" | "terminal" | "unconfirmed" | "unavailable" {
  return typeof value === "string" && CANCELLATION.has(value)
    ? (value as "none" | "requested" | "terminal" | "unconfirmed")
    : "unavailable";
}
