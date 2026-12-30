/**
 * Customer feedback for one Monitor analysis.
 * Organization and user identity come from requireMonitorOperatorContext.
 * Eligibility uses persisted observation facts, not client counts or synthetic readings.
 * The feedback table is additive. An absent table is migration-pending, not zero feedback.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorJob, MonitorOrganizationContext } from "@/services/monitor/monitorTypes";

export const MONITOR_FEEDBACK_MIGRATION =
  "supabase/migrations/20261230220000_create_athena_monitor_analysis_feedback.sql";

export const MONITOR_FEEDBACK_RATINGS = ["useful", "not_quite"] as const;
export type MonitorFeedbackRating = (typeof MONITOR_FEEDBACK_RATINGS)[number];

export const MONITOR_FEEDBACK_COMMENT_MAX = 2000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const UNTRUSTED_IDENTITY_KEYS = [
  "organizationId",
  "organization_id",
  "userId",
  "user_id",
  "monitorId",
  "monitor_id",
  "jobId",
  "job_id",
] as const;

export type MonitorAnalysisFeedbackRecord = {
  id: string;
  organizationId: string;
  userId: string;
  monitorId: string;
  jobId: string;
  rating: MonitorFeedbackRating;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MonitorAnalysisFeedbackView = {
  rating: MonitorFeedbackRating;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MonitorFeedbackPersistence = {
  getOwn(input: {
    userId: string;
    jobId: string;
  }): Promise<MonitorAnalysisFeedbackRecord | null>;
  upsertOwn(input: {
    organizationId: string;
    userId: string;
    monitorId: string;
    jobId: string;
    rating: MonitorFeedbackRating;
    comment: string | null;
    now: string;
  }): Promise<MonitorAnalysisFeedbackRecord>;
};

export type MonitorFeedbackJobReader = {
  getMonitorJob(organizationId: string, jobId: string): Promise<MonitorJob>;
  listMonitorObservationFacts(
    organizationId: string,
    jobId: string,
  ): Promise<readonly unknown[]>;
};

export class MonitorFeedbackSchemaUnavailableError extends MonitorOperationError {
  constructor() {
    super(
      "FEEDBACK_SCHEMA_UNAVAILABLE",
      `Monitor feedback persistence requires ${MONITOR_FEEDBACK_MIGRATION}.`,
    );
    this.name = "MonitorFeedbackSchemaUnavailableError";
  }
}

export function isMonitorFeedbackRating(value: unknown): value is MonitorFeedbackRating {
  return value === "useful" || value === "not_quite";
}

export function isMissingFeedbackSchemaError(error: {
  code?: string;
  message?: string;
} | null): boolean {
  if (!error) return false;
  const message = error.message?.toLowerCase() || "";
  const mentionsTable = message.includes("athena_monitor_analysis_feedback");
  if (error.code === "PGRST205" || error.code === "42P01") {
    return mentionsTable || message.length === 0;
  }
  return (
    mentionsTable &&
    (message.includes("could not find the table") ||
      message.includes("does not exist") ||
      message.includes("schema cache"))
  );
}

function assertUuid(value: string): string {
  const id = value.trim();
  if (!UUID_RE.test(id)) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  return id;
}

function hasInappropriateControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code === 0x0a || code === 0x0d) continue;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function normalizeMonitorFeedbackComment(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string") {
    throw new MonitorOperationError("INVALID_REQUEST", "The comment could not be accepted.");
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MONITOR_FEEDBACK_COMMENT_MAX) {
    throw new MonitorOperationError("INVALID_REQUEST", "The comment could not be accepted.");
  }
  if (hasInappropriateControlCharacter(trimmed)) {
    throw new MonitorOperationError("INVALID_REQUEST", "The comment could not be accepted.");
  }
  return trimmed;
}

export function parseMonitorFeedbackSubmission(body: Record<string, unknown>): {
  rating: MonitorFeedbackRating;
  comment: string | null;
} {
  for (const key of UNTRUSTED_IDENTITY_KEYS) {
    if (key in body) {
      throw new MonitorOperationError("INVALID_REQUEST");
    }
  }
  if (!isMonitorFeedbackRating(body.rating)) {
    throw new MonitorOperationError("INVALID_REQUEST", "A rating is required.");
  }
  return {
    rating: body.rating,
    comment: normalizeMonitorFeedbackComment(body.comment),
  };
}

export function presentMonitorAnalysisFeedback(
  record: MonitorAnalysisFeedbackRecord,
): MonitorAnalysisFeedbackView {
  return {
    rating: record.rating,
    comment: record.comment,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function jobEligibleForMonitorFeedback(job: { status: string }): boolean {
  return job.status === "completed" || job.status === "partial";
}

async function requireEligibleOwnedJob(input: {
  context: MonitorOrganizationContext;
  jobId: string;
  jobs: MonitorFeedbackJobReader;
}): Promise<MonitorJob> {
  const jobId = assertUuid(input.jobId);
  const job = await input.jobs.getMonitorJob(input.context.organizationId, jobId);
  if (job.organizationId !== input.context.organizationId) {
    throw new MonitorOperationError("NOT_FOUND");
  }
  if (!job.monitorId) {
    throw new MonitorOperationError("NOT_FOUND");
  }
  if (!jobEligibleForMonitorFeedback(job)) {
    throw new MonitorOperationError("INVALID_REQUEST", "This analysis cannot receive feedback.");
  }
  const facts = await input.jobs.listMonitorObservationFacts(
    input.context.organizationId,
    job.id,
  );
  if (facts.length === 0) {
    throw new MonitorOperationError("INVALID_REQUEST", "This analysis cannot receive feedback.");
  }
  return job;
}

export async function readAuthorizedMonitorAnalysisFeedback(input: {
  jobId: string;
  authorize: () => Promise<MonitorOrganizationContext>;
  jobs: MonitorFeedbackJobReader;
  persistence: MonitorFeedbackPersistence;
}): Promise<{ feedback: MonitorAnalysisFeedbackView | null }> {
  const context = await input.authorize();
  const job = await requireEligibleOwnedJob({
    context,
    jobId: input.jobId,
    jobs: input.jobs,
  });
  const record = await input.persistence.getOwn({
    userId: context.userId,
    jobId: job.id,
  });
  if (record && record.organizationId !== context.organizationId) {
    throw new MonitorOperationError("NOT_FOUND");
  }
  return { feedback: record ? presentMonitorAnalysisFeedback(record) : null };
}

export async function writeAuthorizedMonitorAnalysisFeedback(input: {
  jobId: string;
  body: Record<string, unknown>;
  authorize: () => Promise<MonitorOrganizationContext>;
  jobs: MonitorFeedbackJobReader;
  persistence: MonitorFeedbackPersistence;
  now?: () => string;
}): Promise<{ feedback: MonitorAnalysisFeedbackView }> {
  const context = await input.authorize();
  const submission = parseMonitorFeedbackSubmission(input.body);
  const job = await requireEligibleOwnedJob({
    context,
    jobId: input.jobId,
    jobs: input.jobs,
  });
  const record = await input.persistence.upsertOwn({
    organizationId: context.organizationId,
    userId: context.userId,
    monitorId: job.monitorId,
    jobId: job.id,
    rating: submission.rating,
    comment: submission.comment,
    now: (input.now ?? (() => new Date().toISOString()))(),
  });
  return { feedback: presentMonitorAnalysisFeedback(record) };
}

type FeedbackRow = {
  id: string;
  organization_id: string;
  user_id: string;
  monitor_id: string;
  job_id: string;
  rating: string;
  comment: string | null;
  created_at: string;
  updated_at: string;
};

function mapFeedbackRow(row: FeedbackRow): MonitorAnalysisFeedbackRecord {
  if (!isMonitorFeedbackRating(row.rating)) {
    throw new MonitorOperationError("PERSISTENCE_FAILED");
  }
  return {
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    monitorId: row.monitor_id,
    jobId: row.job_id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function raiseFeedbackPersistenceError(error: { code?: string; message?: string }): never {
  if (isMissingFeedbackSchemaError(error)) {
    throw new MonitorFeedbackSchemaUnavailableError();
  }
  throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
}

export async function createSupabaseMonitorFeedbackPersistence(): Promise<MonitorFeedbackPersistence> {
  const { supabaseAdmin } = await import("@/lib/supabaseAdmin");

  const persistence: MonitorFeedbackPersistence = {
    async getOwn(input) {
      const result = await supabaseAdmin
        .from("athena_monitor_analysis_feedback")
        .select(
          "id, organization_id, user_id, monitor_id, job_id, rating, comment, created_at, updated_at",
        )
        .eq("user_id", input.userId)
        .eq("job_id", input.jobId)
        .maybeSingle();
      if (result.error) raiseFeedbackPersistenceError(result.error);
      return result.data ? mapFeedbackRow(result.data as FeedbackRow) : null;
    },

    async upsertOwn(input) {
      const updateExisting = async () => {
        const updated = await supabaseAdmin
          .from("athena_monitor_analysis_feedback")
          .update({
            rating: input.rating,
            comment: input.comment,
            updated_at: input.now,
          })
          .eq("user_id", input.userId)
          .eq("job_id", input.jobId)
          .eq("organization_id", input.organizationId)
          .select(
            "id, organization_id, user_id, monitor_id, job_id, rating, comment, created_at, updated_at",
          )
          .maybeSingle();
        if (updated.error) raiseFeedbackPersistenceError(updated.error);
        return updated.data ? mapFeedbackRow(updated.data as FeedbackRow) : null;
      };

      const existing = await updateExisting();
      if (existing) {
        if (existing.updatedAt < existing.createdAt) {
          throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
        }
        return existing;
      }

      const inserted = await supabaseAdmin
        .from("athena_monitor_analysis_feedback")
        .insert({
          organization_id: input.organizationId,
          user_id: input.userId,
          monitor_id: input.monitorId,
          job_id: input.jobId,
          rating: input.rating,
          comment: input.comment,
          created_at: input.now,
          updated_at: input.now,
        })
        .select(
          "id, organization_id, user_id, monitor_id, job_id, rating, comment, created_at, updated_at",
        )
        .maybeSingle();

      if (inserted.error) {
        if (inserted.error.code === "23505") {
          const raced = await updateExisting();
          if (!raced) raiseFeedbackPersistenceError(inserted.error);
          return raced;
        }
        raiseFeedbackPersistenceError(inserted.error);
      }
      if (!inserted.data) {
        throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
      }
      const created = mapFeedbackRow(inserted.data as FeedbackRow);
      if (created.updatedAt < created.createdAt) {
        throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
      }
      return created;
    },
  };

  return persistence;
}

export function createMemoryMonitorFeedbackPersistence(
  seed: MonitorAnalysisFeedbackRecord[] = [],
): MonitorFeedbackPersistence & { rows: MonitorAnalysisFeedbackRecord[] } {
  const rows = seed.map((row) => ({ ...row }));
  return {
    rows,
    async getOwn(input) {
      return rows.find((row) => row.userId === input.userId && row.jobId === input.jobId) ?? null;
    },
    async upsertOwn(input) {
      const existing = rows.find(
        (row) => row.userId === input.userId && row.jobId === input.jobId,
      );
      if (existing) {
        existing.rating = input.rating;
        existing.comment = input.comment;
        existing.updatedAt = input.now < existing.createdAt ? existing.createdAt : input.now;
        return { ...existing };
      }
      const created: MonitorAnalysisFeedbackRecord = {
        id: `feedback-${rows.length + 1}`,
        organizationId: input.organizationId,
        userId: input.userId,
        monitorId: input.monitorId,
        jobId: input.jobId,
        rating: input.rating,
        comment: input.comment,
        createdAt: input.now,
        updatedAt: input.now,
      };
      rows.push(created);
      return { ...created };
    },
  };
}
