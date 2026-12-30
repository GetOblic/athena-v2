"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ThumbsDown, ThumbsUp } from "lucide-react";

import {
  formatSuperAdminMonitorCapability,
  formatSuperAdminMonitorCount,
  formatSuperAdminMonitorParticipation,
  formatSuperAdminMonitorPercent,
  formatSuperAdminMonitorStatus,
  formatSuperAdminMonitorUtcDateTime,
  superAdminMonitorStatusTone,
} from "@/lib/superAdmin/superAdminMonitorIntelligencePresentation";
import {
  SUPER_ADMIN_INPUT_CLASS,
  SUPER_ADMIN_NESTED_CARD_CLASS,
  SUPER_ADMIN_PANEL_CLASS,
  SUPER_ADMIN_PLAN_BADGE_FREE_CLASS,
  SUPER_ADMIN_PLAN_BADGE_FULL_CLASS,
  SUPER_ADMIN_SECONDARY_BUTTON_CLASS,
  SUPER_ADMIN_STATUS_BADGE_ACTIVE_CLASS,
  SUPER_ADMIN_STATUS_BADGE_DEACTIVATED_CLASS,
} from "@/lib/superAdmin/superAdminPresentation";

type SectionId = "overview" | "accounts" | "monitors" | "feedback";

type Period = {
  startDate: string;
  endDateExclusive: string;
};

type OverviewPayload = {
  period: Period;
  timestampAuthority: {
    analysisActivity: string;
    feedbackReceived: string;
    missingCompletedAtTerminalJobs: number;
    missingCompletedAtNote: string | null;
  };
  adoption: {
    organizationsWithMonitors: number;
    configuredMonitors: number;
    organizationsWithMonitorsButNoCompletedAnalysis: number;
    organizationsWithAnalysisActivity: number;
  };
  analysis: {
    completed: number;
    partial: number;
    failed: number;
    blocked: number;
    cancelled: number;
  };
  feedback:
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
        recent: FeedbackRow[];
      }
    | {
        available: false;
        migration: string;
        message: string;
      };
};

type AccountRow = {
  organizationId: string;
  organizationName: string;
  organizationCreatedAt: string | null;
  athenaPlan: string | null;
  ownerEmail: string | null;
  ownerUserId: string | null;
  ownerAccessStatus: string | null;
  associatedUsers: Array<{
    userId: string;
    email: string | null;
    role: string;
    accessStatus: string;
  }>;
  configuredMonitorCount: number;
  firstMonitorCreatedAt: string | null;
  latestAnalysisAt: string | null;
  completedAnalysisCount: number;
  partialAnalysisCount: number;
  feedbackAvailable: boolean;
  feedbackCount: number | null;
  usefulCount: number | null;
  notQuiteCount: number | null;
  retailers: string[];
  categories: string[];
  monitors: Array<{
    id: string;
    name: string;
    createdAt: string;
    creatorLabel: string;
  }>;
};

type MonitorRow = {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  creatorLabel: string;
  createdAt: string;
  retailers: string[];
  categories: string[];
  capability: string | null;
  latestAnalysisAt: string | null;
  latestAnalysisStatus: string | null;
  neverAnalyzed: boolean;
  analysisCount: number;
  feedbackCount: number | null;
};

type FeedbackRow = {
  id: string;
  rating: "useful" | "not_quite";
  comment: string | null;
  organizationId: string;
  organizationName: string;
  authorEmail: string | null;
  authorUserId: string;
  monitorId: string;
  monitorName: string;
  jobId: string;
  analysisStatus: string | null;
  analysisCompletedAt: string | null;
  retailers: string[];
  categories: string[];
  createdAt: string;
  updatedAt: string;
};

type AnalysisPayload = {
  organizationName: string;
  organizationId: string;
  monitorName: string;
  monitorId: string;
  analysisId: string;
  status: string;
  analysisDate: string;
  analysisInitiator: string;
  retailers: string[];
  categories: string[];
  resultCounts: {
    persistedObservations: number;
    familiesDiscovered: number;
    familiesAnalyzed: number;
    familiesPersisted: number;
  };
  coverage: Array<{
    retailer: string;
    status: string;
    familiesAnalyzed: number;
  }>;
  preview: Array<{
    id: string;
    sourceId: string;
    productName: string | null;
    category: string | null;
    priceAmount: string | null;
    currency: string | null;
  }>;
};

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "accounts", label: "Accounts" },
  { id: "monitors", label: "Monitors" },
  { id: "feedback", label: "Feedback" },
];

const STATUS_TONE_CLASS = {
  success:
    "inline-flex rounded-full border border-emerald-300/30 bg-emerald-300/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200",
  warning:
    "inline-flex rounded-full border border-amber-300/30 bg-amber-300/10 px-2 py-0.5 text-[11px] font-medium text-amber-200",
  danger:
    "inline-flex rounded-full border border-red-300/30 bg-red-300/10 px-2 py-0.5 text-[11px] font-medium text-red-200",
  muted:
    "inline-flex rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-white/60",
} as const;

function defaultPeriod(): Period {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDateExclusive: end.toISOString().slice(0, 10),
  };
}

async function getJson(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
    ok?: boolean;
    error?: { message?: string };
  };
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error?.message || `Request failed (${response.status}).`);
  }
  return payload;
}

function joinList(values: string[]): string {
  return values.join(", ") || "None";
}

function PlanBadge({ plan }: { plan: string | null }) {
  if (!plan) return <span className="text-xs text-white/45">Plan unavailable</span>;
  return (
    <span className={plan === "free" ? SUPER_ADMIN_PLAN_BADGE_FREE_CLASS : SUPER_ADMIN_PLAN_BADGE_FULL_CLASS}>
      {plan}
    </span>
  );
}

function AccessBadge({ status }: { status: string | null }) {
  if (!status) return <span className="text-xs text-white/45">Access unavailable</span>;
  if (status === "deactivated") {
    return <span className={SUPER_ADMIN_STATUS_BADGE_DEACTIVATED_CLASS}>Deactivated</span>;
  }
  if (status === "active") {
    return <span className={SUPER_ADMIN_STATUS_BADGE_ACTIVE_CLASS}>Active</span>;
  }
  return <span className={STATUS_TONE_CLASS.muted}>{formatSuperAdminMonitorStatus(status)}</span>;
}

function AnalysisStatusBadge({
  status,
  neverAnalyzed = false,
}: {
  status: string | null;
  neverAnalyzed?: boolean;
}) {
  const label = neverAnalyzed ? "Never analyzed" : formatSuperAdminMonitorStatus(status ?? "unknown");
  return <span className={STATUS_TONE_CLASS[superAdminMonitorStatusTone(status, neverAnalyzed)]}>{label}</span>;
}

function RatingMark({ rating }: { rating: "useful" | "not_quite" }) {
  const useful = rating === "useful";
  const Icon = useful ? ThumbsUp : ThumbsDown;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white/90">
      <Icon className="h-3.5 w-3.5 text-white/55" aria-hidden="true" />
      {useful ? "Useful" : "Not quite"}
    </span>
  );
}

function PlainComment({ comment }: { comment: string | null }) {
  if (!comment) return <p className="text-sm text-white/40">No written comment</p>;
  return (
    <p className="whitespace-pre-wrap text-sm leading-6 text-white/80" data-feedback-comment>
      {comment}
    </p>
  );
}

function TechnicalDetail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-[0.14em] text-white/35">{label}</dt>
      <dd className="mt-1 break-all font-mono text-xs text-white/55">{value}</dd>
    </div>
  );
}

function ExpandableCard({
  open,
  onToggle,
  summary,
  children,
  detailId,
}: {
  open: boolean;
  onToggle: () => void;
  summary: ReactNode;
  children: ReactNode;
  detailId?: string;
}) {
  return (
    <article className={`${SUPER_ADMIN_PANEL_CLASS} p-4 sm:p-5`}>
      <button
        type="button"
        className="flex w-full items-start gap-3 text-left"
        aria-expanded={open}
        onClick={onToggle}
      >
        <div className="min-w-0 flex-1">{summary}</div>
        <ChevronDown
          className={`mt-1 size-5 shrink-0 text-white/45 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div id={detailId} className="mt-4 space-y-4 border-t border-white/10 pt-4">
          {children}
        </div>
      ) : null}
    </article>
  );
}

export function SuperAdminMonitorIntelligenceSection() {
  const [section, setSection] = useState<SectionId>("overview");
  const [period, setPeriod] = useState<Period>(defaultPeriod);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [organizationId, setOrganizationId] = useState("");
  const [monitorId, setMonitorId] = useState("");
  const [retailer, setRetailer] = useState("");
  const [rating, setRating] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [accounts, setAccounts] = useState<{ rows: AccountRow[]; total: number; pageCount: number } | null>(null);
  const [monitors, setMonitors] = useState<{ rows: MonitorRow[]; total: number; pageCount: number } | null>(null);
  const [feedback, setFeedback] = useState<{
    rows: FeedbackRow[];
    total: number | null;
    pageCount: number | null;
    feedbackAvailable: boolean;
    message?: string;
  } | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [analysis, setAnalysis] = useState<AnalysisPayload | null>(null);

  const periodQuery = useMemo(
    () => `start=${encodeURIComponent(period.startDate)}&end=${encodeURIComponent(period.endDateExclusive)}`,
    [period],
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        if (section === "overview") {
          const payload = await getJson(`/api/super/monitor/overview?${periodQuery}`);
          if (!cancelled) setOverview(payload as unknown as OverviewPayload);
        } else if (section === "accounts") {
          const payload = await getJson(
            `/api/super/monitor/accounts?page=${page}&pageSize=25&q=${encodeURIComponent(query)}`,
          );
          if (!cancelled) {
            setAccounts({
              rows: (payload.rows as AccountRow[]) ?? [],
              total: Number(payload.total ?? 0),
              pageCount: Number(payload.pageCount ?? 1),
            });
          }
        } else if (section === "monitors") {
          const payload = await getJson(
            `/api/super/monitor/monitors?page=${page}&pageSize=25&q=${encodeURIComponent(query)}&organizationId=${encodeURIComponent(organizationId)}&retailer=${encodeURIComponent(retailer)}`,
          );
          if (!cancelled) {
            setMonitors({
              rows: (payload.rows as MonitorRow[]) ?? [],
              total: Number(payload.total ?? 0),
              pageCount: Number(payload.pageCount ?? 1),
            });
          }
        } else {
          const payload = await getJson(
            `/api/super/monitor/feedback?${periodQuery}&page=${page}&pageSize=25&q=${encodeURIComponent(query)}&organizationId=${encodeURIComponent(organizationId)}&monitorId=${encodeURIComponent(monitorId)}&retailer=${encodeURIComponent(retailer)}&rating=${encodeURIComponent(rating)}`,
          );
          if (!cancelled) {
            setFeedback({
              rows: (payload.rows as FeedbackRow[]) ?? [],
              total: payload.total == null ? null : Number(payload.total),
              pageCount: payload.pageCount == null ? null : Number(payload.pageCount),
              feedbackAvailable: payload.feedbackAvailable !== false,
              message: typeof payload.message === "string" ? payload.message : undefined,
            });
          }
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Monitor Intelligence could not be loaded.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [section, periodQuery, page, query, organizationId, monitorId, retailer, rating]);

  async function inspectAnalysis(jobId: string) {
    setError(null);
    try {
      const payload = await getJson(`/api/super/monitor/analyses/${jobId}`);
      setAnalysis(payload as unknown as AnalysisPayload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The analysis could not be loaded.");
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds((current) => ({ ...current, [id]: !current[id] }));
  }

  return (
    <section className="space-y-6" data-super-monitor-intelligence>
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--athena-orange)]">
          Monitor Intelligence
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight">Customer Monitor adoption and feedback</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-white/50">
          Read-only cross-account view of configured Monitors, analysis activity, and customer feedback.
          This domain does not open a customer workspace or execute an analysis.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={
              item.id === section
                ? "rounded-full border border-[var(--athena-orange)] bg-[var(--athena-orange)]/15 px-4 py-2 text-sm font-semibold"
                : SUPER_ADMIN_SECONDARY_BUTTON_CLASS
            }
            onClick={() => {
              setSection(item.id);
              setPage(1);
              setExpandedIds({});
              setAnalysis(null);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {section === "overview" || section === "feedback" ? (
        <div className={`${SUPER_ADMIN_PANEL_CLASS} space-y-3`}>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm text-white/70">
              From (UTC)
              <input
                className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                type="date"
                value={period.startDate}
                onChange={(event) => {
                  setPeriod((current) => ({ ...current, startDate: event.target.value }));
                  setPage(1);
                }}
              />
            </label>
            <label className="text-sm text-white/70">
              To (UTC, exclusive)
              <input
                className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                type="date"
                value={period.endDateExclusive}
                onChange={(event) => {
                  setPeriod((current) => ({ ...current, endDateExclusive: event.target.value }));
                  setPage(1);
                }}
              />
            </label>
          </div>
          <p className="text-xs leading-5 text-white/45">
            The reporting window includes activity from 00:00 UTC on the From date and excludes activity
            from 00:00 UTC on the To date.
          </p>
        </div>
      ) : null}

      {section !== "overview" ? (
        <div className={`${SUPER_ADMIN_PANEL_CLASS} grid gap-4 md:grid-cols-2 xl:grid-cols-4`}>
          <label className="text-sm text-white/70">
            Search
            <input
              className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            <span className="mt-1 block text-xs text-white/40">Matches names and identifiers.</span>
          </label>
          {section !== "accounts" ? (
            <label className="text-sm text-white/70">
              Organization identifier
              <input
                className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                value={organizationId}
                onChange={(event) => {
                  setOrganizationId(event.target.value);
                  setPage(1);
                }}
              />
              <span className="mt-1 block text-xs text-white/40">Enter the exact organization UUID.</span>
            </label>
          ) : null}
          {section === "feedback" ? (
            <>
              <label className="text-sm text-white/70">
                Monitor identifier
                <input
                  className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                  value={monitorId}
                  onChange={(event) => {
                    setMonitorId(event.target.value);
                    setPage(1);
                  }}
                />
                <span className="mt-1 block text-xs text-white/40">Enter the exact Monitor UUID.</span>
              </label>
              <label className="text-sm text-white/70">
                Rating
                <select
                  className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                  value={rating}
                  onChange={(event) => {
                    setRating(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All ratings</option>
                  <option value="useful">Useful</option>
                  <option value="not_quite">Not quite</option>
                </select>
              </label>
            </>
          ) : null}
          {section === "monitors" || section === "feedback" ? (
            <label className="text-sm text-white/70">
              Retailer
              <input
                className={`${SUPER_ADMIN_INPUT_CLASS} mt-1`}
                value={retailer}
                onChange={(event) => {
                  setRetailer(event.target.value);
                  setPage(1);
                }}
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="text-sm text-red-200">{error}</p> : null}
      {loading ? <p className="text-sm text-white/50">Loading Monitor Intelligence.</p> : null}

      {section === "overview" && overview ? (
        <div className="space-y-6">
          <section className={SUPER_ADMIN_PANEL_CLASS}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">Current inventory</p>
            <h3 className="mt-2 text-lg font-semibold">Configured Monitor adoption</h3>
            <p className="mt-2 text-sm text-white/50">
              Current inventory counts. These figures are not limited to the selected reporting window.
            </p>
            <dl className="mt-4 grid gap-3 md:grid-cols-3">
              <Metric
                label="Organizations with Monitors"
                value={overview.adoption.organizationsWithMonitors}
                detail="Organizations with at least one configured Monitor"
              />
              <Metric
                label="Configured Monitors"
                value={overview.adoption.configuredMonitors}
                detail="Total configured Monitors in the current inventory"
              />
              <Metric
                label="Awaiting first completed analysis"
                value={overview.adoption.organizationsWithMonitorsButNoCompletedAnalysis}
                detail="Organizations with configured Monitors but no completed analysis"
              />
            </dl>
          </section>
          <section className={SUPER_ADMIN_PANEL_CLASS}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">Selected period</p>
            <h3 className="mt-2 text-lg font-semibold">Analysis activity</h3>
            <p className="mt-2 text-sm text-white/50">
              Counted from {overview.timestampAuthority.analysisActivity}. UTC inclusive start and exclusive end.
            </p>
            {overview.timestampAuthority.missingCompletedAtNote ? (
              <p className="mt-2 text-sm text-amber-100">{overview.timestampAuthority.missingCompletedAtNote}</p>
            ) : null}
            <dl className="mt-4 grid gap-3 md:grid-cols-3">
              <Metric
                label="Organizations with activity"
                value={overview.adoption.organizationsWithAnalysisActivity}
                detail="Organizations with analysis activity during the selected period"
              />
              <Metric label="Completed" value={overview.analysis.completed} detail="Completed analyses" tone="success" />
              <Metric label="Partial" value={overview.analysis.partial} detail="Partial analyses" tone="warning" />
              <Metric label="Failed" value={overview.analysis.failed} detail="Failed analyses" tone="danger" />
              <Metric label="Blocked" value={overview.analysis.blocked} detail="Blocked analyses" tone="warning" />
              <Metric label="Cancelled" value={overview.analysis.cancelled} detail="Cancelled analyses" />
            </dl>
          </section>
          <section className={SUPER_ADMIN_PANEL_CLASS}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">Selected period</p>
            <h3 className="mt-2 text-lg font-semibold">Customer feedback</h3>
            {overview.feedback.available ? (
              <>
                <p className="mt-2 text-sm text-white/50">{overview.feedback.semantics}</p>
                <dl className="mt-4 grid gap-3 md:grid-cols-3">
                  <Metric label="Feedback" value={overview.feedback.feedbackCount} detail="Feedback count" />
                  <Metric label="Useful" value={overview.feedback.usefulCount} detail="Useful count" />
                  <Metric label="Not quite" value={overview.feedback.notQuiteCount} detail="Not quite count" />
                  <Metric
                    label="Positive"
                    value={formatSuperAdminMonitorPercent(
                      overview.feedback.positivePercentage,
                      overview.feedback.emptyLabel,
                    )}
                    detail="Positive feedback percentage"
                  />
                  <Metric
                    label="Negative"
                    value={formatSuperAdminMonitorPercent(
                      overview.feedback.negativePercentage,
                      overview.feedback.emptyLabel,
                    )}
                    detail="Negative feedback percentage"
                  />
                  <ParticipationMetric participation={overview.feedback.participation} />
                </dl>
                <p className="mt-3 text-sm text-white/50">{overview.feedback.participation.label}</p>
              </>
            ) : (
              <p className="mt-3 text-sm text-amber-100">{overview.feedback.message}</p>
            )}
          </section>
          <section className={SUPER_ADMIN_PANEL_CLASS}>
            <h3 className="text-lg font-semibold">Recent feedback</h3>
            {overview.feedback.available ? (
              overview.feedback.recent.length === 0 ? (
                <p className="mt-3 text-sm text-white/50">No feedback</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {overview.feedback.recent.map((row) => (
                    <li key={row.id} className={SUPER_ADMIN_NESTED_CARD_CLASS}>
                      <RatingMark rating={row.rating} />
                      <p className="mt-2 text-sm font-semibold text-white">{row.organizationName}</p>
                      <p className="mt-0.5 text-sm text-white/70">{row.monitorName}</p>
                      <div className="mt-2">
                        <PlainComment comment={row.comment} />
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <p className="mt-3 text-sm text-amber-100">{overview.feedback.message}</p>
            )}
          </section>
        </div>
      ) : null}

      {section === "accounts" && accounts ? (
        <div className="space-y-4">
          <p className="text-sm text-white/50">
            {formatSuperAdminMonitorCount(accounts.total, "organization", "organizations")} with at least one
            configured Monitor
          </p>
          <ul className="space-y-3">
            {accounts.rows.map((row) => {
              const open = Boolean(expandedIds[row.organizationId]);
              return (
                <li key={row.organizationId}>
                  <ExpandableCard
                    open={open}
                    onToggle={() => toggleExpanded(row.organizationId)}
                    detailId={`super-monitor-account-${row.organizationId}`}
                    summary={
                      <>
                        <p className="text-lg font-semibold tracking-tight text-white">{row.organizationName}</p>
                        <p className="mt-1 text-sm text-white/70">{row.ownerEmail ?? "Owner unavailable"}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <PlanBadge plan={row.athenaPlan} />
                          <AccessBadge status={row.ownerAccessStatus} />
                          <span className="text-xs text-white/50">
                            {formatSuperAdminMonitorCount(row.configuredMonitorCount, "Monitor", "Monitors")}
                          </span>
                          <span className="text-xs text-white/50">
                            Latest analysis {formatSuperAdminMonitorUtcDateTime(row.latestAnalysisAt, "None")}
                          </span>
                          <span className="text-xs text-white/50">
                            Feedback{" "}
                            {row.feedbackAvailable
                              ? row.feedbackCount
                              : "Unavailable until the feedback migration is applied"}
                          </span>
                        </div>
                      </>
                    }
                  >
                    <div data-super-monitor-account-detail>
                      <p className="text-sm text-white/50">
                        Associated users are listed separately from Monitor creators. The organization owner is not
                        treated as the Monitor creator.
                      </p>
                      <dl className="mt-3 grid gap-3 text-sm text-white/70 md:grid-cols-2">
                        <div>Created {formatSuperAdminMonitorUtcDateTime(row.organizationCreatedAt)}</div>
                        <div>First Monitor {formatSuperAdminMonitorUtcDateTime(row.firstMonitorCreatedAt)}</div>
                        <div>
                          Completed analyses {row.completedAnalysisCount} · Partial analyses {row.partialAnalysisCount}
                        </div>
                        <div>
                          Useful{" "}
                          {row.feedbackAvailable
                            ? row.usefulCount
                            : "Unavailable until the feedback migration is applied"}
                          {" · "}
                          Not quite{" "}
                          {row.feedbackAvailable
                            ? row.notQuiteCount
                            : "Unavailable until the feedback migration is applied"}
                        </div>
                        <div>Retailers: {joinList(row.retailers)}</div>
                        <div>Categories: {joinList(row.categories)}</div>
                      </dl>
                      <h4 className="mt-4 text-sm font-semibold text-white/80">Associated users</h4>
                      <ul className="mt-2 space-y-2 text-sm text-white/70">
                        {row.associatedUsers.map((user) => (
                          <li key={user.userId} className={SUPER_ADMIN_NESTED_CARD_CLASS}>
                            <p>{user.email ?? "Email unavailable"}</p>
                            <p className="mt-1 text-xs text-white/50">
                              {user.role} · {formatSuperAdminMonitorStatus(user.accessStatus)}
                            </p>
                            <p className="mt-1 break-all font-mono text-[11px] text-white/40">{user.userId}</p>
                          </li>
                        ))}
                      </ul>
                      <h4 className="mt-4 text-sm font-semibold text-white/80">Configured Monitors</h4>
                      <ul className="mt-2 space-y-2">
                        {row.monitors.map((monitor) => (
                          <li key={monitor.id} className={SUPER_ADMIN_NESTED_CARD_CLASS}>
                            <p className="font-semibold">{monitor.name}</p>
                            <p className="mt-1 text-sm text-white/70">Creator: {monitor.creatorLabel}</p>
                            <p className="mt-1 text-xs text-white/45">
                              Created {formatSuperAdminMonitorUtcDateTime(monitor.createdAt)}
                            </p>
                            <p className="mt-1 break-all font-mono text-[11px] text-white/40">{monitor.id}</p>
                          </li>
                        ))}
                      </ul>
                      <dl className="mt-4 grid gap-3 md:grid-cols-2">
                        <TechnicalDetail label="Organization identifier" value={row.organizationId} />
                        <TechnicalDetail label="Owner user identifier" value={row.ownerUserId ?? "Unavailable"} />
                      </dl>
                    </div>
                  </ExpandableCard>
                </li>
              );
            })}
          </ul>
          <Pager page={page} pageCount={accounts.pageCount} onPage={setPage} />
        </div>
      ) : null}

      {section === "monitors" && monitors ? (
        <div className="space-y-4">
          <p className="text-sm text-white/50">
            {formatSuperAdminMonitorCount(monitors.total, "configured Monitor", "configured Monitors")}
          </p>
          <ul className="space-y-3">
            {monitors.rows.map((row) => {
              const open = Boolean(expandedIds[row.id]);
              return (
                <li key={row.id}>
                  <ExpandableCard
                    open={open}
                    onToggle={() => toggleExpanded(row.id)}
                    summary={
                      <>
                        <p className="text-base font-semibold tracking-tight text-white">{row.name}</p>
                        <p className="mt-1 text-sm text-white/70">{row.organizationName}</p>
                        <p className="mt-2 text-xs leading-5 text-white/50">
                          Retailers: {joinList(row.retailers)}
                        </p>
                        <p className="mt-0.5 text-xs leading-5 text-white/50">
                          Categories: {joinList(row.categories)}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <AnalysisStatusBadge status={row.latestAnalysisStatus} neverAnalyzed={row.neverAnalyzed} />
                          <span className="text-xs text-white/50">
                            {formatSuperAdminMonitorCount(row.analysisCount, "analysis", "analyses")}
                          </span>
                          <span className="text-xs text-white/50">
                            Feedback{" "}
                            {row.feedbackCount == null
                              ? "Unavailable until the feedback migration is applied"
                              : row.feedbackCount}
                          </span>
                        </div>
                      </>
                    }
                  >
                    <dl className="grid gap-3 text-sm text-white/70 md:grid-cols-2">
                      <div>Recorded creator: {row.creatorLabel}</div>
                      <div>Created {formatSuperAdminMonitorUtcDateTime(row.createdAt)}</div>
                      <div>Intelligence capability: {formatSuperAdminMonitorCapability(row.capability)}</div>
                      <div>
                        Latest analysis date{" "}
                        {row.neverAnalyzed
                          ? "Never analyzed"
                          : formatSuperAdminMonitorUtcDateTime(row.latestAnalysisAt, "timestamp unavailable")}
                      </div>
                    </dl>
                    <dl className="grid gap-3 md:grid-cols-2">
                      <TechnicalDetail label="Monitor identifier" value={row.id} />
                      <TechnicalDetail label="Organization identifier" value={row.organizationId} />
                    </dl>
                  </ExpandableCard>
                </li>
              );
            })}
          </ul>
          <Pager page={page} pageCount={monitors.pageCount} onPage={setPage} />
        </div>
      ) : null}

      {section === "feedback" && feedback ? (
        <div className="space-y-4">
          {feedback.feedbackAvailable ? (
            <>
              <p className="text-sm text-white/50">
                {formatSuperAdminMonitorCount(feedback.total ?? 0, "feedback record", "feedback records")}
              </p>
              <ul className="space-y-3">
                {feedback.rows.map((row) => {
                  const open = Boolean(expandedIds[row.id]);
                  return (
                    <li key={row.id} className={`${SUPER_ADMIN_PANEL_CLASS} p-4 sm:p-5`}>
                      <RatingMark rating={row.rating} />
                      <div className="mt-3">
                        <PlainComment comment={row.comment} />
                      </div>
                      <p className="mt-3 text-base font-semibold text-white">{row.organizationName}</p>
                      <p className="mt-0.5 text-sm text-white/75">{row.monitorName}</p>
                      <p className="mt-2 text-xs text-white/50">
                        Author {row.authorEmail ?? row.authorUserId}
                      </p>
                      <p className="mt-1 text-xs text-white/50">
                        Analysis {formatSuperAdminMonitorStatus(row.analysisStatus)} ·{" "}
                        {formatSuperAdminMonitorUtcDateTime(row.analysisCompletedAt)}
                      </p>
                      <p className="mt-1 text-xs text-white/50">
                        Retailers: {joinList(row.retailers)} · Categories: {joinList(row.categories)}
                      </p>
                      <p className="mt-1 text-xs text-white/50">
                        Submitted {formatSuperAdminMonitorUtcDateTime(row.createdAt)} · Updated{" "}
                        {formatSuperAdminMonitorUtcDateTime(row.updatedAt)}
                      </p>
                      <button
                        type="button"
                        className="mt-3 text-xs text-white/45 underline-offset-2 hover:text-white/70 hover:underline"
                        aria-expanded={open}
                        onClick={() => toggleExpanded(row.id)}
                      >
                        {open ? "Hide supporting details" : "Show supporting details"}
                      </button>
                      {open ? (
                        <dl className="mt-3 grid gap-3 border-t border-white/10 pt-3 md:grid-cols-2">
                          <div className="text-sm text-white/70">Author {row.authorEmail ?? row.authorUserId}</div>
                          <TechnicalDetail label="Feedback identifier" value={row.id} />
                          <TechnicalDetail label="Organization identifier" value={row.organizationId} />
                          <TechnicalDetail label="Monitor identifier" value={row.monitorId} />
                          <TechnicalDetail label="Analysis identifier" value={row.jobId} />
                          <TechnicalDetail label="Author user identifier" value={row.authorUserId} />
                        </dl>
                      ) : null}
                      <button
                        type="button"
                        className={`${SUPER_ADMIN_SECONDARY_BUTTON_CLASS} mt-3`}
                        onClick={() => void inspectAnalysis(row.jobId)}
                      >
                        Inspect analysis
                      </button>
                    </li>
                  );
                })}
              </ul>
              <Pager page={page} pageCount={feedback.pageCount ?? 1} onPage={setPage} />
            </>
          ) : (
            <p className="text-sm text-amber-100">{feedback.message}</p>
          )}
        </div>
      ) : null}

      {analysis ? (
        <section className={SUPER_ADMIN_PANEL_CLASS} data-super-monitor-analysis>
          <h3 className="text-lg font-semibold">Analysis investigation</h3>
          <p className="mt-2 text-sm text-white/50">
            Read-only Super Admin view. This does not impersonate the customer or open the tenant workspace.
          </p>
          <p className="mt-4 text-base font-semibold text-white">{analysis.organizationName}</p>
          <p className="mt-0.5 text-sm text-white/75">{analysis.monitorName}</p>
          <dl className="mt-4 grid gap-2 text-sm text-white/70">
            <div>
              Status <AnalysisStatusBadge status={analysis.status} />
            </div>
            <div>Date {formatSuperAdminMonitorUtcDateTime(analysis.analysisDate)}</div>
            <div>{analysis.analysisInitiator}</div>
            <div>Retailers: {joinList(analysis.retailers)}</div>
            <div>Categories: {joinList(analysis.categories)}</div>
            <div>Persisted observations {analysis.resultCounts.persistedObservations}</div>
            <div>
              Progress {analysis.resultCounts.familiesAnalyzed} analyzed of {analysis.resultCounts.familiesDiscovered}{" "}
              discovered
            </div>
          </dl>
          <dl className="mt-4 grid gap-3 md:grid-cols-2">
            <TechnicalDetail label="Organization identifier" value={analysis.organizationId} />
            <TechnicalDetail label="Monitor identifier" value={analysis.monitorId} />
            <TechnicalDetail label="Analysis identifier" value={analysis.analysisId} />
          </dl>
          <ul className="mt-3 space-y-1 text-sm text-white/70">
            {analysis.coverage.map((source) => (
              <li key={source.retailer}>
                {source.retailer}: {formatSuperAdminMonitorStatus(source.status)} · {source.familiesAnalyzed} analyzed
              </li>
            ))}
          </ul>
          <ul className="mt-4 space-y-2">
            {analysis.preview.map((row) => (
              <li key={row.id} className={SUPER_ADMIN_NESTED_CARD_CLASS}>
                <p className="text-sm font-semibold">{row.productName ?? "Unnamed product"}</p>
                <p className="mt-1 text-xs text-white/50">
                  {row.category ?? "Uncategorized"} · {row.priceAmount ?? "—"} {row.currency ?? ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

function Metric({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string | number;
  detail?: string;
  tone?: "success" | "warning" | "danger";
}) {
  const valueClass =
    tone === "success"
      ? "text-[var(--athena-success)]"
      : tone === "warning"
        ? "text-amber-100"
        : tone === "danger"
          ? "text-red-200"
          : "text-white";
  return (
    <div className={SUPER_ADMIN_NESTED_CARD_CLASS}>
      <dt className="text-xs uppercase tracking-[0.16em] text-white/40">{label}</dt>
      <dd className={`mt-2 text-3xl font-semibold tracking-tight ${valueClass}`}>
        {value}
        {detail ? <span className="mt-2 block text-xs font-normal leading-5 tracking-normal text-white/45">{detail}</span> : null}
      </dd>
    </div>
  );
}

function ParticipationMetric({
  participation,
}: {
  participation: { numerator: number; denominator: number; rate: number | null; label: string };
}) {
  const formatted = formatSuperAdminMonitorParticipation(participation);
  return (
    <div className={SUPER_ADMIN_NESTED_CARD_CLASS}>
      <dt className="text-xs uppercase tracking-[0.16em] text-white/40">Participation</dt>
      <dd className="mt-2 text-3xl font-semibold tracking-tight text-white">
        {formatted.value}
        <span className="mt-2 block text-xs font-normal leading-5 tracking-normal text-white/45">{formatted.detail}</span>
        <span className="mt-1 block text-xs font-normal leading-5 tracking-normal text-white/40">
          Participation as of the reporting time
        </span>
      </dd>
    </div>
  );
}

function Pager({
  page,
  pageCount,
  onPage,
}: {
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={SUPER_ADMIN_SECONDARY_BUTTON_CLASS}
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <p className="text-sm text-white/50">
        Page {page} of {pageCount}
      </p>
      <button
        type="button"
        className={SUPER_ADMIN_SECONDARY_BUTTON_CLASS}
        disabled={page >= pageCount}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </div>
  );
}
