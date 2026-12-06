/**
 * Full Athena intelligence coverage requests.
 * Organization, requester, language, and status come from the server.
 * Persistence is the service-role submit function. No website is fetched.
 */

import { createHash } from "node:crypto";

import {
  COVERAGE_ORGANIZATION_NAME_MAX,
  COVERAGE_REQUEST_LIMIT,
  COVERAGE_REQUEST_WINDOW_MS,
  normalizeCoverageComparisonText,
  parseCoverageRequest,
  type ParsedCoverageRequest,
} from "@/lib/monitor/intelligenceCoverageRequest";
import type { OrganizationLanguage } from "@/services/organizationLanguage";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorOrganizationContext } from "@/services/monitor/monitorTypes";

export type CoverageRequestIdentity = {
  organizationId: string;
  organizationName: string | null;
  requesterUserId: string;
  requesterEmail: string | null;
  workspaceLanguage: OrganizationLanguage;
};

export type CoverageRequestConfirmation = {
  id: string;
  duplicate: boolean;
};

export type CoveragePersistenceInput = {
  organizationId: string;
  organizationName: string;
  requesterUserId: string;
  requesterEmail: string | null;
  companyOrBrand: string;
  websiteInput: string;
  websiteNormalized: string;
  industry: ParsedCoverageRequest["industry"];
  industryDetail: string | null;
  requirements: string;
  workspaceLanguage: OrganizationLanguage;
  fingerprint: string;
};

export type CoveragePersistence = {
  submit(input: CoveragePersistenceInput): Promise<CoverageRequestConfirmation>;
};

type StoredCoverageRequest = CoveragePersistenceInput & {
  id: string;
  createdAt: number;
  status: "new";
};

const FINGERPRINT_VERSION = "athena-intelligence-coverage-request-v1";

export function coverageRequestFingerprint(input: {
  organizationId: string;
  companyOrBrand: string;
  websiteNormalized: string;
  industry: string;
  industryDetail: string | null;
  requirements: string;
}): string {
  const payload = [
    FINGERPRINT_VERSION,
    input.organizationId,
    normalizeCoverageComparisonText(input.companyOrBrand),
    input.websiteNormalized,
    input.industry,
    normalizeCoverageComparisonText(input.industryDetail ?? ""),
    normalizeCoverageComparisonText(input.requirements),
  ].join("\n");
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function snapshotEmail(email: string | null): string | null {
  if (!email) return null;
  const value = email.trim();
  if (!value) return null;
  if (value.length > 320 || /\s/u.test(value) || !value.includes("@") || value.startsWith("@")) {
    throw new MonitorOperationError(
      "IDENTITY_UNAVAILABLE",
      "The account email cannot be recorded.",
    );
  }
  return value;
}

function requireOrganizationName(name: string | null): string {
  const value = name?.normalize("NFKC").trim() ?? "";
  if (!value || value.length > COVERAGE_ORGANIZATION_NAME_MAX || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new MonitorOperationError(
      "IDENTITY_UNAVAILABLE",
      "The organization name could not be resolved.",
    );
  }
  return value;
}

export function createMemoryCoveragePersistence(options?: {
  now?: () => Date;
}): CoveragePersistence & {
  snapshot(organizationId: string): StoredCoverageRequest[];
} {
  const now = options?.now ?? (() => new Date());
  const rows: StoredCoverageRequest[] = [];
  const tails = new Map<string, Promise<unknown>>();

  function exclusive<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
    const previous = tails.get(organizationId) ?? Promise.resolve();
    const run = previous.then(work, work);
    tails.set(
      organizationId,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  return {
    snapshot(organizationId: string) {
      return rows.filter((row) => row.organizationId === organizationId).map((row) => ({ ...row }));
    },
    submit(input: CoveragePersistenceInput) {
      return exclusive(input.organizationId, async () => {
        const existing = rows.find(
          (row) => row.organizationId === input.organizationId && row.fingerprint === input.fingerprint,
        );
        if (existing) return { id: existing.id, duplicate: true };
        const cutoff = now().getTime() - COVERAGE_REQUEST_WINDOW_MS;
        const recent = rows.filter(
          (row) => row.organizationId === input.organizationId && row.createdAt > cutoff,
        );
        if (recent.length >= COVERAGE_REQUEST_LIMIT) {
          throw new MonitorOperationError("RATE_LIMITED", "RATE_LIMITED");
        }
        const row: StoredCoverageRequest = {
          ...input,
          id: crypto.randomUUID(),
          createdAt: now().getTime(),
          status: "new",
        };
        rows.push(row);
        return { id: row.id, duplicate: false };
      });
    },
  };
}

export async function submitAuthorizedCoverageRequest(input: {
  body: unknown;
  authorize: () => Promise<MonitorOrganizationContext>;
  resolveIdentity: (context: MonitorOrganizationContext) => Promise<CoverageRequestIdentity>;
  persistence: CoveragePersistence;
}): Promise<{ coverageRequest: CoverageRequestConfirmation }> {
  const context = await input.authorize();
  const parsed = parseCoverageRequest(input.body);
  if (!parsed.ok) {
    throw new MonitorOperationError("INVALID_REQUEST", "INVALID_REQUEST");
  }
  const identity = await input.resolveIdentity(context);
  if (
    identity.organizationId !== context.organizationId ||
    identity.requesterUserId !== context.userId
  ) {
    throw new MonitorOperationError("CROSS_ORGANIZATION", "CROSS_ORGANIZATION");
  }
  const organizationName = requireOrganizationName(identity.organizationName);
  const requesterEmail = snapshotEmail(identity.requesterEmail);
  const fingerprint = coverageRequestFingerprint({
    organizationId: context.organizationId,
    companyOrBrand: parsed.value.companyOrBrand,
    websiteNormalized: parsed.value.websiteNormalized,
    industry: parsed.value.industry,
    industryDetail: parsed.value.industryDetail,
    requirements: parsed.value.requirements,
  });
  try {
    const confirmation = await input.persistence.submit({
      organizationId: context.organizationId,
      organizationName,
      requesterUserId: context.userId,
      requesterEmail,
      companyOrBrand: parsed.value.companyOrBrand,
      websiteInput: parsed.value.websiteInput,
      websiteNormalized: parsed.value.websiteNormalized,
      industry: parsed.value.industry,
      industryDetail: parsed.value.industryDetail,
      requirements: parsed.value.requirements,
      workspaceLanguage: identity.workspaceLanguage,
      fingerprint,
    });
    return { coverageRequest: { id: confirmation.id, duplicate: confirmation.duplicate } };
  } catch (error) {
    if (error instanceof MonitorOperationError) throw error;
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
}

type SupabaseRpcError = {
  message?: string;
  details?: string;
  hint?: string;
};

function persistenceError(error: SupabaseRpcError): MonitorOperationError {
  const text = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`;
  if (text.includes("ATHENA_INTELLIGENCE_COVERAGE_RATE_LIMIT")) {
    return new MonitorOperationError("RATE_LIMITED", "RATE_LIMITED");
  }
  if (
    text.includes("ATHENA_INTELLIGENCE_COVERAGE_ORGANIZATION_MISSING") ||
    text.includes("ATHENA_INTELLIGENCE_COVERAGE_REQUESTER_MISSING")
  ) {
    return new MonitorOperationError(
      "IDENTITY_UNAVAILABLE",
      "The authenticated account could not be resolved.",
    );
  }
  return new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
}

export async function persistCoverageWithSupabase(
  input: CoveragePersistenceInput,
): Promise<CoverageRequestConfirmation> {
  const { supabaseAdmin } = await import("@/lib/supabaseAdmin");
  const { data, error } = await supabaseAdmin.rpc("submit_athena_intelligence_coverage_request", {
    p_organization_id: input.organizationId,
    p_organization_name: input.organizationName,
    p_requester_user_id: input.requesterUserId,
    p_requester_email: input.requesterEmail,
    p_company_or_brand: input.companyOrBrand,
    p_website_input: input.websiteInput,
    p_website_normalized: input.websiteNormalized,
    p_industry: input.industry,
    p_industry_detail: input.industryDetail,
    p_requirements: input.requirements,
    p_workspace_language: input.workspaceLanguage,
    p_fingerprint: input.fingerprint,
  });
  if (error) throw persistenceError(error);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { request_id?: string; is_duplicate?: boolean }
    | null
    | undefined;
  if (!row?.request_id) {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
  return { id: row.request_id, duplicate: row.is_duplicate === true };
}

/**
 * Organization name is organizations.name.
 * Requester email is auth.users.email. A blank email is stored as null.
 * The organization commercial contact is not the requester identity.
 */
export async function resolveCoverageRequestIdentity(
  context: MonitorOrganizationContext,
): Promise<CoverageRequestIdentity> {
  const [{ getOrganizationById }, { resolveOrganizationLanguageValue }, { supabaseAdmin }] =
    await Promise.all([
      import("@/services/organizationService"),
      import("@/services/organizationLanguage"),
      import("@/lib/supabaseAdmin"),
    ]);
  const organization = await getOrganizationById(context.organizationId);
  const organizationName = organization?.name?.trim() || null;
  if (!organization || !organizationName) {
    throw new MonitorOperationError(
      "IDENTITY_UNAVAILABLE",
      "The organization name could not be resolved.",
    );
  }
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(context.userId);
  if (error || !data.user || data.user.id !== context.userId) {
    throw new MonitorOperationError(
      "IDENTITY_UNAVAILABLE",
      "The authenticated account could not be resolved.",
    );
  }
  return {
    organizationId: context.organizationId,
    organizationName,
    requesterUserId: context.userId,
    requesterEmail: data.user.email?.trim() || null,
    workspaceLanguage: resolveOrganizationLanguageValue(organization.language),
  };
}
