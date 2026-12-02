/**
 * Tenant presentation for a persisted Deep Scrape failure.
 * Does not rewrite the job row. Recovery must be newer than the failure
 * and must match the operation that failed.
 */

import type { PublishedGenerationRecoveryLookup } from "@/services/generationJobs/generationJobService";
import { deepIntelligenceHasUsableContent } from "@/services/websiteLearning/deepScrape/deepWebsiteIntelligence";
import { formatTenantDeepScrapeError } from "@/services/websiteLearning/deepScrape/deepScrapeJobTypes";

const FOLLOW_ON_GENERATION_CODES = new Set([
  "PROSPECT_GENERATION_FAILED",
  "PERSONA_GENERATION_FAILED",
  "RETRYABLE_GENERATION_ERROR",
  "TERMINAL_GENERATION_ERROR",
  "PIPELINE_FAILED",
  "MISSING_FOLLOW_ON_JOB",
  "DEPLOYMENT_ASSETS_INSUFFICIENT_DIVERGENCE",
  "INCOMPLETEPROSPECTDEPLOYMENTASSETSERROR",
  "INCOMPLETEPROSPECTPUBLICATIONERROR",
  "INCOMPLETEPERSONADEPLOYMENTASSETSERROR",
  "INCOMPLETEPERSONAPUBLICATIONERROR",
]);

export type DeepScrapeFailureClass = "website_research" | "follow_on_generation";

export type DeepScrapeErrorPresentation = {
  errorCode: string | null;
  errorMessage: string | null;
  errorSuperseded: boolean;
};

type FailedJobEvidence = {
  status: string;
  errorCode: string | null;
  errorMessage?: string | null;
  completedAt: string | null;
  updatedAt?: string | null;
  prospectId: string;
  organizationId: string;
};

type ProspectEvidence = {
  id: string;
  organizationId: string;
  discussionId: string | null;
  websiteIntelligence: Record<string, unknown> | null;
};

function normalizedCode(errorCode: string | null | undefined): string {
  return String(errorCode ?? "").trim().toUpperCase();
}

export function classifyPersistedDeepScrapeFailure(
  errorCode: string | null | undefined,
): DeepScrapeFailureClass {
  return FOLLOW_ON_GENERATION_CODES.has(normalizedCode(errorCode))
    ? "follow_on_generation"
    : "website_research";
}

function failureInstant(job: FailedJobEvidence): number | null {
  const raw = job.completedAt?.trim() || job.updatedAt?.trim() || "";
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function websiteResearchSupersedes(input: {
  prospect: ProspectEvidence;
  failedAt: number;
}): boolean {
  const intelligence = input.prospect.websiteIntelligence;
  if (!intelligence) return false;
  // A failed full Deep Scrape is recovered only by a later full Deep Scrape.
  if (intelligence.provider !== "deep_v1") return false;
  if (
    typeof intelligence.pages_analyzed !== "number" ||
    !(intelligence.pages_analyzed > 0)
  ) {
    return false;
  }
  if (!deepIntelligenceHasUsableContent(intelligence)) return false;
  const scrapedAt =
    typeof intelligence.scraped_at === "string"
      ? Date.parse(intelligence.scraped_at)
      : Number.NaN;
  return Number.isFinite(scrapedAt) && scrapedAt > input.failedAt;
}

function generationSupersedes(input: {
  job: FailedJobEvidence;
  prospect: ProspectEvidence;
  failedAt: number;
  recovery: PublishedGenerationRecoveryLookup;
}): boolean {
  if (input.recovery.outcome !== "found") return false;
  const discussionId = input.prospect.discussionId?.trim() || "";
  if (
    !discussionId ||
    input.recovery.organizationId !== input.prospect.organizationId ||
    input.recovery.discussionId !== discussionId ||
    input.job.organizationId !== input.prospect.organizationId ||
    input.job.prospectId !== input.prospect.id
  ) {
    return false;
  }
  const completedAt = Date.parse(input.recovery.completedAt);
  return (
    Boolean(input.recovery.publishedVersionId.trim()) &&
    Number.isFinite(completedAt) &&
    completedAt > input.failedAt
  );
}

export async function presentProspectDeepScrapeJobError(input: {
  job: FailedJobEvidence;
  prospect: ProspectEvidence;
  loadGenerationRecovery?: (
    completedAfter: string,
  ) => Promise<PublishedGenerationRecoveryLookup>;
}): Promise<DeepScrapeErrorPresentation> {
  const tenant = formatTenantDeepScrapeError(
    input.job.errorCode,
    input.job.errorMessage,
  );

  if (input.job.status !== "failed") {
    return {
      errorCode: input.job.errorCode ? tenant.errorCode : null,
      errorMessage: input.job.errorCode ? tenant.errorMessage : null,
      errorSuperseded: false,
    };
  }

  if (
    input.job.prospectId !== input.prospect.id ||
    input.job.organizationId !== input.prospect.organizationId
  ) {
    return {
      errorCode: tenant.errorCode,
      errorMessage: tenant.errorMessage,
      errorSuperseded: false,
    };
  }

  const failedAt = failureInstant(input.job);
  if (failedAt === null) {
    return {
      errorCode: tenant.errorCode,
      errorMessage: tenant.errorMessage,
      errorSuperseded: false,
    };
  }

  const failureClass = classifyPersistedDeepScrapeFailure(input.job.errorCode);
  try {
    if (failureClass === "website_research") {
      if (
        websiteResearchSupersedes({
          prospect: input.prospect,
          failedAt,
        })
      ) {
        return { errorCode: null, errorMessage: null, errorSuperseded: true };
      }
    } else {
      const completedAfter =
        input.job.completedAt?.trim() || input.job.updatedAt?.trim() || "";
      const recovery = input.loadGenerationRecovery
        ? await input.loadGenerationRecovery(completedAfter)
        : { outcome: "none" as const };
      if (recovery.outcome === "error") {
        return {
          errorCode: tenant.errorCode,
          errorMessage: tenant.errorMessage,
          errorSuperseded: false,
        };
      }
      if (
        generationSupersedes({
          job: input.job,
          prospect: input.prospect,
          failedAt,
          recovery,
        })
      ) {
        return { errorCode: null, errorMessage: null, errorSuperseded: true };
      }
    }
  } catch {
    return {
      errorCode: tenant.errorCode,
      errorMessage: tenant.errorMessage,
      errorSuperseded: false,
    };
  }

  return {
    errorCode: tenant.errorCode,
    errorMessage: tenant.errorMessage,
    errorSuperseded: false,
  };
}
