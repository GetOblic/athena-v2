/**
 * GATE M11.6B Super Admin Monitor Intelligence.
 * Isolated authorization, pagination, metrics, and read-only investigation.
 */

import "../organization/organizationLanguageTestEnv";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { supabaseAdmin } from "../../lib/supabaseAdmin";
import { toscaneConfiguration } from "../monitor/helpers";
import {
  SUPER_ADMIN_MONITOR_DB_ORDER,
  SUPER_ADMIN_MONITOR_DB_PAGE_SIZE,
  SuperAdminAccessError,
  createMemorySuperAdminMonitorStore,
  createSupabaseSuperAdminMonitorStore,
  parseSuperAdminMonitorPage,
  readSuperAdminMonitorAccounts,
  readSuperAdminMonitorAnalysis,
  readSuperAdminMonitorFeedbackInbox,
  readSuperAdminMonitorInventory,
  readSuperAdminMonitorOverview,
} from "../../services/superAdmin/superAdminMonitorIntelligence";

const ROOT = process.cwd();
const SUPER_A = "55555555-5555-4555-8555-555555555555";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_B = "44444444-4444-4444-8444-444444444444";
const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";
const MONITOR_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MONITOR_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const JOB_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const JOB_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const JOB_C = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function read(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

function mockSuperAdmins(ids: string[]) {
  const original = supabaseAdmin.from.bind(supabaseAdmin);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabaseAdmin as any).from = (table: string) => {
    if (table !== "getoblic_super_admins") {
      return original(table);
    }
    const filters: Record<string, string> = {};
    const builder = {
      select: () => builder,
      eq: (column: string, value: string) => {
        filters[column] = value;
        return builder;
      },
      maybeSingle: async () => ({
        data: ids.includes(filters.user_id)
          ? { id: "sa-1", user_id: filters.user_id, email: "super@getoblic.test" }
          : null,
        error: null,
      }),
    };
    return builder;
  };
  return () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabaseAdmin as any).from = original;
  };
}

function seedStore(feedback: "present" | "missing" | "empty" = "present") {
  const configuration = toscaneConfiguration();
  return createMemorySuperAdminMonitorStore({
    organizations: [
      { id: ORG_A, name: "Northwind", createdAt: "2026-01-01T00:00:00.000Z", athenaPlan: "full" },
      { id: ORG_B, name: "Contoso", createdAt: "2026-02-01T00:00:00.000Z", athenaPlan: "full" },
    ],
    members: [
      { userId: USER_A, organizationId: ORG_A, role: "owner" },
      { userId: USER_B, organizationId: ORG_B, role: "owner" },
    ],
    emails: {
      [USER_A]: "owner-a@northwind.test",
      [USER_B]: "owner-b@contoso.test",
    },
    access: { [USER_A]: "active", [USER_B]: "deactivated" },
    monitors: [
      {
        id: MONITOR_A,
        organizationId: ORG_A,
        name: "Toscane colors",
        configuration,
        createdBy: USER_A,
        createdAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: MONITOR_B,
        organizationId: ORG_B,
        name: "Contoso watch",
        configuration: toscaneConfiguration({ name: "Contoso watch" }),
        createdBy: null,
        createdAt: "2026-11-02T00:00:00.000Z",
      },
    ],
    jobs: [
      {
        id: JOB_A,
        organizationId: ORG_A,
        monitorId: MONITOR_A,
        status: "completed",
        configurationSnapshot: configuration,
        sourceCoverage: [{ sourceId: "toscane", status: "completed", familiesAnalyzed: 2 }],
        progress: { familiesDiscovered: 2, familiesAnalyzed: 2, familiesPersisted: 2 },
        completedAt: "2026-12-20T12:00:00.000Z",
        createdAt: "2026-12-20T11:00:00.000Z",
      },
      {
        id: JOB_B,
        organizationId: ORG_A,
        monitorId: MONITOR_A,
        status: "partial",
        configurationSnapshot: {
          ...configuration,
          sources: [
            {
              sourceId: "breal",
              websiteUrl: "https://www.breal.net/",
              selection: { mode: "whole_catalog" },
            },
          ],
        },
        sourceCoverage: [{ sourceId: "breal", status: "partial", familiesAnalyzed: 1 }],
        progress: { familiesDiscovered: 2, familiesAnalyzed: 1, familiesPersisted: 1 },
        completedAt: "2026-12-21T12:00:00.000Z",
        createdAt: "2026-12-21T11:00:00.000Z",
      },
      {
        id: JOB_C,
        organizationId: ORG_A,
        monitorId: MONITOR_A,
        status: "failed",
        configurationSnapshot: configuration,
        sourceCoverage: [{ sourceId: "toscane", status: "failed", familiesAnalyzed: 0 }],
        progress: { familiesDiscovered: 0, familiesAnalyzed: 0, familiesPersisted: 0 },
        completedAt: "2026-12-22T12:00:00.000Z",
        createdAt: "2026-12-22T11:00:00.000Z",
      },
    ],
    jobsWithResults: [JOB_A, JOB_B],
    resultCounts: { [JOB_A]: 2, [JOB_B]: 1 },
    feedback:
      feedback === "missing"
        ? "missing"
        : feedback === "empty"
          ? []
          : [
              {
                id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
                organizationId: ORG_A,
                userId: USER_A,
                monitorId: MONITOR_A,
                jobId: JOB_A,
                rating: "useful",
                comment: "Clear assortment view.\nKeep going.",
                createdAt: "2026-12-22T15:00:00.000Z",
                updatedAt: "2026-12-23T15:00:00.000Z",
              },
            ],
    previews: {
      [JOB_A]: [
        {
          id: "obs-1",
          sourceId: "toscane",
          productName: "Family fam-1",
          category: "Pantalons",
          priceAmount: "49.00",
          currency: "EUR",
          observedAt: "2026-12-20T12:00:00.000Z",
        },
      ],
    },
  });
}

describe("GATE M11.6B Super Admin Monitor Intelligence", () => {
  it("denies non-Super-Admin actors and keeps marker cookies out of authorization", async () => {
    const restore = mockSuperAdmins([]);
    try {
      await assert.rejects(
        () =>
          readSuperAdminMonitorOverview({
            actorUserId: USER_A,
            params: new URLSearchParams(),
            store: seedStore(),
            now: new Date("2026-12-30T12:00:00.000Z"),
          }),
        (error: unknown) => error instanceof SuperAdminAccessError,
      );
    } finally {
      restore();
    }
    const api = read("services/superAdmin/superAdminMonitorApi.ts");
    const overview = read("app/api/super/monitor/overview/route.ts");
    const accounts = read("app/api/super/monitor/accounts/route.ts");
    const monitors = read("app/api/super/monitor/monitors/route.ts");
    const feedback = read("app/api/super/monitor/feedback/route.ts");
    const analysis = read("app/api/super/monitor/analyses/[jobId]/route.ts");
    for (const source of [overview, accounts, monitors, feedback, analysis]) {
      assert.match(source, /superAdminMonitorResponse/);
      assert.doesNotMatch(source, /SUPER_ADMIN_MARKER_COOKIE|marker cookie/i);
      assert.doesNotMatch(source, /export async function (POST|PUT|PATCH|DELETE)/);
    }
    assert.match(api, /auth.getUser/);
    assert.match(api, /requireGetOblicSuperAdmin/);
    assert.match(read("services/superAdmin/superAdminMonitorIntelligence.ts"), /requireGetOblicSuperAdmin/);
    assert.doesNotMatch(read("services/superAdmin/superAdminMonitorIntelligence.ts"), /impersonat|loginAs/i);
    assert.doesNotMatch(
      read("components/superAdmin/SuperAdminMonitorIntelligenceSection.tsx"),
      /loginAs|login-as|\/monitor\?/,
    );
    assert.match(
      read("components/superAdmin/SuperAdminMonitorIntelligenceSection.tsx"),
      /does not impersonate the customer/,
    );
    assert.match(read("app/super/page.tsx"), /listManageableAccountsForSuperAdmin/);
    assert.doesNotMatch(read("app/super/page.tsx"), /readSuperAdminMonitorOverview|athena_monitor/);
  });

  it("computes adoption, period activity, zero-feedback, and participation from eligible analyses", async () => {
    const restore = mockSuperAdmins([SUPER_A]);
    try {
      const overview = await readSuperAdminMonitorOverview({
        actorUserId: SUPER_A,
        params: new URLSearchParams("start=2026-12-01&end=2026-12-31"),
        store: seedStore("empty"),
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      assert.equal(overview.adoption.organizationsWithMonitors, 2);
      assert.equal(overview.adoption.configuredMonitors, 2);
      assert.equal(overview.adoption.organizationsWithMonitorsButNoCompletedAnalysis, 1);
      assert.equal(overview.adoption.organizationsWithAnalysisActivity, 1);
      assert.equal(overview.analysis.completed, 1);
      assert.equal(overview.analysis.partial, 1);
      assert.equal(overview.analysis.failed, 1);
      assert.equal(overview.feedback.available, true);
      if (overview.feedback.available) {
        assert.equal(overview.feedback.feedbackCount, 0);
        assert.equal(overview.feedback.emptyLabel, "No feedback");
        assert.equal(overview.feedback.positivePercentage, null);
        assert.equal(overview.feedback.participation.denominator, 2);
        assert.equal(overview.feedback.participation.numerator, 0);
      }

      const rated = await readSuperAdminMonitorOverview({
        actorUserId: SUPER_A,
        params: new URLSearchParams("start=2026-12-01&end=2026-12-31"),
        store: seedStore("present"),
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      assert.equal(rated.feedback.available, true);
      if (rated.feedback.available) {
        assert.equal(rated.feedback.usefulCount, 1);
        assert.equal(rated.feedback.positivePercentage, 1);
        assert.equal(rated.feedback.participation.numerator, 1);
        assert.equal(rated.feedback.participation.denominator, 2);
        assert.match(rated.feedback.semantics, /originally submitted/);
      }

      const pending = await readSuperAdminMonitorOverview({
        actorUserId: SUPER_A,
        params: new URLSearchParams(),
        store: seedStore("missing"),
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      assert.equal(pending.feedback.available, false);
      if (!pending.feedback.available) {
        assert.match(pending.feedback.message, /not zero feedback/);
      }
    } finally {
      restore();
    }
  });

  it("lists accounts without completed analyses, unknown creators, and paginates stably", async () => {
    const restore = mockSuperAdmins([SUPER_A]);
    try {
      const accounts = await readSuperAdminMonitorAccounts({
        actorUserId: SUPER_A,
        params: new URLSearchParams("page=1&pageSize=25"),
        store: seedStore(),
      });
      assert.equal(accounts.total, 2);
      const contoso = accounts.rows.find((row) => row.organizationId === ORG_B);
      assert.ok(contoso);
      assert.equal(contoso?.completedAnalysisCount, 0);
      assert.equal(contoso?.ownerAccessStatus, "deactivated");
      assert.equal(contoso?.monitors[0]?.creatorLabel, "Creator unavailable");
      const northwind = accounts.rows.find((row) => row.organizationId === ORG_A);
      assert.equal(northwind?.monitors[0]?.creatorLabel, "owner-a@northwind.test");
      assert.notEqual(northwind?.ownerEmail, null);

      const monitors = await readSuperAdminMonitorInventory({
        actorUserId: SUPER_A,
        params: new URLSearchParams("page=1&pageSize=1"),
        store: seedStore(),
      });
      assert.equal(monitors.total, 2);
      assert.equal(monitors.rows.length, 1);
      assert.equal(monitors.pageSize, 1);
      const never = (
        await readSuperAdminMonitorInventory({
          actorUserId: SUPER_A,
          params: new URLSearchParams("q=Contoso"),
          store: seedStore(),
        })
      ).rows[0];
      assert.equal(never?.neverAnalyzed, true);
      const failedLatest = (
        await readSuperAdminMonitorInventory({
          actorUserId: SUPER_A,
          params: new URLSearchParams("q=Toscane"),
          store: seedStore(),
        })
      ).rows[0];
      assert.equal(failedLatest?.neverAnalyzed, false);
      assert.equal(failedLatest?.latestAnalysisStatus, "failed");

      assert.throws(() => parseSuperAdminMonitorPage(new URLSearchParams("pageSize=101")));
    } finally {
      restore();
    }
  });

  it("filters the feedback inbox, preserves historical snapshots, and inspects analyses read-only", async () => {
    const restore = mockSuperAdmins([SUPER_A]);
    try {
      const inbox = await readSuperAdminMonitorFeedbackInbox({
        actorUserId: SUPER_A,
        params: new URLSearchParams("start=2026-12-01&end=2026-12-31&rating=useful"),
        store: seedStore(),
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      assert.equal(inbox.feedbackAvailable, true);
      assert.equal(inbox.total, 1);
      assert.equal(inbox.rows[0]?.retailers.includes("Toscane"), true);
      assert.equal(inbox.rows[0]?.comment, "Clear assortment view.\nKeep going.");

      const historical = await readSuperAdminMonitorFeedbackInbox({
        actorUserId: SUPER_A,
        params: new URLSearchParams("start=2026-12-01&end=2026-12-31&retailer=Bréal"),
        store: seedStore(),
        now: new Date("2026-12-30T12:00:00.000Z"),
      });
      assert.equal(historical.total, 0);

      const analysis = await readSuperAdminMonitorAnalysis({
        actorUserId: SUPER_A,
        jobId: JOB_A,
        store: seedStore(),
      });
      assert.equal(analysis.analysisId, JOB_A);
      assert.equal(analysis.resultCounts.persistedObservations, 2);
      assert.equal(analysis.preview.length, 1);
      assert.equal(analysis.analysisInitiator, "Analysis initiator unavailable");
      assert.equal(analysis.retailers.includes("Toscane"), true);

      const missing = await readSuperAdminMonitorFeedbackInbox({
        actorUserId: SUPER_A,
        params: new URLSearchParams(),
        store: seedStore("missing"),
      });
      assert.equal(missing.feedbackAvailable, false);
      assert.equal(missing.total, null);
    } finally {
      restore();
    }
  });

  it("renders comments as plain text and keeps Super Admin Monitor APIs read-only", () => {
    const section = read("components/superAdmin/SuperAdminMonitorIntelligenceSection.tsx");
    assert.match(section, /whitespace-pre-wrap/);
    assert.match(section, /data-feedback-comment/);
    assert.doesNotMatch(section, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(section, /Execute analysis|Delete feedback|Save configuration/);
    assert.match(section, /does not impersonate the customer/);
    assert.match(read("lib/tenantI18n/monitorCopy.ts"), /feedback: \{/);
  });

  it("orders every Super Admin inventory page by the table's unique schema key", () => {
    const source = read("services/superAdmin/superAdminMonitorIntelligence.ts");
    assert.equal(SUPER_ADMIN_MONITOR_DB_PAGE_SIZE, 1000);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitors, ["id"]);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitor_jobs, ["id"]);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitor_analysis_feedback, ["id"]);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.organizations, ["id"]);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.organization_members, ["id"]);
    assert.deepEqual(SUPER_ADMIN_MONITOR_DB_ORDER.account_access_status, ["user_id"]);
    assert.match(source, /query = query\.order\(column, \{ ascending: true \}\)/);
    assert.match(source, /query\.range\(from, from \+ SUPER_ADMIN_MONITOR_DB_PAGE_SIZE - 1\)/);
    assert.match(source, /select\("id", \{ count: "exact", head: true \}\)/);
    assert.doesNotMatch(source, /from\("athena_monitor_observations"\)[\s\S]{0,180}select\("job_id"\)/);
    assert.doesNotMatch(source, /\.range\(from, from \+ pageSize - 1\)/);
    assert.match(read("supabase/migrations/20260808000001_create_getoblic_super_admin.sql"), /user_id uuid primary key/);
    assert.match(read("supabase/migrations/20261124000001_create_athena_monitors.sql"), /id uuid primary key default gen_random_uuid\(\)/);
  });

  it("reads more than 1,000 database rows without duplicating or omitting inventory totals", async () => {
    const restore = mockPagedMonitorDatabase(1001);
    try {
      const store = await createSupabaseSuperAdminMonitorStore();
      const monitors = await store.listMonitors();
      const jobs = await store.listJobs();
      const feedback = await store.listFeedback();
      assert.equal(monitors.length, 1001);
      assert.equal(new Set(monitors.map((row) => row.id)).size, 1001);
      assert.equal(jobs.length, 1001);
      assert.equal(new Set(jobs.map((row) => row.id)).size, 1001);
      assert.equal(feedback.available, true);
      if (feedback.available) {
        assert.equal(feedback.rows.length, 1001);
        assert.equal(new Set(feedback.rows.map((row) => row.id)).size, 1001);
      }
      const persisted = await store.listJobIdsWithPersistedResults(jobs.map((job) => job.id));
      assert.equal(persisted.size, 991);

      const restoreAdmin = mockSuperAdmins([SUPER_A]);
      try {
        const overview = await readSuperAdminMonitorOverview({
          actorUserId: SUPER_A,
          params: new URLSearchParams("start=2026-12-01&end=2026-12-31"),
          store,
          now: new Date("2026-12-30T12:00:00.000Z"),
        });
        assert.equal(overview.adoption.configuredMonitors, 1001);
        assert.equal(overview.adoption.organizationsWithMonitors, 1001);
        assert.equal(overview.analysis.completed, 1001);
        assert.equal(overview.feedback.available, true);
        if (overview.feedback.available) {
          assert.equal(overview.feedback.feedbackCount, 1001);
          assert.equal(overview.feedback.usefulCount, 1001);
          assert.equal(overview.feedback.participation.denominator, 991);
          assert.equal(overview.feedback.participation.numerator, 991);
        }

        const accounts = await readSuperAdminMonitorAccounts({
          actorUserId: SUPER_A,
          params: new URLSearchParams("page=1&pageSize=100"),
          store,
        });
        assert.equal(accounts.total, 1001);
        assert.equal(accounts.pageCount, 11);
        assert.equal(accounts.rows.length, 100);
        assert.equal(
          accounts.rows.every((row) => row.organizationName !== "Organization unavailable"),
          true,
        );

        const inventory = await readSuperAdminMonitorInventory({
          actorUserId: SUPER_A,
          params: new URLSearchParams("page=11&pageSize=100"),
          store,
        });
        assert.equal(inventory.total, 1001);
        assert.equal(inventory.rows.length, 1);

        const inbox = await readSuperAdminMonitorFeedbackInbox({
          actorUserId: SUPER_A,
          params: new URLSearchParams("start=2026-12-01&end=2026-12-31&page=11&pageSize=100"),
          store,
          now: new Date("2026-12-30T12:00:00.000Z"),
        });
        assert.equal(inbox.feedbackAvailable, true);
        assert.equal(inbox.total, 1001);
        assert.equal(inbox.rows.length, 1);
      } finally {
        restoreAdmin();
      }
    } finally {
      restore();
    }
  });
});

function seqUuid(family: string, index: number): string {
  return `${family}-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

function mockPagedMonitorDatabase(count: number) {
  const configuration = toscaneConfiguration();
  const organizations = Array.from({ length: count }, (_, index) => ({
    id: seqUuid("11111111", index + 1),
    name: `Org ${String(index + 1).padStart(4, "0")}`,
    created_at: "2026-01-01T00:00:00.000Z",
    athena_plan: "full",
  }));
  const members = organizations.map((organization, index) => ({
    id: seqUuid("12121212", index + 1),
    user_id: seqUuid("33333333", index + 1),
    organization_id: organization.id,
    role: "owner",
  }));
  const monitors = organizations.map((organization, index) => ({
    id: seqUuid("aaaaaaaa", index + 1),
    organization_id: organization.id,
    name: `Monitor ${index + 1}`,
    configuration,
    created_by: members[index]?.user_id ?? null,
    created_at: "2026-11-01T00:00:00.000Z",
  }));
  const jobs = monitors.map((monitor, index) => ({
    id: seqUuid("cccccccc", index + 1),
    organization_id: monitor.organization_id,
    monitor_id: monitor.id,
    status: "completed",
    configuration_snapshot: configuration,
    source_coverage: [{ sourceId: "toscane", status: "completed", familiesAnalyzed: 1 }],
    progress: { familiesDiscovered: 1, familiesAnalyzed: 1, familiesPersisted: 1 },
    completed_at: "2026-12-20T12:00:00.000Z",
    created_at: "2026-12-20T11:00:00.000Z",
  }));
  const observations = jobs.slice(0, count - 10).flatMap((job, index) =>
    Array.from({ length: 3 }, (_, observationIndex) => ({
      id: seqUuid("abababab", index * 3 + observationIndex + 1),
      job_id: job.id,
      product_name: "must-not-be-read",
    })),
  );
  const feedback = jobs.map((job, index) => ({
    id: seqUuid("ffffffff", index + 1),
    organization_id: job.organization_id,
    user_id: members[index]?.user_id,
    monitor_id: job.monitor_id,
    job_id: job.id,
    rating: "useful",
    comment: null,
    created_at: "2026-12-22T15:00:00.000Z",
    updated_at: "2026-12-22T15:00:00.000Z",
  }));
  const access = members.map((member) => ({
    user_id: member.user_id,
    status: "active",
  }));
  const tables: Record<string, { rows: Array<Record<string, unknown>>; unique: string }> = {
    athena_monitors: { rows: monitors, unique: "id" },
    athena_monitor_jobs: { rows: jobs, unique: "id" },
    athena_monitor_observations: { rows: observations, unique: "id" },
    athena_monitor_analysis_feedback: { rows: feedback, unique: "id" },
    organizations: { rows: organizations, unique: "id" },
    organization_members: { rows: members, unique: "id" },
    account_access_status: { rows: access, unique: "user_id" },
    getoblic_super_admins: {
      rows: [{ id: "sa-1", user_id: SUPER_A, email: "super@getoblic.test" }],
      unique: "id",
    },
  };

  const originalFrom = supabaseAdmin.from.bind(supabaseAdmin);
  const originalGetUser = supabaseAdmin.auth.admin.getUserById.bind(supabaseAdmin.auth.admin);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabaseAdmin as any).from = (table: string) => {
    const definition = tables[table];
    if (!definition) return originalFrom(table);
    return createPagedQuery(definition.rows, definition.unique);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (supabaseAdmin.auth.admin as any).getUserById = async (userId: string) => ({
    data: { user: { id: userId, email: `${userId}@example.test` } },
    error: null,
  });
  return () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabaseAdmin as any).from = originalFrom;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabaseAdmin.auth.admin as any).getUserById = originalGetUser;
  };
}

function createPagedQuery(rows: Array<Record<string, unknown>>, uniqueColumn: string) {
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  const orders: Array<{ column: string; ascending: boolean }> = [];
  let selected = "*";
  let head = false;
  let countExact = false;
  let rangeFrom: number | null = null;
  let rangeTo: number | null = null;
  let single = false;

  const execute = () => {
    let filtered = rows.filter((row) => filters.every((filter) => filter(row)));
    const ordered = orders.some((order) => order.column === uniqueColumn);
    if (ordered) {
      filtered = [...filtered].sort((left, right) => {
        for (const order of orders) {
          const leftValue = String(left[order.column] ?? "");
          const rightValue = String(right[order.column] ?? "");
          if (leftValue === rightValue) continue;
          if (leftValue < rightValue) return order.ascending ? -1 : 1;
          return order.ascending ? 1 : -1;
        }
        return 0;
      });
    } else {
      filtered = [...filtered].reverse();
      if ((rangeFrom ?? 0) > 0) {
        filtered = filtered.slice(1).concat(filtered.slice(0, 1));
      }
    }
    if (head && countExact) {
      return { data: null, error: null, count: filtered.length };
    }
    const start = rangeFrom ?? 0;
    const end = rangeTo ?? start + SUPER_ADMIN_MONITOR_DB_PAGE_SIZE - 1;
    const page = filtered.slice(start, end + 1).map((row) => projectRow(row, selected));
    if (single) {
      return { data: page[0] ?? null, error: null, count: page.length };
    }
    return { data: page, error: null, count: page.length };
  };

  const builder = {
    select(columns: string, options?: { count?: string; head?: boolean }) {
      selected = columns;
      head = Boolean(options?.head);
      countExact = options?.count === "exact";
      return builder;
    },
    order(column: string, options?: { ascending?: boolean }) {
      orders.push({ column, ascending: options?.ascending !== false });
      return builder;
    },
    range(from: number, to: number) {
      rangeFrom = from;
      rangeTo = to;
      return builder;
    },
    in(column: string, values: readonly string[]) {
      filters.push((row) => values.includes(String(row[column] ?? "")));
      return builder;
    },
    eq(column: string, value: string) {
      filters.push((row) => row[column] === value);
      return builder;
    },
    maybeSingle: async () => {
      single = true;
      return execute();
    },
    then(
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) {
      return Promise.resolve(execute()).then(resolve, reject);
    },
  };
  return builder;
}

function projectRow(row: Record<string, unknown>, selected: string) {
  if (selected === "*") return { ...row };
  const projected: Record<string, unknown> = {};
  for (const column of selected.split(",").map((value) => value.trim())) {
    projected[column] = row[column];
  }
  return projected;
}
