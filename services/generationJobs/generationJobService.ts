import { randomUUID } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { normalizeClaimRpcResult } from "@/services/generationJobs/generationJobClaimResult";
import {
  GENERATION_JOB_RETRY_BACKOFF_MS,
  type AthenaGenerationJob,
  type AthenaGenerationTriggerType,
} from "@/services/generationJobs/generationJobTypes";
import { getAthenaWorkerConfig } from "@/services/generationJobs/generationJobWorkerConfig";
import { INITIAL_RESEARCH_FALLBACK_GENERATION_KEY } from "@/services/websiteLearning/deepScrape/initialResearchPolicy";

export function mapGenerationJobRow(
  row: Record<string, unknown>,
): AthenaGenerationJob {
  return {
    id: row.id as string,
    organization_id: row.organization_id as string,
    discussion_id: row.discussion_id as string,
    discussion_update_id: (row.discussion_update_id as string | null) ?? null,
    trigger_type: row.trigger_type as AthenaGenerationTriggerType,
    requested_by: (row.requested_by as string | null) ?? null,
    status: row.status as AthenaGenerationJob["status"],
    current_stage: (row.current_stage as string | null) ?? null,
    progress: (row.progress as Record<string, unknown>) ?? {},
    attempt_count: Number(row.attempt_count ?? 0),
    max_attempts: Number(row.max_attempts ?? getAthenaWorkerConfig().maxAttempts),
    regeneration_run_id: (row.regeneration_run_id as string | null) ?? null,
    analysis_id: (row.analysis_id as string | null) ?? null,
    opportunity_id: (row.opportunity_id as string | null) ?? null,
    review_id: (row.review_id as string | null) ?? null,
    blueprint_id: (row.blueprint_id as string | null) ?? null,
    executive_version_id: (row.executive_version_id as string | null) ?? null,
    published_version_id: (row.published_version_id as string | null) ?? null,
    error_code: (row.error_code as string | null) ?? null,
    error_message: (row.error_message as string | null) ?? null,
    error_metadata:
      (row.error_metadata as Record<string, unknown> | null) ?? null,
    claimed_by: (row.claimed_by as string | null) ?? null,
    claim_token: (row.claim_token as string | null) ?? null,
    claimed_at: (row.claimed_at as string | null) ?? null,
    claim_expires_at: (row.claim_expires_at as string | null) ?? null,
    heartbeat_at: (row.heartbeat_at as string | null) ?? null,
    next_attempt_at: (row.next_attempt_at as string | null) ?? null,
    started_at: (row.started_at as string | null) ?? null,
    completed_at: (row.completed_at as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

function touch(): string {
  return new Date().toISOString();
}

export class ActiveGenerationJobConflictError extends Error {
  existingJob: AthenaGenerationJob;

  constructor(existingJob: AthenaGenerationJob) {
    super("ACTIVE_JOB_EXISTS");
    this.name = "ActiveGenerationJobConflictError";
    this.existingJob = existingJob;
  }
}

/**
 * Active queued, processing, or retryable generation for one organization
 * and discussion. `none` is a successful read with no matching row.
 * `error` means the read failed and is not proof that nothing is active.
 * Other organizations and discussions are not read.
 */
export type ActiveGenerationJobLookup =
  | { outcome: "found"; job: AthenaGenerationJob }
  | { outcome: "none" }
  | { outcome: "error" };

export async function readActiveGenerationJobForDiscussion(
  discussionId: string,
  organizationId: string,
): Promise<ActiveGenerationJobLookup> {
  const discussion = discussionId.trim();
  const organization = organizationId.trim();
  if (!discussion || !organization) return { outcome: "none" };

  const { data, error } = await supabaseAdmin
    .from("athena_generation_jobs")
    .select("*")
    .eq("discussion_id", discussion)
    .eq("organization_id", organization)
    .in("status", ["queued", "processing", "retryable"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to load active job:", {
      discussionId: discussion,
      organizationId: organization,
      error: error.message,
    });
    return { outcome: "error" };
  }

  return data
    ? { outcome: "found", job: mapGenerationJobRow(data) }
    : { outcome: "none" };
}

/**
 * Best-effort active job. A database error stays null so observability and
 * coalescing callers keep their current behavior. Initial Deep Scrape
 * scheduling and evidence-free settlement must use
 * readActiveGenerationJobForDiscussion instead.
 */
export async function getActiveGenerationJobForDiscussion(
  discussionId: string,
  organizationId: string,
): Promise<AthenaGenerationJob | null> {
  const lookup = await readActiveGenerationJobForDiscussion(
    discussionId,
    organizationId,
  );
  if (lookup.outcome !== "found") return null;
  return lookup.job;
}

/** Latest job for a discussion regardless of status (read-only observability). */
export async function getLatestGenerationJobForDiscussion(
  discussionId: string,
  organizationId: string,
): Promise<AthenaGenerationJob | null> {
  const { data, error } = await supabaseAdmin
    .from("athena_generation_jobs")
    .select("*")
    .eq("discussion_id", discussionId)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to load latest job:", {
      discussionId,
      organizationId,
      error: error.message,
    });
    return null;
  }

  return data ? mapGenerationJobRow(data) : null;
}

export type PublishedGenerationRecoveryLookup =
  | {
      outcome: "found";
      organizationId: string;
      discussionId: string;
      completedAt: string;
      publishedVersionId: string;
    }
  | { outcome: "none" }
  | { outcome: "error" };

/**
 * One scoped read for a completed generation that published an Executive
 * Version after `completedAfter`, for this organization and discussion only.
 * A database error is `error` and must not be treated as recovery.
 */
export async function findCompletedPublishedGenerationAfter(input: {
  organizationId: string;
  discussionId: string;
  completedAfter: string;
}): Promise<PublishedGenerationRecoveryLookup> {
  const organizationId = input.organizationId.trim();
  const discussionId = input.discussionId.trim();
  const completedAfter = input.completedAfter.trim();
  if (!organizationId || !discussionId || !completedAfter) {
    return { outcome: "none" };
  }

  const { data, error } = await supabaseAdmin
    .from("athena_generation_jobs")
    .select(
      "organization_id, discussion_id, status, completed_at, published_version_id",
    )
    .eq("organization_id", organizationId)
    .eq("discussion_id", discussionId)
    .eq("status", "completed")
    .gt("completed_at", completedAfter)
    .not("published_version_id", "is", null)
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to load published generation recovery:", {
      discussionId,
      organizationId,
      error: error.message,
    });
    return { outcome: "error" };
  }

  if (!data) return { outcome: "none" };

  const publishedVersionId =
    typeof data.published_version_id === "string"
      ? data.published_version_id.trim()
      : "";
  const completedAt =
    typeof data.completed_at === "string" ? data.completed_at.trim() : "";
  const rowOrganizationId = String(data.organization_id ?? "");
  const rowDiscussionId = String(data.discussion_id ?? "");
  if (
    !publishedVersionId ||
    !completedAt ||
    rowOrganizationId !== organizationId ||
    rowDiscussionId !== discussionId
  ) {
    return { outcome: "none" };
  }

  return {
    outcome: "found",
    organizationId: rowOrganizationId,
    discussionId: rowDiscussionId,
    completedAt,
    publishedVersionId,
  };
}

/**
 * Earliest fallback-marked generation for one organization and discussion.
 * `none` is a successful lookup with no matching row. `error` means the
 * read failed and must not be treated as proof that no follow-on exists.
 * A newer job without the marker does not hide the earliest marked row.
 * Other organizations and discussions are not read.
 */
export type InitialResearchFallbackGenerationLookup =
  | { outcome: "found"; job: AthenaGenerationJob }
  | { outcome: "none" }
  | { outcome: "error" };

export async function findInitialResearchFallbackGenerationJob(
  discussionId: string,
  organizationId: string,
): Promise<InitialResearchFallbackGenerationLookup> {
  const discussion = discussionId.trim();
  const organization = organizationId.trim();
  if (!discussion || !organization) return { outcome: "none" };

  const { data, error } = await supabaseAdmin
    .from("athena_generation_jobs")
    .select("*")
    .eq("organization_id", organization)
    .eq("discussion_id", discussion)
    .contains("progress", {
      [INITIAL_RESEARCH_FALLBACK_GENERATION_KEY]: true,
    })
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to load fallback generation:", {
      discussionId: discussion,
      organizationId: organization,
      error: error.message,
    });
    return { outcome: "error" };
  }

  return data
    ? { outcome: "found", job: mapGenerationJobRow(data) }
    : { outcome: "none" };
}

const HOME_JOB_STATE_COLUMNS =
  "discussion_id, status, current_stage, created_at";
const HOME_JOB_STATE_CHUNK = 100;
/** Stay under PostgREST's default 1,000-row response cap. */
export const GENERATION_JOB_STATE_PAGE_SIZE = 500;
const ACTIVE_GENERATION_JOB_STATUSES = [
  "queued",
  "processing",
  "retryable",
] as const;

export type GenerationJobDiscussionState = {
  active: Pick<AthenaGenerationJob, "status" | "current_stage"> | null;
  latest: Pick<AthenaGenerationJob, "status" | "current_stage"> | null;
};

function asJobStateRow(row: Record<string, unknown>): {
  discussionId: string;
  status: AthenaGenerationJob["status"];
  currentStage: string | null;
  createdAt: string;
} | null {
  const discussionId = String(row.discussion_id ?? "").trim();
  const status = String(row.status ?? "").trim();
  if (!discussionId || !status) return null;
  return {
    discussionId,
    status: status as AthenaGenerationJob["status"],
    currentStage:
      typeof row.current_stage === "string" ? row.current_stage : null,
    createdAt: String(row.created_at ?? ""),
  };
}

function rememberJobDiscussionState(
  byDiscussion: Map<string, GenerationJobDiscussionState>,
  row: {
    discussionId: string;
    status: AthenaGenerationJob["status"];
    currentStage: string | null;
  },
): void {
  const current = byDiscussion.get(row.discussionId) ?? {
    active: null,
    latest: null,
  };
  const slim = {
    status: row.status,
    current_stage: row.currentStage,
  };
  if (!current.latest) {
    current.latest = slim;
  }
  if (
    !current.active &&
    (ACTIVE_GENERATION_JOB_STATUSES as readonly string[]).includes(row.status)
  ) {
    current.active = slim;
  }
  byDiscussion.set(row.discussionId, current);
}

/**
 * Read-only batch job state for Home and the Prospect Library.
 * Each discussion-id chunk walks created_at history until a short page.
 * A failed page drops that chunk and leaves other chunks in place.
 * Does not create, claim, or mutate generation jobs.
 */
export async function getGenerationJobStateForDiscussions(
  organizationId: string,
  discussionIds: readonly string[],
): Promise<Map<string, GenerationJobDiscussionState>> {
  const uniqueIds = [
    ...new Set(
      discussionIds.filter((id) => typeof id === "string" && id.length > 0),
    ),
  ];
  const byDiscussion = new Map<string, GenerationJobDiscussionState>();
  if (uniqueIds.length === 0) {
    return byDiscussion;
  }

  for (let index = 0; index < uniqueIds.length; index += HOME_JOB_STATE_CHUNK) {
    const chunk = uniqueIds.slice(index, index + HOME_JOB_STATE_CHUNK);
    const chunkState = new Map<string, GenerationJobDiscussionState>();
    let offset = 0;
    let chunkFailed = false;

    while (!chunkFailed) {
      const { data, error } = await supabaseAdmin
        .from("athena_generation_jobs")
        .select(HOME_JOB_STATE_COLUMNS)
        .eq("organization_id", organizationId)
        .in("discussion_id", chunk)
        .order("created_at", { ascending: false })
        .range(offset, offset + GENERATION_JOB_STATE_PAGE_SIZE - 1);

      if (error) {
        console.error("[ATHENA_JOB] Failed to load batched job state:", {
          organizationId,
          discussionCount: chunk.length,
          error: error.message,
        });
        chunkFailed = true;
        break;
      }

      const rows = data ?? [];
      for (const raw of rows) {
        const row = asJobStateRow(raw as Record<string, unknown>);
        if (!row) continue;
        rememberJobDiscussionState(chunkState, row);
      }

      if (rows.length < GENERATION_JOB_STATE_PAGE_SIZE) {
        break;
      }
      offset += GENERATION_JOB_STATE_PAGE_SIZE;
    }

    if (chunkFailed) continue;

    for (const [discussionId, state] of chunkState) {
      byDiscussion.set(discussionId, state);
    }
  }

  return byDiscussion;
}

export async function getGenerationJobById(
  jobId: string,
  organizationId?: string,
): Promise<AthenaGenerationJob | null> {
  let query = supabaseAdmin
    .from("athena_generation_jobs")
    .select("*")
    .eq("id", jobId);

  if (organizationId) {
    query = query.eq("organization_id", organizationId);
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to load job:", {
      jobId,
      error: error.message,
    });
    return null;
  }

  return data ? mapGenerationJobRow(data) : null;
}

export async function createGenerationJob(input: {
  organizationId: string;
  discussionId: string;
  discussionUpdateId?: string | null;
  triggerType: AthenaGenerationTriggerType;
  requestedBy?: string | null;
  regenerationRunId?: string | null;
  progress?: Record<string, unknown> | null;
}): Promise<AthenaGenerationJob> {
  const now = touch();
  const { data, error } = await supabaseAdmin
    .from("athena_generation_jobs")
    .insert({
      organization_id: input.organizationId,
      discussion_id: input.discussionId,
      discussion_update_id: input.discussionUpdateId ?? null,
      trigger_type: input.triggerType,
      requested_by: input.requestedBy ?? null,
      status: "queued",
      current_stage: "queued",
      progress: input.progress ?? {},
      attempt_count: 0,
      max_attempts: getAthenaWorkerConfig().maxAttempts,
      regeneration_run_id: input.regenerationRunId ?? null,
      created_at: now,
      updated_at: now,
    })
    .select("*")
    .single();

  if (error) {
    if (error.code === "23505") {
      const existing = await getActiveGenerationJobForDiscussion(
        input.discussionId,
        input.organizationId,
      );
      if (existing) {
        throw new ActiveGenerationJobConflictError(existing);
      }
    }

    console.error("[ATHENA_JOB] Failed to create job:", {
      discussionId: input.discussionId,
      organizationId: input.organizationId,
      triggerType: input.triggerType,
      error: error.message,
    });
    throw error;
  }

  console.log("[ATHENA_JOB] queued", {
    jobId: data.id,
    organizationId: input.organizationId,
    discussionId: input.discussionId,
    triggerType: input.triggerType,
  });

  return mapGenerationJobRow(data);
}

export async function claimNextGenerationJob(input: {
  workerId: string;
  leaseSeconds?: number;
}): Promise<{ job: AthenaGenerationJob; claimToken: string } | null> {
  const claimToken = randomUUID();
  const { data, error } = await supabaseAdmin.rpc("claim_athena_generation_job", {
    p_worker_id: input.workerId,
    p_claim_token: claimToken,
    p_lease_seconds: input.leaseSeconds ?? getAthenaWorkerConfig().leaseSeconds,
  });

  if (error) {
    console.error("[ATHENA_JOB] claim_attempt_failed", {
      workerId: input.workerId,
      error: error.message,
    });
    throw error;
  }

  const normalized = normalizeClaimRpcResult(
    data,
    mapGenerationJobRow,
    claimToken,
  );

  if (normalized.kind === "empty") {
    return null;
  }

  if (normalized.kind === "invalid") {
    console.error("[ATHENA_JOB] invalid_claim_result", {
      workerId: input.workerId,
      shape: normalized.shape,
      hasId: normalized.hasId,
      reason: normalized.reason,
    });
    return null;
  }

  return { job: normalized.job, claimToken: normalized.claimToken };
}

export async function heartbeatGenerationJob(input: {
  jobId: string;
  claimToken: string;
  leaseSeconds?: number;
  stage?: string | null;
  progress?: Record<string, unknown> | null;
}): Promise<AthenaGenerationJob | null> {
  const { data, error } = await supabaseAdmin.rpc(
    "heartbeat_athena_generation_job",
    {
      p_job_id: input.jobId,
      p_claim_token: input.claimToken,
      p_lease_seconds: input.leaseSeconds ?? getAthenaWorkerConfig().leaseSeconds,
      p_stage: input.stage ?? null,
      p_progress: input.progress ?? null,
    },
  );

  if (error) {
    console.error("[ATHENA_JOB] job_heartbeat_failed", {
      jobId: input.jobId,
      error: error.message,
    });
    return null;
  }

  if (!data) {
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  return row ? mapGenerationJobRow(row as Record<string, unknown>) : null;
}

export async function completeGenerationJobWithClaim(input: {
  jobId: string;
  claimToken: string;
  analysisId?: string | null;
  opportunityId?: string | null;
  reviewId?: string | null;
  blueprintId?: string | null;
  executiveVersionId?: string | null;
  publishedVersionId?: string | null;
}): Promise<AthenaGenerationJob | null> {
  const { data, error } = await supabaseAdmin.rpc(
    "complete_athena_generation_job",
    {
      p_job_id: input.jobId,
      p_claim_token: input.claimToken,
      p_analysis_id: input.analysisId ?? null,
      p_opportunity_id: input.opportunityId ?? null,
      p_review_id: input.reviewId ?? null,
      p_blueprint_id: input.blueprintId ?? null,
      p_executive_version_id: input.executiveVersionId ?? null,
      p_published_version_id:
        input.publishedVersionId ?? input.executiveVersionId ?? null,
    },
  );

  if (error) {
    console.error("[ATHENA_JOB] Failed to complete job:", {
      jobId: input.jobId,
      error: error.message,
    });
    return null;
  }

  if (!data) {
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  return row ? mapGenerationJobRow(row as Record<string, unknown>) : null;
}

export async function failGenerationJobWithClaim(input: {
  jobId: string;
  claimToken: string;
  errorCode: string;
  errorMessage: string;
  retryable?: boolean;
  errorMetadata?: Record<string, unknown>;
  failedStage?: string | null;
  attemptCount?: number;
}): Promise<AthenaGenerationJob | null> {
  const attempt = Math.max(1, input.attemptCount ?? 1);
  const backoffMs =
    GENERATION_JOB_RETRY_BACKOFF_MS[
      Math.min(attempt - 1, GENERATION_JOB_RETRY_BACKOFF_MS.length - 1)
    ] ?? 120_000;

  const nextAttemptAt = input.retryable
    ? new Date(Date.now() + backoffMs).toISOString()
    : null;

  const { data, error } = await supabaseAdmin.rpc("fail_athena_generation_job", {
    p_job_id: input.jobId,
    p_claim_token: input.claimToken,
    p_error_code: input.errorCode,
    p_error_message: input.errorMessage,
    p_retryable: Boolean(input.retryable),
    p_next_attempt_at: nextAttemptAt,
    p_error_metadata: input.errorMetadata ?? null,
    p_failed_stage: input.failedStage ?? null,
  });

  if (error) {
    console.error("[ATHENA_JOB] Failed to record failure:", {
      jobId: input.jobId,
      error: error.message,
    });
    return null;
  }

  if (!data) {
    return null;
  }

  const row = Array.isArray(data) ? data[0] : data;
  return row ? mapGenerationJobRow(row as Record<string, unknown>) : null;
}

const PENDING_FOLLOW_UP_INTENT_KEY = "pending_generation_follow_up_intent";

export async function markDiscussionPendingGenerationFollowUp(
  discussionId: string,
  organizationId: string,
  progress?: Record<string, unknown> | null,
): Promise<void> {
  const { data: existing, error: readError } = await supabaseAdmin
    .from("discussions")
    .select("raw_json")
    .eq("id", discussionId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (readError) {
    console.error("[ATHENA_JOB] Failed to read discussion for follow-up:", {
      discussionId,
      organizationId,
      error: readError.message,
    });
    throw readError;
  }

  const rawJson = {
    ...((existing?.raw_json as Record<string, unknown> | null) ?? {}),
  };
  if (progress && Object.keys(progress).length > 0) {
    rawJson[PENDING_FOLLOW_UP_INTENT_KEY] = progress;
  } else {
    delete rawJson[PENDING_FOLLOW_UP_INTENT_KEY];
  }

  const { error } = await supabaseAdmin
    .from("discussions")
    .update({
      pending_generation_follow_up: true,
      raw_json: rawJson,
    })
    .eq("id", discussionId)
    .eq("organization_id", organizationId);

  if (error) {
    console.error("[ATHENA_JOB] Failed to set pending follow-up:", {
      discussionId,
      organizationId,
      error: error.message,
    });
    throw error;
  }
}

export async function consumeDiscussionPendingGenerationFollowUp(
  discussionId: string,
  organizationId: string,
): Promise<{ pending: boolean; progress: Record<string, unknown> | null }> {
  const { data, error } = await supabaseAdmin
    .from("discussions")
    .select("pending_generation_follow_up, raw_json")
    .eq("id", discussionId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) {
    console.error("[ATHENA_JOB] Failed to read pending follow-up:", {
      discussionId,
      error: error.message,
    });
    return { pending: false, progress: null };
  }

  if (!data?.pending_generation_follow_up) {
    return { pending: false, progress: null };
  }

  const rawJson = {
    ...((data.raw_json as Record<string, unknown> | null) ?? {}),
  };
  const intent = rawJson[PENDING_FOLLOW_UP_INTENT_KEY];
  const progress =
    intent && typeof intent === "object"
      ? (intent as Record<string, unknown>)
      : null;
  delete rawJson[PENDING_FOLLOW_UP_INTENT_KEY];

  const { error: clearError } = await supabaseAdmin
    .from("discussions")
    .update({
      pending_generation_follow_up: false,
      raw_json: rawJson,
    })
    .eq("id", discussionId)
    .eq("organization_id", organizationId)
    .eq("pending_generation_follow_up", true);

  if (clearError) {
    console.error("[ATHENA_JOB] Failed to clear pending follow-up:", {
      discussionId,
      error: clearError.message,
    });
    return { pending: false, progress: null };
  }

  return { pending: true, progress };
}

export function isActiveGenerationJobStatus(
  status: AthenaGenerationJob["status"],
): boolean {
  return (
    status === "queued" || status === "processing" || status === "retryable"
  );
}
