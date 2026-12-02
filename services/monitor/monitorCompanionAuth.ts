/**
 * Scoped companion credentials.
 * The plaintext token is returned once. The server stores only its hash.
 * Organization and user come from the authenticated session, never from the extension body.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { assertFullAthenaMonitorAccess, type MonitorPlanResolver } from "@/services/monitor/monitorAuthorization";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorStore } from "@/services/monitor/monitorStore";

export const COMPANION_CREDENTIAL_SCOPE = "monitor:collect";
export const COMPANION_CREDENTIAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_PREFIX = "amc_";

export type CompanionCredentialRecord = {
  id: string;
  organizationId: string;
  userId: string;
  tokenHash: string;
  scopes: string[];
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type CompanionCategorySuggestion = {
  organizationId: string;
  registeredSourceId: string;
  canonicalUrl: string;
  displayName: string;
  categoryKey: string;
  discoveredAt: string;
};

export function companionTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createCompanionToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function assertCompanionTokenShape(token: string): string {
  if (!/^amc_[A-Za-z0-9_-]{40,80}$/.test(token)) {
    throw new MonitorOperationError("CREDENTIAL_REQUIRED", "Companion credential is required.");
  }
  return token;
}

export function rejectUntrustedTenantFields(body: Record<string, unknown>): void {
  const forbidden = ["organizationId", "organization_id", "userId", "user_id", "orgId"];
  if (forbidden.some((key) => key in body)) {
    throw new MonitorOperationError(
      "INVALID_REQUEST",
      "Organization identity is taken from the credential.",
    );
  }
}

export async function issueCompanionCredential(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  organizationId: string;
  userId: string;
  now: Date;
  id: string;
}): Promise<{ credential: CompanionCredentialRecord; token: string }> {
  await assertFullAthenaMonitorAccess(input.organizationId, input.resolvePlan);
  if (!input.userId.trim()) {
    throw new MonitorOperationError("ENTITLEMENT_REQUIRED", "Full Athena is required.");
  }
  const token = createCompanionToken();
  const record: CompanionCredentialRecord = {
    id: input.id,
    organizationId: input.organizationId,
    userId: input.userId,
    tokenHash: companionTokenHash(token),
    scopes: [COMPANION_CREDENTIAL_SCOPE],
    expiresAt: new Date(input.now.getTime() + COMPANION_CREDENTIAL_TTL_MS).toISOString(),
    revokedAt: null,
    createdAt: input.now.toISOString(),
    lastUsedAt: null,
  };
  await input.store.saveCompanionCredential(record);
  return { credential: record, token };
}

export async function resolveCompanionCredential(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
}): Promise<CompanionCredentialRecord> {
  const token = assertCompanionTokenShape(input.token);
  const record = await input.store.findCompanionCredentialByHash(companionTokenHash(token));
  if (!record || !hashesEqual(record.tokenHash, companionTokenHash(token))) {
    throw new MonitorOperationError("CREDENTIAL_REQUIRED", "Companion credential is required.");
  }
  if (!record.scopes.includes(COMPANION_CREDENTIAL_SCOPE)) {
    throw new MonitorOperationError("CREDENTIAL_REQUIRED", "Companion credential is required.");
  }
  if (record.revokedAt) {
    throw new MonitorOperationError("CREDENTIAL_REVOKED", "Companion credential was revoked.");
  }
  if (Date.parse(record.expiresAt) <= input.now.getTime()) {
    throw new MonitorOperationError("CREDENTIAL_EXPIRED", "Companion credential has expired.");
  }
  await assertFullAthenaMonitorAccess(record.organizationId, input.resolvePlan);
  await input.store.touchCompanionCredential(record.id, input.now.toISOString());
  return record;
}
