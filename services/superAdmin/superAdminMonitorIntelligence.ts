/**
 * Read-only Super Admin Monitor Intelligence.
 * Authorization is getoblic_super_admins. The marker cookie is not authority.
 * Privileged reads happen only after requireGetOblicSuperAdmin succeeds.
 * Feedback schema absence is reported as migration-pending, never as zero feedback.
 * Database inventory pages use a stable unique order before range pagination.
 * Concurrent writes are not claimed as a transaction-level snapshot.
 */

import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import { retailerName } from "@/lib/monitor/monitorWorkspaceModel";
import { resolveAthenaPlanValue, type AthenaPlan } from "@/services/athenaPlan";
import { deriveCapabilityAssociation } from "@/services/monitor/intelligenceCompatibility";
import {
  MONITOR_FEEDBACK_MIGRATION,
  isMissingFeedbackSchemaError,
  isMonitorFeedbackRating,
  jobEligibleForMonitorFeedback,
  type MonitorFeedbackRating,
} from "@/services/monitor/monitorAnalysisFeedback";
import type {
  MonitorConfiguration,
  MonitorJobStatus,
  MonitorSelection,
} from "@/services/monitor/monitorTypes";
import { MONITOR_TERMINAL_JOB_STATUSES } from "@/services/monitor/monitorTypes";
import type { AccountAccessStatusValue } from "@/services/superAdmin/accountAccessStatus";
import {
  SuperAdminAccessError,
  requireGetOblicSuperAdmin,
} from "@/services/superAdmin/superAdminIdentity";

export const SUPER_ADMIN_MONITOR_PAGE_SIZE_DEFAULT = 25;
export const SUPER_ADMIN_MONITOR_PAGE_SIZE_MAX = 100;
export const SUPER_ADMIN_MONITOR_PERIOD_MAX_DAYS = 366;
export const SUPER_ADMIN_MONITOR_ANALYSIS_PREVIEW_LIMIT = 24;
export const SUPER_ADMIN_MONITOR_DB_PAGE_SIZE = 1000;

/**
 * Unique database order used before range pagination.
 * account_access_status has no id column; user_id is its primary key.
 */
export const SUPER_ADMIN_MONITOR_DB_ORDER = {
  athena_monitors: ["id"],
  athena_monitor_jobs: ["id"],
  athena_monitor_analysis_feedback: ["id"],
  athena_monitor_observations: ["id"],
  organizations: ["id"],
  organization_members: ["id"],
  account_access_status: ["user_id"],
} as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TERMINAL_STATUSES = new Set<string>(MONITOR_TERMINAL_JOB_STATUSES);

export class SuperAdminMonitorQueryError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SuperAdminMonitorQueryError";
    this.code = code;
  }
}

export type SuperAdminMonitorPeriod = {
  startInclusive: string;
  endExclusive: string;
  startDate: string;
  endDateExclusive: string;
};

export type SuperAdminMonitorPageQuery = {
  page: number;
  pageSize: number;
  q: string;
};

export type SuperAdminMonitorStoreMonitor = {
  id: string;
  organizationId: string;
  name: string;
  configuration: MonitorConfiguration;
  createdBy: string | null;
  createdAt: string;
};

export type SuperAdminMonitorStoreJob = {
  id: string;
  organizationId: string;
  monitorId: string;
  status: MonitorJobStatus;
  configurationSnapshot: MonitorConfiguration;
  sourceCoverage: Array<{
    sourceId: string;
    status: string;
    familiesAnalyzed: number;
    familiesDiscovered?: number;
  }>;
  progress: {
    familiesDiscovered: number;
    familiesAnalyzed: number;
    familiesPersisted: number;
  };
  completedAt: string | null;
  createdAt: string;
};

export type SuperAdminMonitorStoreFeedback = {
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

export type SuperAdminMonitorStoreOrganization = {
  id: string;
  name: string;
  createdAt: string;
  athenaPlan: AthenaPlan;
};

export type SuperAdminMonitorStoreMember = {
  userId: string;
  organizationId: string;
  role: string;
};

export type SuperAdminMonitorIntelligenceStore = {
  listMonitors(): Promise<SuperAdminMonitorStoreMonitor[]>;
  listJobs(): Promise<SuperAdminMonitorStoreJob[]>;
  listJobIdsWithPersistedResults(jobIds: readonly string[]): Promise<Set<string>>;
  countPersistedResults(jobId: string): Promise<number>;
  listFeedback(): Promise<
    | { available: true; rows: SuperAdminMonitorStoreFeedback[] }
    | { available: false; migration: string }
  >;
  listOrganizations(ids: readonly string[]): Promise<SuperAdminMonitorStoreOrganization[]>;
  listMembers(organizationIds: readonly string[]): Promise<SuperAdminMonitorStoreMember[]>;
  lookupUserEmails(userIds: readonly string[]): Promise<Map<string, string>>;
  lookupAccessStatus(userIds: readonly string[]): Promise<Map<string, AccountAccessStatusValue>>;
  getJob(jobId: string): Promise<SuperAdminMonitorStoreJob | null>;
  previewResults(input: {
    organizationId: string;
    jobId: string;
    limit: number;
  }): Promise<
    Array<{
      id: string;
      sourceId: string;
      productName: string | null;
      category: string | null;
      priceAmount: string | null;
      currency: string | null;
      observedAt: string;
    }>
  >;
};

export type SuperAdminMonitorActor = {
  userId: string;
};

function utcDateStamp(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseUtcDate(value: string, label: string): Date {
  if (!DATE_RE.test(value)) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", `${label} must be a UTC date.`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || utcDateStamp(parsed) !== value) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", `${label} must be a UTC date.`);
  }
  return parsed;
}

export function defaultSuperAdminMonitorPeriod(now = new Date()): SuperAdminMonitorPeriod {
  const endExclusive = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  const startInclusive = new Date(endExclusive.getTime() - 30 * 24 * 60 * 60 * 1000);
  return {
    startInclusive: startInclusive.toISOString(),
    endExclusive: endExclusive.toISOString(),
    startDate: utcDateStamp(startInclusive),
    endDateExclusive: utcDateStamp(endExclusive),
  };
}

export function parseSuperAdminMonitorPeriod(
  params: URLSearchParams,
  now = new Date(),
): SuperAdminMonitorPeriod {
  const startRaw = params.get("start")?.trim() ?? "";
  const endRaw = params.get("end")?.trim() ?? "";
  if (!startRaw && !endRaw) return defaultSuperAdminMonitorPeriod(now);
  const fallback = defaultSuperAdminMonitorPeriod(now);
  const startDate = startRaw || fallback.startDate;
  const endDateExclusive = endRaw || fallback.endDateExclusive;
  const start = parseUtcDate(startDate, "start");
  const end = parseUtcDate(endDateExclusive, "end");
  if (start.getTime() >= end.getTime()) {
    throw new SuperAdminMonitorQueryError(
      "INVALID_REQUEST",
      "The reporting period must use an inclusive UTC start and an exclusive UTC end.",
    );
  }
  const days = (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000);
  if (days > SUPER_ADMIN_MONITOR_PERIOD_MAX_DAYS) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", "The reporting period is too large.");
  }
  return {
    startInclusive: start.toISOString(),
    endExclusive: end.toISOString(),
    startDate,
    endDateExclusive,
  };
}

export function parseSuperAdminMonitorPage(params: URLSearchParams): SuperAdminMonitorPageQuery {
  const pageRaw = params.get("page");
  const sizeRaw = params.get("pageSize");
  const page = pageRaw == null || pageRaw === "" ? 1 : Number(pageRaw);
  const pageSize =
    sizeRaw == null || sizeRaw === ""
      ? SUPER_ADMIN_MONITOR_PAGE_SIZE_DEFAULT
      : Number(sizeRaw);
  if (!Number.isInteger(page) || page < 1) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", "page must be a positive integer.");
  }
  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > SUPER_ADMIN_MONITOR_PAGE_SIZE_MAX
  ) {
    throw new SuperAdminMonitorQueryError(
      "INVALID_REQUEST",
      `pageSize must be between 1 and ${SUPER_ADMIN_MONITOR_PAGE_SIZE_MAX}.`,
    );
  }
  return {
    page,
    pageSize,
    q: (params.get("q") ?? "").trim().slice(0, 200),
  };
}

export function parseOptionalUuid(value: string | null, label: string): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  if (!UUID_RE.test(trimmed)) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", `${label} is invalid.`);
  }
  return trimmed;
}

export function parseOptionalRating(value: string | null): MonitorFeedbackRating | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  if (!isMonitorFeedbackRating(trimmed)) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", "rating is invalid.");
  }
  return trimmed;
}

function inPeriod(stamp: string | null, period: SuperAdminMonitorPeriod): boolean {
  if (!stamp) return false;
  return stamp >= period.startInclusive && stamp < period.endExclusive;
}

function compareStableDesc(left: { stamp: string; id: string }, right: { stamp: string; id: string }) {
  if (left.stamp !== right.stamp) return left.stamp < right.stamp ? 1 : -1;
  return left.id < right.id ? 1 : left.id > right.id ? -1 : 0;
}

function pageSlice<T>(rows: readonly T[], page: number, pageSize: number) {
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * pageSize;
  return {
    total,
    page: safePage,
    pageSize,
    pageCount,
    rows: rows.slice(start, start + pageSize),
  };
}

function matchesQuery(haystack: string, query: string): boolean {
  if (!query) return true;
  return haystack.toLowerCase().includes(query.toLowerCase());
}

export function configurationRetailers(configuration: MonitorConfiguration): string[] {
  return configuration.sources.map((source) => retailerName(source.sourceId));
}

export function configurationCategories(configuration: MonitorConfiguration): string[] {
  const labels: string[] = [];
  for (const source of configuration.sources) {
    labels.push(...selectionLabels(source.selection));
  }
  return labels;
}

function selectionLabels(selection: MonitorSelection): string[] {
  if (selection.mode === "whole_catalog") return ["Whole catalog"];
  const urls = selection.categoryUrls ?? [];
  const keys = selection.categoryIds ?? [];
  const count = Math.max(urls.length, keys.length);
  const labels: string[] = [];
  for (let index = 0; index < count; index += 1) {
    labels.push(humanCategoryLabel(urls[index] || keys[index] || ""));
  }
  return labels.filter(Boolean);
}

function derivedCapability(configuration: MonitorConfiguration): string | null {
  return deriveCapabilityAssociation(configuration)?.capabilityId ?? null;
}

function jobActivityStamp(job: SuperAdminMonitorStoreJob): string | null {
  if (!TERMINAL_STATUSES.has(job.status)) return null;
  return job.completedAt;
}

async function loadAuthorizedStore(input: {
  actorUserId: string;
  store: SuperAdminMonitorIntelligenceStore;
}): Promise<SuperAdminMonitorIntelligenceStore> {
  await requireGetOblicSuperAdmin(input.actorUserId);
  return input.store;
}

export async function readSuperAdminMonitorOverview(input: {
  actorUserId: string;
  params: URLSearchParams;
  store: SuperAdminMonitorIntelligenceStore;
  now?: Date;
}) {
  const store = await loadAuthorizedStore(input);
  const period = parseSuperAdminMonitorPeriod(input.params, input.now);
  const [monitors, jobs, feedback] = await Promise.all([
    store.listMonitors(),
    store.listJobs(),
    store.listFeedback(),
  ]);
  const organizationIds = new Set(monitors.map((monitor) => monitor.organizationId));
  const completedByOrg = new Set(
    jobs.filter((job) => job.status === "completed").map((job) => job.organizationId),
  );
  const activityOrgs = new Set(
    jobs
      .filter((job) => inPeriod(jobActivityStamp(job), period))
      .map((job) => job.organizationId),
  );
  const missingCompletedAt = jobs.filter(
    (job) => TERMINAL_STATUSES.has(job.status) && !job.completedAt,
  ).length;

  const periodJobs = jobs.filter((job) => inPeriod(jobActivityStamp(job), period));
  const analysis = {
    completed: periodJobs.filter((job) => job.status === "completed").length,
    partial: periodJobs.filter((job) => job.status === "partial").length,
    failed: periodJobs.filter((job) => job.status === "failed").length,
    blocked: periodJobs.filter((job) => job.status === "blocked").length,
    cancelled: periodJobs.filter((job) => job.status === "cancelled").length,
  };

  const eligibleJobs = jobs.filter(
    (job) => jobEligibleForMonitorFeedback(job) && inPeriod(job.completedAt, period),
  );
  const eligibleIds = eligibleJobs.map((job) => job.id);
  const persisted = await store.listJobIdsWithPersistedResults(eligibleIds);
  const eligibleWithResults = eligibleJobs.filter((job) => persisted.has(job.id));

  let feedbackSection:
    | {
        available: true;
        semantics: string;
        feedbackCount: number;
        usefulCount: number;
        notQuiteCount: number;
        positivePercentage: number | null;
        negativePercentage: number | null;
        emptyLabel: "No feedback" | null;
        participation: {
          numerator: number;
          denominator: number;
          rate: number | null;
          label: string;
        };
        recent: Array<Record<string, unknown>>;
      }
    | {
        available: false;
        migration: string;
        message: string;
      };

  if (!feedback.available) {
    feedbackSection = {
      available: false,
      migration: feedback.migration,
      message: `Feedback metrics require ${feedback.migration}. Missing schema is not zero feedback.`,
    };
  } else {
    const periodFeedback = feedback.rows.filter((row) => inPeriod(row.createdAt, period));
    const usefulCount = periodFeedback.filter((row) => row.rating === "useful").length;
    const notQuiteCount = periodFeedback.filter((row) => row.rating === "not_quite").length;
    const feedbackCount = periodFeedback.length;
    const jobsWithFeedback = new Set(feedback.rows.map((row) => row.jobId));
    const numerator = eligibleWithResults.filter((job) => jobsWithFeedback.has(job.id)).length;
    const denominator = eligibleWithResults.length;
    const recentRows = [...feedback.rows]
      .sort((left, right) =>
        compareStableDesc(
          { stamp: left.createdAt, id: left.id },
          { stamp: right.createdAt, id: right.id },
        ),
      )
      .slice(0, 10);
    const recent = await presentFeedbackRows(store, recentRows, monitors, jobs);
    feedbackSection = {
      available: true,
      semantics:
        "Current ratings of feedback records originally submitted during the selected period. Rating revision history is not retained.",
      feedbackCount,
      usefulCount,
      notQuiteCount,
      positivePercentage: feedbackCount === 0 ? null : usefulCount / feedbackCount,
      negativePercentage: feedbackCount === 0 ? null : notQuiteCount / feedbackCount,
      emptyLabel: feedbackCount === 0 ? "No feedback" : null,
      participation: {
        numerator,
        denominator,
        rate: denominator === 0 ? null : numerator / denominator,
        label:
          "Participation as of the reporting time: eligible analyses completed in the selected period that have received at least one feedback record, divided by all eligible analyses completed in that period.",
      },
      recent,
    };
  }

  return {
    period,
    timestampAuthority: {
      analysisActivity: "athena_monitor_jobs.completed_at",
      feedbackReceived: "athena_monitor_analysis_feedback.created_at",
      configuration: "current athena_monitors inventory, not period-filtered",
      missingCompletedAtTerminalJobs: missingCompletedAt,
      missingCompletedAtNote:
        missingCompletedAt > 0
          ? "Terminal analyses without completed_at are excluded from period activity counts. They are not counted as zero."
          : null,
    },
    adoption: {
      organizationsWithMonitors: organizationIds.size,
      configuredMonitors: monitors.length,
      organizationsWithMonitorsButNoCompletedAnalysis: [...organizationIds].filter(
        (id) => !completedByOrg.has(id),
      ).length,
      organizationsWithAnalysisActivity: activityOrgs.size,
    },
    analysis,
    feedback: feedbackSection,
  };
}

export async function readSuperAdminMonitorAccounts(input: {
  actorUserId: string;
  params: URLSearchParams;
  store: SuperAdminMonitorIntelligenceStore;
}) {
  const store = await loadAuthorizedStore(input);
  const page = parseSuperAdminMonitorPage(input.params);
  const selectedOrganizationId = parseOptionalUuid(input.params.get("organizationId"), "organizationId");
  const [monitors, jobs, feedback] = await Promise.all([
    store.listMonitors(),
    store.listJobs(),
    store.listFeedback(),
  ]);
  const monitorsByOrg = groupBy(monitors, (monitor) => monitor.organizationId);
  const organizationIds = [...monitorsByOrg.keys()].sort();
  const organizations = await store.listOrganizations(organizationIds);
  const orgById = new Map(organizations.map((org) => [org.id, org]));
  const members = await store.listMembers(organizationIds);
  const membersByOrg = groupBy(members, (member) => member.organizationId);
  const userIds = [...new Set(members.map((member) => member.userId))];
  const creatorIds = [
    ...new Set(monitors.map((monitor) => monitor.createdBy).filter((id): id is string => Boolean(id))),
  ];
  const [emails, statuses] = await Promise.all([
    store.lookupUserEmails([...new Set([...userIds, ...creatorIds])]),
    store.lookupAccessStatus(userIds),
  ]);
  const feedbackRows = feedback.available ? feedback.rows : [];
  const jobsByOrg = groupBy(jobs, (job) => job.organizationId);

  const inventory = organizationIds
    .map((organizationId) => {
      const org = orgById.get(organizationId);
      const orgMonitors = monitorsByOrg.get(organizationId) ?? [];
      const orgJobs = jobsByOrg.get(organizationId) ?? [];
      const orgMembers = membersByOrg.get(organizationId) ?? [];
      const owner = orgMembers.find((member) => member.role === "owner") ?? null;
      const orgFeedback = feedbackRows.filter((row) => row.organizationId === organizationId);
      const latestJob = [...orgJobs]
        .filter((job) => job.completedAt)
        .sort((left, right) =>
          compareStableDesc(
            { stamp: left.completedAt ?? "", id: left.id },
            { stamp: right.completedAt ?? "", id: right.id },
          ),
        )[0];
      const retailers = unique(orgMonitors.flatMap((monitor) => configurationRetailers(monitor.configuration)));
      const categories = unique(orgMonitors.flatMap((monitor) => configurationCategories(monitor.configuration)));
      return {
        organizationId,
        organizationName: org?.name ?? "Organization unavailable",
        organizationCreatedAt: org?.createdAt ?? null,
        athenaPlan: org?.athenaPlan ?? null,
        ownerUserId: owner?.userId ?? null,
        ownerEmail: owner ? emails.get(owner.userId) ?? null : null,
        ownerAccessStatus: owner ? statuses.get(owner.userId) ?? "active" : null,
        associatedUsers: orgMembers.map((member) => ({
          userId: member.userId,
          email: emails.get(member.userId) ?? null,
          role: member.role,
          accessStatus: statuses.get(member.userId) ?? "active",
        })),
        configuredMonitorCount: orgMonitors.length,
        firstMonitorCreatedAt: [...orgMonitors].sort((left, right) =>
          left.createdAt < right.createdAt ? -1 : 1,
        )[0]?.createdAt ?? null,
        latestAnalysisAt: latestJob?.completedAt ?? null,
        completedAnalysisCount: orgJobs.filter((job) => job.status === "completed").length,
        partialAnalysisCount: orgJobs.filter((job) => job.status === "partial").length,
        feedbackAvailable: feedback.available,
        feedbackCount: feedback.available ? orgFeedback.length : null,
        usefulCount: feedback.available
          ? orgFeedback.filter((row) => row.rating === "useful").length
          : null,
        notQuiteCount: feedback.available
          ? orgFeedback.filter((row) => row.rating === "not_quite").length
          : null,
        retailers,
        categories,
        monitors: orgMonitors
          .slice()
          .sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1))
          .map((monitor) => ({
            id: monitor.id,
            name: monitor.name,
            createdAt: monitor.createdAt,
            createdBy: monitor.createdBy,
            creatorEmail: monitor.createdBy ? emails.get(monitor.createdBy) ?? null : null,
            creatorLabel: monitor.createdBy
              ? emails.get(monitor.createdBy) ?? monitor.createdBy
              : "Creator unavailable",
          })),
      };
    })
    .filter((row) => {
      if (selectedOrganizationId && row.organizationId !== selectedOrganizationId) return false;
      return matchesQuery(
        `${row.organizationName} ${row.organizationId} ${row.ownerEmail ?? ""}`,
        page.q,
      );
    })
    .sort((left, right) => {
      const name = left.organizationName.localeCompare(right.organizationName);
      if (name !== 0) return name;
      return left.organizationId.localeCompare(right.organizationId);
    });

  return {
    feedbackAvailable: feedback.available,
    migration: feedback.available ? null : feedback.migration,
    ...pageSlice(inventory, page.page, page.pageSize),
  };
}

export async function readSuperAdminMonitorInventory(input: {
  actorUserId: string;
  params: URLSearchParams;
  store: SuperAdminMonitorIntelligenceStore;
}) {
  const store = await loadAuthorizedStore(input);
  const page = parseSuperAdminMonitorPage(input.params);
  const organizationId = parseOptionalUuid(input.params.get("organizationId"), "organizationId");
  const retailer = (input.params.get("retailer") ?? "").trim();
  const [monitors, jobs, feedback] = await Promise.all([
    store.listMonitors(),
    store.listJobs(),
    store.listFeedback(),
  ]);
  const organizations = await store.listOrganizations([
    ...new Set(monitors.map((monitor) => monitor.organizationId)),
  ]);
  const orgById = new Map(organizations.map((org) => [org.id, org]));
  const creatorIds = [
    ...new Set(monitors.map((monitor) => monitor.createdBy).filter((id): id is string => Boolean(id))),
  ];
  const emails = await store.lookupUserEmails(creatorIds);
  const jobsByMonitor = groupBy(jobs, (job) => job.monitorId);
  const feedbackRows = feedback.available ? feedback.rows : [];

  const inventory = monitors
    .map((monitor) => {
      const monitorJobs = jobsByMonitor.get(monitor.id) ?? [];
      const latest = [...monitorJobs]
        .filter((job) => job.completedAt || TERMINAL_STATUSES.has(job.status))
        .sort((left, right) =>
          compareStableDesc(
            { stamp: left.completedAt ?? left.createdAt, id: left.id },
            { stamp: right.completedAt ?? right.createdAt, id: right.id },
          ),
        )[0];
      const retailers = configurationRetailers(monitor.configuration);
      return {
        id: monitor.id,
        name: monitor.name,
        organizationId: monitor.organizationId,
        organizationName: orgById.get(monitor.organizationId)?.name ?? "Organization unavailable",
        createdBy: monitor.createdBy,
        creatorEmail: monitor.createdBy ? emails.get(monitor.createdBy) ?? null : null,
        creatorLabel: monitor.createdBy
          ? emails.get(monitor.createdBy) ?? monitor.createdBy
          : "Creator unavailable",
        createdAt: monitor.createdAt,
        retailers,
        categories: configurationCategories(monitor.configuration),
        capability: derivedCapability(monitor.configuration),
        latestAnalysisAt: latest?.completedAt ?? null,
        latestAnalysisStatus: latest?.status ?? null,
        neverAnalyzed: monitorJobs.length === 0,
        analysisCount: monitorJobs.length,
        feedbackAvailable: feedback.available,
        feedbackCount: feedback.available
          ? feedbackRows.filter((row) => row.monitorId === monitor.id).length
          : null,
      };
    })
    .filter((row) => {
      if (organizationId && row.organizationId !== organizationId) return false;
      if (retailer && !row.retailers.some((name) => name.toLowerCase() === retailer.toLowerCase())) {
        return false;
      }
      return matchesQuery(
        `${row.name} ${row.id} ${row.organizationName} ${row.organizationId}`,
        page.q,
      );
    })
    .sort((left, right) =>
      compareStableDesc(
        { stamp: left.createdAt, id: left.id },
        { stamp: right.createdAt, id: right.id },
      ),
    );

  return {
    feedbackAvailable: feedback.available,
    migration: feedback.available ? null : feedback.migration,
    ...pageSlice(inventory, page.page, page.pageSize),
  };
}

export async function readSuperAdminMonitorFeedbackInbox(input: {
  actorUserId: string;
  params: URLSearchParams;
  store: SuperAdminMonitorIntelligenceStore;
  now?: Date;
}) {
  const store = await loadAuthorizedStore(input);
  const page = parseSuperAdminMonitorPage(input.params);
  const period = parseSuperAdminMonitorPeriod(input.params, input.now);
  const organizationId = parseOptionalUuid(input.params.get("organizationId"), "organizationId");
  const monitorId = parseOptionalUuid(input.params.get("monitorId"), "monitorId");
  const rating = parseOptionalRating(input.params.get("rating"));
  const retailer = (input.params.get("retailer") ?? "").trim();
  const feedback = await store.listFeedback();
  if (!feedback.available) {
    return {
      feedbackAvailable: false as const,
      migration: feedback.migration,
      message: `Feedback inbox requires ${feedback.migration}. Missing schema is not zero feedback.`,
      period,
      total: null,
      page: page.page,
      pageSize: page.pageSize,
      pageCount: null,
      rows: [],
    };
  }
  const [monitors, jobs] = await Promise.all([store.listMonitors(), store.listJobs()]);
  const filtered = feedback.rows
    .filter((row) => inPeriod(row.createdAt, period))
    .filter((row) => (organizationId ? row.organizationId === organizationId : true))
    .filter((row) => (monitorId ? row.monitorId === monitorId : true))
    .filter((row) => (rating ? row.rating === rating : true));
  const presented = await presentFeedbackRows(store, filtered, monitors, jobs);
  const searched = presented.filter((row) => {
    if (retailer) {
      const retailers = Array.isArray(row.retailers) ? (row.retailers as string[]) : [];
      if (!retailers.some((name) => name.toLowerCase() === retailer.toLowerCase())) return false;
    }
    return matchesQuery(
      `${row.organizationName} ${row.organizationId} ${row.monitorName} ${row.monitorId} ${row.authorEmail ?? ""} ${row.comment ?? ""}`,
      page.q,
    );
  });
  searched.sort((left, right) =>
    compareStableDesc(
      { stamp: String(left.createdAt), id: String(left.id) },
      { stamp: String(right.createdAt), id: String(right.id) },
    ),
  );
  return {
    feedbackAvailable: true as const,
    migration: null,
    period,
    ...pageSlice(searched, page.page, page.pageSize),
  };
}

export async function readSuperAdminMonitorAnalysis(input: {
  actorUserId: string;
  jobId: string;
  store: SuperAdminMonitorIntelligenceStore;
}) {
  const store = await loadAuthorizedStore(input);
  const jobId = parseOptionalUuid(input.jobId, "jobId");
  if (!jobId) {
    throw new SuperAdminMonitorQueryError("INVALID_REQUEST", "jobId is invalid.");
  }
  const job = await store.getJob(jobId);
  if (!job) {
    throw new SuperAdminMonitorQueryError("NOT_FOUND", "Not found.");
  }
  const [organizations, monitors, persistedCount, preview, feedback] = await Promise.all([
    store.listOrganizations([job.organizationId]),
    store.listMonitors(),
    store.countPersistedResults(job.id),
    store.previewResults({
      organizationId: job.organizationId,
      jobId: job.id,
      limit: SUPER_ADMIN_MONITOR_ANALYSIS_PREVIEW_LIMIT,
    }),
    store.listFeedback(),
  ]);
  const monitor = monitors.find((item) => item.id === job.monitorId) ?? null;
  return {
    organizationId: job.organizationId,
    organizationName: organizations[0]?.name ?? "Organization unavailable",
    monitorId: job.monitorId,
    monitorName: monitor?.name ?? job.configurationSnapshot.name,
    analysisId: job.id,
    status: job.status,
    analysisDate: job.completedAt ?? job.createdAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
    analysisInitiator: "Analysis initiator unavailable",
    retailers: configurationRetailers(job.configurationSnapshot),
    categories: configurationCategories(job.configurationSnapshot),
    resultCounts: {
      persistedObservations: persistedCount,
      familiesDiscovered: job.progress.familiesDiscovered,
      familiesAnalyzed: job.progress.familiesAnalyzed,
      familiesPersisted: job.progress.familiesPersisted,
    },
    coverage: job.sourceCoverage.map((source) => ({
      sourceId: source.sourceId,
      retailer: retailerName(source.sourceId),
      status: source.status,
      familiesAnalyzed: source.familiesAnalyzed,
      familiesDiscovered: source.familiesDiscovered ?? null,
    })),
    preview: preview.slice(0, SUPER_ADMIN_MONITOR_ANALYSIS_PREVIEW_LIMIT),
    feedbackAvailable: feedback.available,
    migration: feedback.available ? null : MONITOR_FEEDBACK_MIGRATION,
  };
}

async function presentFeedbackRows(
  store: SuperAdminMonitorIntelligenceStore,
  rows: SuperAdminMonitorStoreFeedback[],
  monitors: SuperAdminMonitorStoreMonitor[],
  jobs: SuperAdminMonitorStoreJob[],
) {
  const organizationIds = [...new Set(rows.map((row) => row.organizationId))];
  const organizations = await store.listOrganizations(organizationIds);
  const orgById = new Map(organizations.map((org) => [org.id, org]));
  const emails = await store.lookupUserEmails([...new Set(rows.map((row) => row.userId))]);
  const monitorById = new Map(monitors.map((monitor) => [monitor.id, monitor]));
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  return rows.map((row) => {
    const job = jobById.get(row.jobId) ?? null;
    const snapshot = job?.configurationSnapshot ?? monitorById.get(row.monitorId)?.configuration;
    return {
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      organizationId: row.organizationId,
      organizationName: orgById.get(row.organizationId)?.name ?? "Organization unavailable",
      authorUserId: row.userId,
      authorEmail: emails.get(row.userId) ?? null,
      monitorId: row.monitorId,
      monitorName: monitorById.get(row.monitorId)?.name ?? snapshot?.name ?? "Monitor unavailable",
      jobId: row.jobId,
      analysisStatus: job?.status ?? null,
      analysisCompletedAt: job?.completedAt ?? null,
      retailers: snapshot ? configurationRetailers(snapshot) : [],
      categories: snapshot ? configurationCategories(snapshot) : [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const list = grouped.get(id);
    if (list) list.push(row);
    else grouped.set(id, [row]);
  }
  return grouped;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

type SuperAdminMonitorQueryErrorLike = {
  code?: string;
  message?: string;
};

type SuperAdminMonitorFilterBuilder = {
  in(column: string, values: readonly string[]): SuperAdminMonitorFilterBuilder;
  eq(column: string, value: string): SuperAdminMonitorFilterBuilder;
  order(column: string, options?: { ascending?: boolean }): SuperAdminMonitorFilterBuilder;
  range(
    from: number,
    to: number,
  ): PromiseLike<{
    data: unknown;
    error: SuperAdminMonitorQueryErrorLike | null;
  }>;
};

export async function createSupabaseSuperAdminMonitorStore(): Promise<SuperAdminMonitorIntelligenceStore> {
  const { supabaseAdmin } = await import("@/lib/supabaseAdmin");

  async function listAllOrdered<T>(input: {
    table: string;
    columns: string;
    orderColumns: readonly string[];
    filter?: (query: SuperAdminMonitorFilterBuilder) => SuperAdminMonitorFilterBuilder;
    missingSchema?: (error: SuperAdminMonitorQueryErrorLike) => boolean;
  }): Promise<{ rows: T[]; missingSchema: boolean }> {
    if (input.orderColumns.length === 0) {
      throw new Error(`Deterministic order is required for ${input.table}.`);
    }
    const rows: T[] = [];
    for (let from = 0; ; from += SUPER_ADMIN_MONITOR_DB_PAGE_SIZE) {
      let query = supabaseAdmin
        .from(input.table)
        .select(input.columns) as unknown as SuperAdminMonitorFilterBuilder;
      if (input.filter) query = input.filter(query);
      for (const column of input.orderColumns) {
        query = query.order(column, { ascending: true });
      }
      const result = await query.range(from, from + SUPER_ADMIN_MONITOR_DB_PAGE_SIZE - 1);
      if (result.error) {
        if (input.missingSchema?.(result.error)) {
          return { rows: [], missingSchema: true };
        }
        throw new Error(result.error.message || `Failed to load ${input.table}.`);
      }
      const batch = (result.data ?? []) as T[];
      rows.push(...batch);
      if (batch.length < SUPER_ADMIN_MONITOR_DB_PAGE_SIZE) break;
    }
    return { rows, missingSchema: false };
  }

  async function listByIdsOrdered<T>(input: {
    table: string;
    columns: string;
    orderColumns: readonly string[];
    column: string;
    ids: readonly string[];
    missingSchema?: (error: SuperAdminMonitorQueryErrorLike) => boolean;
  }): Promise<{ rows: T[]; missingSchema: boolean }> {
    if (input.ids.length === 0) return { rows: [], missingSchema: false };
    const uniqueIds = [...new Set(input.ids)];
    const rows: T[] = [];
    for (let index = 0; index < uniqueIds.length; index += SUPER_ADMIN_MONITOR_DB_PAGE_SIZE) {
      const batchIds = uniqueIds.slice(index, index + SUPER_ADMIN_MONITOR_DB_PAGE_SIZE);
      const page = await listAllOrdered<T>({
        table: input.table,
        columns: input.columns,
        orderColumns: input.orderColumns,
        missingSchema: input.missingSchema,
        filter: (query) => query.in(input.column, batchIds),
      });
      if (page.missingSchema) return page;
      rows.push(...page.rows);
    }
    return { rows, missingSchema: false };
  }

  return {
    async listMonitors() {
      const listed = await listAllOrdered<{
        id: string;
        organization_id: string;
        name: string;
        configuration: MonitorConfiguration;
        created_by: string | null;
        created_at: string;
      }>({
        table: "athena_monitors",
        columns: "id, organization_id, name, configuration, created_by, created_at",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitors,
      });
      return listed.rows.map((row) => ({
        id: row.id,
        organizationId: row.organization_id,
        name: row.name,
        configuration: row.configuration,
        createdBy: row.created_by,
        createdAt: row.created_at,
      }));
    },

    async listJobs() {
      const listed = await listAllOrdered<{
        id: string;
        organization_id: string;
        monitor_id: string;
        status: MonitorJobStatus;
        configuration_snapshot: MonitorConfiguration;
        source_coverage: SuperAdminMonitorStoreJob["sourceCoverage"];
        progress: SuperAdminMonitorStoreJob["progress"];
        completed_at: string | null;
        created_at: string;
      }>({
        table: "athena_monitor_jobs",
        columns:
          "id, organization_id, monitor_id, status, configuration_snapshot, source_coverage, progress, completed_at, created_at",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitor_jobs,
      });
      return listed.rows.map((row) => ({
        id: row.id,
        organizationId: row.organization_id,
        monitorId: row.monitor_id,
        status: row.status,
        configurationSnapshot: row.configuration_snapshot,
        sourceCoverage: row.source_coverage ?? [],
        progress: {
          familiesDiscovered: row.progress?.familiesDiscovered ?? 0,
          familiesAnalyzed: row.progress?.familiesAnalyzed ?? 0,
          familiesPersisted: row.progress?.familiesPersisted ?? 0,
        },
        completedAt: row.completed_at,
        createdAt: row.created_at,
      }));
    },

    async listJobIdsWithPersistedResults(jobIds) {
      const found = new Set<string>();
      const uniqueJobIds = [...new Set(jobIds)];
      const concurrency = 20;
      for (let index = 0; index < uniqueJobIds.length; index += concurrency) {
        const batch = uniqueJobIds.slice(index, index + concurrency);
        const matches = await Promise.all(
          batch.map(async (jobId) => {
            const result = await supabaseAdmin
              .from("athena_monitor_observations")
              .select("id", { count: "exact", head: true })
              .eq("job_id", jobId);
            if (result.error) {
              throw new Error(result.error.message || "Failed to load Monitor results.");
            }
            return (result.count ?? 0) > 0 ? jobId : null;
          }),
        );
        for (const jobId of matches) {
          if (jobId) found.add(jobId);
        }
      }
      return found;
    },

    async countPersistedResults(jobId) {
      const result = await supabaseAdmin
        .from("athena_monitor_observations")
        .select("id", { count: "exact", head: true })
        .eq("job_id", jobId);
      if (result.error) {
        throw new Error(result.error.message || "Failed to count Monitor results.");
      }
      return result.count ?? 0;
    },

    async listFeedback() {
      const listed = await listAllOrdered<{
        id: string;
        organization_id: string;
        user_id: string;
        monitor_id: string;
        job_id: string;
        rating: string;
        comment: string | null;
        created_at: string;
        updated_at: string;
      }>({
        table: "athena_monitor_analysis_feedback",
        columns:
          "id, organization_id, user_id, monitor_id, job_id, rating, comment, created_at, updated_at",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.athena_monitor_analysis_feedback,
        missingSchema: isMissingFeedbackSchemaError,
      });
      if (listed.missingSchema) {
        return { available: false as const, migration: MONITOR_FEEDBACK_MIGRATION };
      }
      return {
        available: true as const,
        rows: listed.rows.flatMap((row) => {
          if (!isMonitorFeedbackRating(row.rating)) return [];
          return [
            {
              id: row.id,
              organizationId: row.organization_id,
              userId: row.user_id,
              monitorId: row.monitor_id,
              jobId: row.job_id,
              rating: row.rating,
              comment: row.comment,
              createdAt: row.created_at,
              updatedAt: row.updated_at,
            },
          ];
        }),
      };
    },

    async listOrganizations(ids) {
      const listed = await listByIdsOrdered<{
        id: string;
        name: string | null;
        created_at: string;
        athena_plan: unknown;
      }>({
        table: "organizations",
        columns: "id, name, created_at, athena_plan",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.organizations,
        column: "id",
        ids,
      });
      return listed.rows.map((row) => ({
        id: row.id,
        name: row.name || "Organization unavailable",
        createdAt: row.created_at,
        athenaPlan: resolveAthenaPlanValue(row.athena_plan),
      }));
    },

    async listMembers(organizationIds) {
      const listed = await listByIdsOrdered<{
        user_id: string;
        organization_id: string;
        role: string | null;
      }>({
        table: "organization_members",
        columns: "user_id, organization_id, role",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.organization_members,
        column: "organization_id",
        ids: organizationIds,
      });
      return listed.rows.map((row) => ({
        userId: row.user_id,
        organizationId: row.organization_id,
        role: row.role || "member",
      }));
    },

    async lookupUserEmails(userIds) {
      const emails = new Map<string, string>();
      await Promise.all(
        [...new Set(userIds)].map(async (userId) => {
          const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
          if (!error && data.user?.email) emails.set(userId, data.user.email);
        }),
      );
      return emails;
    },

    async lookupAccessStatus(userIds) {
      const statuses = new Map<string, AccountAccessStatusValue>();
      if (userIds.length === 0) return statuses;
      const listed = await listByIdsOrdered<{
        user_id: string;
        status: string | null;
      }>({
        table: "account_access_status",
        columns: "user_id, status",
        orderColumns: SUPER_ADMIN_MONITOR_DB_ORDER.account_access_status,
        column: "user_id",
        ids: userIds,
        missingSchema: (error) => {
          const message = error.message?.toLowerCase() || "";
          return (
            error.code === "PGRST205" ||
            error.code === "42P01" ||
            message.includes("account_access_status")
          );
        },
      });
      if (listed.missingSchema) return statuses;
      for (const row of listed.rows) {
        if (row.status === "deactivated") statuses.set(row.user_id, "deactivated");
        else statuses.set(row.user_id, "active");
      }
      return statuses;
    },

    async getJob(jobId) {
      const result = await supabaseAdmin
        .from("athena_monitor_jobs")
        .select(
          "id, organization_id, monitor_id, status, configuration_snapshot, source_coverage, progress, completed_at, created_at",
        )
        .eq("id", jobId)
        .maybeSingle();
      if (result.error) {
        throw new Error(result.error.message || "Failed to load the analysis.");
      }
      if (!result.data) return null;
      const row = result.data;
      return {
        id: row.id as string,
        organizationId: row.organization_id as string,
        monitorId: row.monitor_id as string,
        status: row.status as MonitorJobStatus,
        configurationSnapshot: row.configuration_snapshot as MonitorConfiguration,
        sourceCoverage: (row.source_coverage as SuperAdminMonitorStoreJob["sourceCoverage"]) ?? [],
        progress: {
          familiesDiscovered: (row.progress as SuperAdminMonitorStoreJob["progress"])?.familiesDiscovered ?? 0,
          familiesAnalyzed: (row.progress as SuperAdminMonitorStoreJob["progress"])?.familiesAnalyzed ?? 0,
          familiesPersisted: (row.progress as SuperAdminMonitorStoreJob["progress"])?.familiesPersisted ?? 0,
        },
        completedAt: (row.completed_at as string | null) ?? null,
        createdAt: row.created_at as string,
      };
    },

    async previewResults(input) {
      const result = await supabaseAdmin.rpc("page_athena_monitor_observations", {
        p_organization_id: input.organizationId,
        p_job_id: input.jobId,
        p_page: 1,
        p_page_size: Math.min(input.limit, SUPER_ADMIN_MONITOR_ANALYSIS_PREVIEW_LIMIT),
        p_source_ids: null,
        p_category: null,
        p_min_variations: null,
        p_max_price: null,
        p_observed_after: null,
        p_sort: "observed",
      });
      if (result.error) {
        throw new Error(result.error.message || "Failed to load the analysis preview.");
      }
      const payload = result.data as { rows?: Array<Record<string, unknown>> } | null;
      return (payload?.rows ?? []).slice(0, SUPER_ADMIN_MONITOR_ANALYSIS_PREVIEW_LIMIT).map((row) => ({
        id: String(row.id ?? ""),
        sourceId: String(row.source_id ?? ""),
        productName: typeof row.product_name === "string" ? row.product_name : null,
        category: typeof row.category_name === "string" ? row.category_name : null,
        priceAmount: typeof row.price_amount === "string" ? row.price_amount : null,
        currency: typeof row.currency === "string" ? row.currency : null,
        observedAt: String(row.observed_at ?? ""),
      }));
    },
  };
}

export function createMemorySuperAdminMonitorStore(seed: {
  monitors?: SuperAdminMonitorStoreMonitor[];
  jobs?: SuperAdminMonitorStoreJob[];
  jobsWithResults?: string[];
  resultCounts?: Record<string, number>;
  feedback?: SuperAdminMonitorStoreFeedback[] | "missing";
  organizations?: SuperAdminMonitorStoreOrganization[];
  members?: SuperAdminMonitorStoreMember[];
  emails?: Record<string, string>;
  access?: Record<string, AccountAccessStatusValue>;
  previews?: Record<string, Array<{
    id: string;
    sourceId: string;
    productName: string | null;
    category: string | null;
    priceAmount: string | null;
    currency: string | null;
    observedAt: string;
  }>>;
}): SuperAdminMonitorIntelligenceStore {
  const monitors = seed.monitors ?? [];
  const jobs = seed.jobs ?? [];
  const jobsWithResults = new Set(seed.jobsWithResults ?? []);
  return {
    async listMonitors() {
      return monitors.map((row) => ({ ...row }));
    },
    async listJobs() {
      return jobs.map((row) => ({ ...row }));
    },
    async listJobIdsWithPersistedResults(jobIds) {
      return new Set(jobIds.filter((id) => jobsWithResults.has(id)));
    },
    async countPersistedResults(jobId) {
      return seed.resultCounts?.[jobId] ?? (jobsWithResults.has(jobId) ? 1 : 0);
    },
    async listFeedback() {
      if (seed.feedback === "missing") {
        return { available: false, migration: MONITOR_FEEDBACK_MIGRATION };
      }
      return { available: true, rows: (seed.feedback ?? []).map((row) => ({ ...row })) };
    },
    async listOrganizations(ids) {
      return (seed.organizations ?? []).filter((org) => ids.includes(org.id));
    },
    async listMembers(organizationIds) {
      return (seed.members ?? []).filter((member) => organizationIds.includes(member.organizationId));
    },
    async lookupUserEmails(userIds) {
      const emails = new Map<string, string>();
      for (const userId of userIds) {
        const email = seed.emails?.[userId];
        if (email) emails.set(userId, email);
      }
      return emails;
    },
    async lookupAccessStatus(userIds) {
      const statuses = new Map<string, AccountAccessStatusValue>();
      for (const userId of userIds) {
        statuses.set(userId, seed.access?.[userId] ?? "active");
      }
      return statuses;
    },
    async getJob(jobId) {
      return jobs.find((job) => job.id === jobId) ?? null;
    },
    async previewResults(input) {
      return (seed.previews?.[input.jobId] ?? []).slice(0, input.limit);
    },
  };
}

export { SuperAdminAccessError };
