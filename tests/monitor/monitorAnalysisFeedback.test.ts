/**
 * GATE M11.6B customer Monitor analysis feedback.
 * Isolated authorization and persistence. No hosted writes. No migration apply.
 */

import "../organization/organizationLanguageTestEnv";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { supabaseAdmin } from "../../lib/supabaseAdmin";

import { MonitorAnalysisFeedback } from "../../components/monitor/MonitorAnalysisFeedback";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { requireMonitorOperatorContext } from "../../services/monitor/monitorAuthorization";
import {
  MONITOR_FEEDBACK_MIGRATION,
  createMemoryMonitorFeedbackPersistence,
  createSupabaseMonitorFeedbackPersistence,
  isMissingFeedbackSchemaError,
  normalizeMonitorFeedbackComment,
  parseMonitorFeedbackSubmission,
  readAuthorizedMonitorAnalysisFeedback,
  writeAuthorizedMonitorAnalysisFeedback,
} from "../../services/monitor/monitorAnalysisFeedback";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { createMonitorService } from "../../services/monitor/monitorService";
import type { MonitorJob, MonitorSourceCoverage } from "../../services/monitor/monitorTypes";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createFoundation,
  observationDraft,
  toscaneConfiguration,
} from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const ROOT = process.cwd();
const COPIES = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

function read(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

function authorize(organizationId = ORG_A, userId = USER_A, plan: "full" | "free" = "full") {
  return requireMonitorOperatorContext({
    requireOrganizationContext: async () => ({ organizationId, userId }),
    resolvePlan: async () => plan,
  });
}

async function finishJob(input: {
  service: ReturnType<typeof createFoundation>["service"];
  monitorId: string;
  drafts?: ReturnType<typeof observationDraft>[];
  status?: "completed" | "partial" | "failed";
  coverage?: (job: MonitorJob) => MonitorSourceCoverage[];
}) {
  const queued = await input.service.enqueueMonitorJob({
    organizationId: ORG_A,
    monitorId: input.monitorId,
  });
  const claimed = await input.service.claimNextMonitorJob();
  assert.equal(claimed?.job.id, queued.id);
  const drafts = input.drafts ?? [observationDraft("fam-1", 4)];
  if (drafts.length > 0) {
    await input.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: drafts,
    });
  }
  return input.service.finalizeMonitorJob({
    jobId: claimed!.job.id,
    claimToken: claimed!.job.claimToken!,
    status: input.status ?? "completed",
    sourceCoverage: (input.coverage ?? completedCoverage)(claimed!.job),
    progress: claimed!.job.progress,
  });
}

describe("GATE M11.6B customer analysis feedback", () => {
  it("requires authentication and Full Athena entitlement", async () => {
    const foundation = createFoundation();
    const persistence = createMemoryMonitorFeedbackPersistence();
    await assert.rejects(
      () =>
        readAuthorizedMonitorAnalysisFeedback({
          jobId: "11111111-1111-4111-8111-111111111111",
          authorize: async () => {
            throw Object.assign(new Error("Authentication required."), {
              name: "OrganizationAccessError",
            });
          },
          jobs: foundation.service,
          persistence,
        }),
      (error: unknown) => error instanceof Error && error.name === "OrganizationAccessError",
    );
    await assert.rejects(
      () =>
        writeAuthorizedMonitorAnalysisFeedback({
          jobId: "11111111-1111-4111-8111-111111111111",
          body: { rating: "useful" },
          authorize: () => authorize(ORG_A, USER_A, "free"),
          jobs: foundation.service,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    assert.equal(persistence.rows.length, 0);
  });

  it("accepts completed and partial analyses with persisted results and rejects empty, running, and failed analyses", async () => {
    const foundation = createFoundation();
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const completed = await finishJob({ service: foundation.service, monitorId: monitor.id });
    const persistence = createMemoryMonitorFeedbackPersistence();
    const read = await readAuthorizedMonitorAnalysisFeedback({
      jobId: completed.id,
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
    });
    assert.equal(read.feedback, null);

    const partialMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Partial Toscane" }),
    });
    const partial = await finishJob({
      service: foundation.service,
      monitorId: partialMonitor.id,
      status: "partial",
      coverage: (job) =>
        job.sourceCoverage.map((source) => ({
          ...source,
          status: "partial",
          discoveryStatus: "partial",
        })),
    });
    const written = await writeAuthorizedMonitorAnalysisFeedback({
      jobId: partial.id,
      body: { rating: "useful", comment: "Helpful\nfor buying." },
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
    });
    assert.equal(written.feedback.rating, "useful");
    assert.equal(written.feedback.comment, "Helpful\nfor buying.");

    const emptyMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Empty Toscane" }),
    });
    const empty = await finishJob({
      service: foundation.service,
      monitorId: emptyMonitor.id,
      drafts: [],
    });
    await assert.rejects(
      () =>
        writeAuthorizedMonitorAnalysisFeedback({
          jobId: empty.id,
          body: { rating: "useful" },
          authorize: () => authorize(),
          jobs: foundation.service,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );

    const failedMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Failed Toscane" }),
    });
    const failed = await finishJob({
      service: foundation.service,
      monitorId: failedMonitor.id,
      status: "failed",
    });
    await assert.rejects(
      () =>
        readAuthorizedMonitorAnalysisFeedback({
          jobId: failed.id,
          authorize: () => authorize(),
          jobs: foundation.service,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );

    const runningMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Running Toscane" }),
    });
    const queued = await foundation.service.enqueueMonitorJob({
      organizationId: ORG_A,
      monitorId: runningMonitor.id,
    });
    await assert.rejects(
      () =>
        readAuthorizedMonitorAnalysisFeedback({
          jobId: queued.id,
          authorize: () => authorize(),
          jobs: foundation.service,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
  });

  it("denies another organization and hides foreign job existence", async () => {
    const foundation = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const job = await finishJob({ service: foundation.service, monitorId: monitor.id });
    const persistence = createMemoryMonitorFeedbackPersistence();
    await writeAuthorizedMonitorAnalysisFeedback({
      jobId: job.id,
      body: { rating: "not_quite" },
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
    });
    const foreign = createMonitorService({
      store: foundation.store,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_B, userId: USER_B }),
    });
    await assert.rejects(
      () =>
        readAuthorizedMonitorAnalysisFeedback({
          jobId: job.id,
          authorize: () => authorize(ORG_B, USER_B),
          jobs: foreign,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
    await assert.rejects(
      () =>
        writeAuthorizedMonitorAnalysisFeedback({
          jobId: job.id,
          body: { rating: "useful" },
          authorize: () => authorize(ORG_B, USER_B),
          jobs: foreign,
          persistence,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
    assert.equal(persistence.rows.length, 1);
    assert.equal(persistence.rows[0]?.userId, USER_A);
  });

  it("validates ratings and comments, upserts one row per user, and preserves created_at", async () => {
    assert.equal(normalizeMonitorFeedbackComment("  "), null);
    assert.equal(normalizeMonitorFeedbackComment("Line one\nLine two"), "Line one\nLine two");
    assert.throws(() => normalizeMonitorFeedbackComment("bad\u0001comment"));
    assert.throws(() => normalizeMonitorFeedbackComment("x".repeat(2001)));
    assert.throws(() => parseMonitorFeedbackSubmission({ rating: "maybe" }));
    assert.throws(() => parseMonitorFeedbackSubmission({ rating: "useful", organizationId: ORG_B }));

    const foundation = createFoundation();
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const job = await finishJob({ service: foundation.service, monitorId: monitor.id });
    const persistence = createMemoryMonitorFeedbackPersistence();
    const first = await writeAuthorizedMonitorAnalysisFeedback({
      jobId: job.id,
      body: { rating: "useful", comment: " First pass " },
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
      now: () => "2026-12-30T10:00:00.000Z",
    });
    const updated = await writeAuthorizedMonitorAnalysisFeedback({
      jobId: job.id,
      body: { rating: "not_quite", comment: "" },
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
      now: () => "2026-12-30T11:00:00.000Z",
    });
    assert.equal(persistence.rows.length, 1);
    assert.equal(updated.feedback.rating, "not_quite");
    assert.equal(updated.feedback.comment, null);
    assert.equal(updated.feedback.createdAt, first.feedback.createdAt);
    assert.equal(updated.feedback.updatedAt, "2026-12-30T11:00:00.000Z");

    const otherUser = await writeAuthorizedMonitorAnalysisFeedback({
      jobId: job.id,
      body: { rating: "useful" },
      authorize: () => authorize(ORG_A, USER_B),
      jobs: foundation.service,
      persistence,
      now: () => "2026-12-30T12:00:00.000Z",
    });
    assert.equal(otherUser.feedback.rating, "useful");
    assert.equal(persistence.rows.length, 2);

    const own = await readAuthorizedMonitorAnalysisFeedback({
      jobId: job.id,
      authorize: () => authorize(),
      jobs: foundation.service,
      persistence,
    });
    assert.equal(own.feedback?.rating, "not_quite");
  });

  it("does not treat a failed persistence write as success", async () => {
    const foundation = createFoundation();
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const job = await finishJob({ service: foundation.service, monitorId: monitor.id });
    await assert.rejects(
      () =>
        writeAuthorizedMonitorAnalysisFeedback({
          jobId: job.id,
          body: { rating: "useful" },
          authorize: () => authorize(),
          jobs: foundation.service,
          persistence: {
            async getOwn() {
              return null;
            },
            async upsertOwn() {
              throw new MonitorOperationError("PERSISTENCE_FAILED");
            },
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );
  });

  it("keeps the customer control collapsed, QA-suppressed, localized, and free of fixture persistence", () => {
    const markup = renderToStaticMarkup(
      createElement(MonitorAnalysisFeedback, {
        jobId: "11111111-1111-4111-8111-111111111111",
        copy: monitorCopyEn,
      }),
    );
    assert.equal(markup, "");
    const workspace = read("components/monitor/MonitorWorkspace.tsx");
    const component = read("components/monitor/MonitorAnalysisFeedback.tsx");
    const route = read("app/api/monitor/jobs/[jobId]/feedback/route.ts");
    assert.match(workspace, /MonitorAnalysisFeedback/);
    assert.match(workspace, /!developmentCommercialQa\(\)/);
    assert.match(workspace, /selectedJob.status === "completed" \|\| selectedJob.status === "partial"/);
    assert.match(workspace, /key=\{selectedJob.id\}/);
    assert.doesNotMatch(workspace, /location.section === "history"[\s\S]{0,200}MonitorAnalysisFeedback/);
    assert.match(component, /aria-expanded=\{open\}/);
    assert.match(component, /event.key === "Escape"/);
    assert.match(component, /Thank you for your feedback.|labels.confirmation/);
    assert.match(component, /setConfirmed\(true\)/);
    assert.match(component, /if \(!response.ok \|\| payload.ok === false/);
    assert.doesNotMatch(component, /commercialQa|fixtures/);
    assert.match(route, /export async function GET/);
    assert.match(route, /export async function PUT/);
    assert.doesNotMatch(route, /export async function DELETE/);
    assert.match(read("services/monitor/monitorAnalysisFeedback.ts"), /requireMonitorOperatorContext|authorizeOperator/);
    assert.match(read("services/monitor/monitorCustomerApi.ts"), /FEEDBACK_SCHEMA_UNAVAILABLE/);
    assert.equal(MONITOR_FEEDBACK_MIGRATION.includes("20261230220000"), true);
    assert.equal(
      isMissingFeedbackSchemaError({
        code: "PGRST205",
        message: "Could not find the table 'public.athena_monitor_analysis_feedback' in the schema cache",
      }),
      true,
    );
    assert.equal(
      isMissingFeedbackSchemaError({
        code: "23514",
        message: 'new row for relation "athena_monitor_analysis_feedback" violates check constraint',
      }),
      false,
    );
    for (const copy of COPIES) {
      assert.equal(copy.feedback.control.trim().length > 0, true);
      assert.equal(copy.feedback.heading.trim().length > 0, true);
      assert.equal(copy.feedback.useful.trim().length > 0, true);
      assert.equal(copy.feedback.notQuite.trim().length > 0, true);
      assert.equal(copy.feedback.commentPlaceholder.includes("Optional") || copy.feedback.commentPlaceholder.length > 0, true);
      assert.equal(copy.feedback.privacy.trim().length > 0, true);
    }
    assert.equal(monitorCopyEn.feedback.control, "Feedback");
    assert.equal(monitorCopyEn.feedback.heading, "Was this intelligence useful?");
    assert.equal(monitorCopyEn.feedback.useful, "Useful");
    assert.equal(monitorCopyEn.feedback.notQuite, "Not quite");
    assert.equal(monitorCopyEn.feedback.send, "Send feedback");
    assert.equal(monitorCopyEn.feedback.confirmation, "Thank you for your feedback.");
  });

  it("upserts through the unique user/job constraint and keeps initial timestamps consistent", async () => {
    const source = read("services/monitor/monitorAnalysisFeedback.ts");
    assert.match(source, /created_at: input\.now/);
    assert.match(source, /updated_at: input\.now/);
    assert.match(source, /\.eq\("user_id", input\.userId\)/);
    assert.match(source, /\.eq\("job_id", input\.jobId\)/);
    assert.match(source, /inserted\.error\.code === "23505"/);
    assert.match(
      source,
      /\.update\(\{\s*rating: input\.rating,\s*comment: input\.comment,\s*updated_at: input\.now,\s*\}\)/,
    );

    const writes: Array<Record<string, unknown>> = [];
    let stored: Record<string, unknown> | null = null;
    const restore = mockFeedbackTable({
      getStored: () => stored,
      setStored: (row) => {
        stored = row;
      },
      writes,
    });
    try {
      const persistence = await createSupabaseMonitorFeedbackPersistence();
      const first = await persistence.upsertOwn({
        organizationId: ORG_A,
        userId: USER_A,
        monitorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        jobId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        rating: "useful",
        comment: "Line one\nLine two",
        now: "2026-12-30T10:00:00.000Z",
      });
      assert.equal(first.createdAt, "2026-12-30T10:00:00.000Z");
      assert.equal(first.updatedAt, first.createdAt);
      assert.equal(first.comment, "Line one\nLine two");
      assert.equal(writes[0]?.kind, "update");
      assert.equal(writes[1]?.kind, "insert");
      assert.equal(writes[1]?.created_at, writes[1]?.updated_at);

      const second = await persistence.upsertOwn({
        organizationId: ORG_A,
        userId: USER_A,
        monitorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        jobId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        rating: "not_quite",
        comment: null,
        now: "2026-12-30T11:00:00.000Z",
      });
      assert.equal(second.createdAt, first.createdAt);
      assert.equal(second.updatedAt, "2026-12-30T11:00:00.000Z");
      assert.equal(second.rating, "not_quite");
      assert.equal(second.comment, null);
      assert.equal(
        writes.some((write) => write.kind === "update" && "created_at" in write),
        false,
      );
    } finally {
      restore();
    }
  });
});

function mockFeedbackTable(input: {
  getStored: () => Record<string, unknown> | null;
  setStored: (row: Record<string, unknown> | null) => void;
  writes: Array<Record<string, unknown>>;
}) {
  const original = supabaseAdmin.from.bind(supabaseAdmin);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabaseAdmin as any).from = (table: string) => {
    if (table !== "athena_monitor_analysis_feedback") return original(table);
    const filters: Record<string, string> = {};
    let pendingUpdate: Record<string, unknown> | null = null;
    let pendingInsert: Record<string, unknown> | null = null;
    const builder = {
      select: () => builder,
      update: (values: Record<string, unknown>) => {
        pendingUpdate = values;
        input.writes.push({ kind: "update", ...values });
        return builder;
      },
      insert: (values: Record<string, unknown>) => {
        pendingInsert = values;
        input.writes.push({ kind: "insert", ...values });
        return builder;
      },
      eq: (column: string, value: string) => {
        filters[column] = value;
        return builder;
      },
      maybeSingle: async () => {
        const stored = input.getStored();
        if (pendingInsert) {
          if (stored) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          const row = {
            id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
            ...pendingInsert,
          };
          input.setStored(row);
          return { data: row, error: null };
        }
        if (pendingUpdate) {
          if (
            !stored ||
            (filters.user_id && stored.user_id !== filters.user_id) ||
            (filters.job_id && stored.job_id !== filters.job_id) ||
            (filters.organization_id && stored.organization_id !== filters.organization_id)
          ) {
            return { data: null, error: null };
          }
          const row = { ...stored, ...pendingUpdate };
          input.setStored(row);
          return { data: row, error: null };
        }
        if (
          stored &&
          stored.user_id === filters.user_id &&
          stored.job_id === filters.job_id
        ) {
          return { data: stored, error: null };
        }
        return { data: null, error: null };
      },
    };
    return builder;
  };
  return () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabaseAdmin as any).from = original;
  };
}
