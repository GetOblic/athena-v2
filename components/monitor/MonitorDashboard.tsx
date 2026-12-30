"use client";

import { useState } from "react";
import { Layers, Network, Radar, Sparkles, type LucideIcon } from "lucide-react";

import { AthenaCollapsibleSection } from "@/components/ui/AthenaCollapsibleSection";
import { AnalysisStartingNotice } from "@/components/monitor/MonitorPendingNotice";
import { MonitorCollectionToolbar } from "@/components/monitor/MonitorCollectionToolbar";
import { ScoreIndicator } from "@/components/monitor/IntelligenceProductCard";
import { monitorPrimaryClass as primaryClass, monitorSecondaryClass as secondaryClass } from "@/components/monitor/monitorInteraction";
import {
  arrangeMonitors,
  DEFAULT_MONITOR_COLLECTION,
  monitorPresentationStatus,
  type MonitorCollectionControls,
} from "@/lib/monitor/monitorCollection";
import type { DashboardMetrics } from "@/lib/monitor/monitorDashboard";
import {
  formatOpportunityCount,
  type IntelligenceScoreDistribution,
} from "@/lib/monitor/intelligenceResult";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const TIER_COLOR = {
  exceptional: "#FF6600",
  strong: "#EAB308",
  emerging: "#94A3B8",
} as const;

export type MonitorCardView = {
  id: string;
  name: string;
  capability: string;
  retailers: string;
  scope: string;
  executionScope?: string | null;
  status: string | null;
  statusCode?: string | null;
  lastAnalysis: string | null;
  modelsAnalyzed: number | null;
  coverageLimited?: boolean;
  collectedRetailers?: string[];
  notReachedRetailers?: string[];
  detectedOpportunities?: number | null;
  scoreDistribution?: IntelligenceScoreDistribution | null;
  acquisition?: "automatic" | "companion" | null;
  sources?: ReadonlyArray<{ id: string; label: string }>;
  categories?: readonly string[];
  industries?: readonly string[];
  analyzedAt?: string | null;
  createdAt?: string | null;
};

function monogram(name: string): string {
  const parts = name.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toLocaleUpperCase())
    .join("");
}

function ScoreDistributionBar({
  distribution,
  label,
  tall = false,
}: {
  distribution: IntelligenceScoreDistribution;
  label: string;
  tall?: boolean;
}) {
  const total = distribution.exceptional + distribution.strong + distribution.emerging;
  const parts = [
    { key: "exceptional" as const, value: distribution.exceptional },
    { key: "strong" as const, value: distribution.strong },
    { key: "emerging" as const, value: distribution.emerging },
  ];
  return (
    <div
      className={`flex overflow-hidden rounded-full bg-white/10 ${tall ? "h-3" : "h-2"}`}
      data-score-bar
      role="img"
      aria-label={label}
    >
      {total === 0
        ? null
        : parts.map((part) =>
            part.value > 0 ? (
              <span
                key={part.key}
                data-score-segment={part.key}
                className="h-full"
                style={{ width: `${(part.value / total) * 100}%`, backgroundColor: TIER_COLOR[part.key] }}
              />
            ) : null,
          )}
    </div>
  );
}

function MetricCard({
  metric,
  label,
  value,
  icon: Icon,
}: {
  metric: string;
  label: string;
  value: string;
  icon: LucideIcon;
}) {
  return (
    <article
      data-metric={metric}
      className="flex h-full min-h-[148px] flex-col justify-between rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-5"
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#ff6600]/25 bg-[#ff6600]/10 text-[#ff6600]">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="mt-6">
        <p className="text-4xl font-semibold tracking-tight text-white tabular-nums">{value}</p>
        <p className="mt-2 text-sm font-medium text-white/70">{label}</p>
      </div>
    </article>
  );
}

export function MonitorDashboard({
  copy,
  loaded,
  metrics,
  detectedOpportunities = null,
  distribution = null,
  overlappingFamilies = 0,
  cards,
  onCreate,
  onOpenNetwork,
  onRequestSource,
  onView,
  onRun,
  onEdit,
  launchingMonitorId = null,
  startingMonitorId = null,
  locale = "en",
  collection,
  onCollectionChange,
  modelsReady = true,
  retrievalFailed = false,
}: {
  copy: TenantMessages["monitor"];
  loaded: boolean;
  metrics: DashboardMetrics | null;
  detectedOpportunities?: number | null;
  distribution?: IntelligenceScoreDistribution | null;
  overlappingFamilies?: number;
  cards: MonitorCardView[];
  onCreate: () => void;
  onOpenNetwork: () => void;
  onRequestSource: () => void;
  onView: (monitorId: string) => void;
  onRun: (monitorId: string) => void;
  onEdit: (monitorId: string) => void;
  launchingMonitorId?: string | null;
  /** Prominent starting notice. Omitted once the live task window is visible. */
  startingMonitorId?: string | null;
  locale?: string;
  collection?: MonitorCollectionControls;
  onCollectionChange?: (next: MonitorCollectionControls) => void;
  /** False while job totals are still loading. An empty job list is not a resolved zero. */
  modelsReady?: boolean;
  /** The inventory request failed before any monitors were available. */
  retrievalFailed?: boolean;
}) {
  const [storedCollection, setStoredCollection] = useState(DEFAULT_MONITOR_COLLECTION);
  const controls = collection ?? storedCollection;
  const changeCollection = (next: MonitorCollectionControls) => {
    if (onCollectionChange) onCollectionChange(next);
    else setStoredCollection(next);
  };
  const visible = arrangeMonitors(cards, controls);
  const intelligence = copy.intelligence;
  const view = intelligence.resultsView;
  const metricValue = (value: number | null | undefined) => (value == null ? "—" : String(value));
  const distributionLabel = (value: IntelligenceScoreDistribution) =>
    `${value.exceptional} ${view.classExceptional}. ${value.strong} ${view.classStrong}. ${value.emerging} ${view.classEmerging}.`;
  return (
    <div data-monitor-dashboard className="space-y-6">
      <AthenaCollapsibleSection
        title={copy.howMonitor.title}
        defaultOpen={false}
        showToggleLabel
        toggleLabels={{ expand: copy.howMonitor.expand, collapse: copy.howMonitor.collapse }}
        className="!rounded-[28px]"
      >
        <div className="space-y-4 text-sm leading-6 text-white/75" data-how-monitor-works>
          <div>
            <h3 className="font-semibold text-white">{copy.howMonitor.yourMonitorTitle}</h3>
            <p className="mt-1">{copy.howMonitor.yourMonitorBody}</p>
          </div>
          <div>
            <h3 className="font-semibold text-white">{copy.howMonitor.weeklyTitle}</h3>
            <p className="mt-1">{copy.howMonitor.weeklyBody}</p>
          </div>
          <div>
            <h3 className="font-semibold text-white">{copy.howMonitor.analysisTitle}</h3>
            <p className="mt-1">{copy.howMonitor.analysisBody}</p>
          </div>
          <div>
            <h3 className="font-semibold text-white">{copy.howMonitor.distinctionTitle}</h3>
            <p className="mt-1">{copy.howMonitor.distinctionBody}</p>
            <p className="mt-2">{copy.howMonitor.evidenceNote}</p>
          </div>
        </div>
      </AthenaCollapsibleSection>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-executive-kpis>
        <MetricCard metric="monitors" label={intelligence.metrics.monitors} value={metricValue(loaded ? metrics?.configuredMonitors ?? null : null)} icon={Radar} />
        <MetricCard metric="models" label={intelligence.metrics.models} value={metricValue(loaded && modelsReady ? metrics?.modelsAnalyzed ?? null : null)} icon={Layers} />
        <MetricCard metric="opportunities" label={intelligence.detectedOpportunities} value={metricValue(loaded ? detectedOpportunities : null)} icon={Sparkles} />
        <MetricCard metric="sources" label={intelligence.metrics.sources} value={metricValue(loaded ? metrics?.distinctSources ?? null : null)} icon={Network} />
      </section>
      {!loaded && retrievalFailed ? (
        <section
          data-monitor-retrieval-failed
          className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] px-6 py-10"
          role="alert"
        >
          <h2 className="text-xl font-semibold text-white">{copy.errors.generic}</h2>
        </section>
      ) : null}
      {!loaded && !retrievalFailed ? (
        <section
          data-monitor-loading
          className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5 sm:p-6"
          aria-busy="true"
        >
          <div className="flex items-center gap-3">
            <span
              className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600] motion-reduce:animate-none"
              data-monitor-loading-indicator
              aria-hidden="true"
            />
            <h2 className="text-xl font-semibold tracking-tight text-white">{intelligence.loadingHeading}</h2>
          </div>
          <p className="mt-2 text-sm leading-6 text-white/65">{intelligence.loadingSupport}</p>
          <ul className="mt-6 grid grid-cols-1 gap-4 min-[1100px]:grid-cols-2" aria-hidden="true">
            {[0, 1].map((item) => (
              <li
                key={item}
                data-monitor-skeleton
                className="h-40 animate-pulse rounded-[28px] border border-white/10 bg-white/[0.04] motion-reduce:animate-none"
              />
            ))}
          </ul>
        </section>
      ) : null}
      {loaded && cards.length > 0 ? (
        <section
          data-intelligence-overview
          className="rounded-[28px] border border-white/10 border-l-[#ff6600] bg-[var(--athena-card)] p-5 sm:p-6"
          style={{ borderLeftWidth: 3 }}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-2xl">
              <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{intelligence.overviewTitle}</h2>
              <p className="mt-2 text-sm leading-6 text-white/65">{intelligence.overviewBody}</p>
            </div>
            {distribution ? (
              <p className="text-sm font-medium text-white/80" data-overview-total={distribution.exceptional + distribution.strong + distribution.emerging}>
                {formatOpportunityCount(
                  distribution.exceptional + distribution.strong + distribution.emerging,
                  view.opportunityCountOne,
                  view.opportunityCount,
                )}
              </p>
            ) : null}
          </div>
          {distribution ? (
            <>
              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3" data-score-distribution>
                <ScoreIndicator
                  score={5}
                  maximum={5}
                  classification={view.classExceptional}
                  label={formatOpportunityCount(distribution.exceptional, view.opportunityCountOne, view.opportunityCount)}
                />
                <ScoreIndicator
                  score={4}
                  maximum={5}
                  classification={view.classStrong}
                  label={formatOpportunityCount(distribution.strong, view.opportunityCountOne, view.opportunityCount)}
                />
                <ScoreIndicator
                  score={3}
                  maximum={5}
                  classification={view.classEmerging}
                  label={formatOpportunityCount(distribution.emerging, view.opportunityCountOne, view.opportunityCount)}
                />
              </div>
              <div className="mt-6 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/65">{intelligence.distributionLabel}</p>
                <ScoreDistributionBar distribution={distribution} label={distributionLabel(distribution)} tall />
                <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/75">
                  {(
                    [
                      ["exceptional", distribution.exceptional, view.classExceptional],
                      ["strong", distribution.strong, view.classStrong],
                      ["emerging", distribution.emerging, view.classEmerging],
                    ] as const
                  ).map(([key, count, label]) => (
                    <li key={key} className="inline-flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: TIER_COLOR[key] }} aria-hidden="true" />
                      <span>
                        {label} <span className="font-semibold text-white tabular-nums">{count}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {overlappingFamilies > 0 ? (
                <p className="mt-4 text-sm text-white/60" data-overlapping-families={overlappingFamilies}>
                  {interpolateTenantMessage(intelligence.overlapNote, { count: overlappingFamilies })}
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-5 text-sm leading-6 text-white/60">{intelligence.overviewPending}</p>
          )}
        </section>
      ) : null}
      {loaded && cards.length === 0 ? (
        <section data-monitor-empty className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] px-6 py-12 text-center sm:px-10">
          <h2 className="text-2xl font-semibold text-white">{intelligence.emptyTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-white/65">{intelligence.emptyBody}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" className={primaryClass} onClick={onCreate}>
              {intelligence.newMonitor}
            </button>
            <button type="button" className={secondaryClass} onClick={onOpenNetwork}>
              {intelligence.discoverNetwork}
            </button>
          </div>
        </section>
      ) : null}
      {loaded && cards.length > 0 ? (
        <>
          <MonitorCollectionToolbar
            copy={copy}
            locale={locale}
            cards={cards}
            shown={visible.length}
            controls={controls}
            onChange={changeCollection}
            onReset={() => changeCollection(DEFAULT_MONITOR_COLLECTION)}
          />
          {visible.length === 0 ? (
            <section data-monitor-empty-results className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] px-6 py-12 text-center" role="status">
              <h3 className="text-xl font-semibold text-white">{intelligence.collection.emptyTitle}</h3>
              <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-white/65">{intelligence.collection.emptyBody}</p>
              <button type="button" className={`${secondaryClass} mt-6`} data-monitor-empty-reset onClick={() => changeCollection(DEFAULT_MONITOR_COLLECTION)}>
                {intelligence.collection.reset}
              </button>
            </section>
          ) : (
        <ul id="monitor-card-grid" className="grid grid-cols-1 gap-4 min-[1100px]:grid-cols-2">
          {visible.map((card) => {
            const executionDiffers = Boolean(card.executionScope && card.executionScope !== card.scope);
            const tone =
              card.statusCode === "completed"
                ? "bg-emerald-400"
                : card.statusCode === "partial"
                  ? "bg-amber-300"
                  : card.statusCode === "failed" || card.statusCode === "blocked"
                    ? "bg-rose-400"
                    : card.statusCode === "queued" || card.statusCode === "processing"
                      ? "bg-[#ff6600]"
                      : "bg-white/40";
            const acquisition =
              card.acquisition === "companion"
                ? intelligence.companionAnalysis
                : card.acquisition === "automatic"
                  ? intelligence.automatic
                  : null;
            const tiers = card.scoreDistribution;
            return (
              <li key={card.id} className="min-w-0">
                <article data-monitor-card={card.id} data-presentation-status={monitorPresentationStatus(card)} className="flex h-full flex-col gap-4 rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5">
                  <header className="flex items-start gap-3">
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#ff6600]/30 bg-[#ff6600]/10 text-sm font-semibold tracking-wide text-white"
                      aria-hidden="true"
                      data-retailer-monogram
                    >
                      {monogram(card.retailers)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#ff6600]">{card.capability}</p>
                      <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">{card.retailers}</h2>
                      <p className="text-sm font-medium text-white/70">{card.name}</p>
                    </div>
                    <p className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs text-white/80">
                      <span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />
                      <span>{card.status ?? intelligence.notAnalyzed}</span>
                    </p>
                  </header>
                  <div className="space-y-1 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-5">
                    <p data-configured-scope={card.scope}>
                      <span className="text-white/65">{intelligence.configuredScope} </span>
                      <span className="text-white/85">{card.scope || "—"}</span>
                    </p>
                    {executionDiffers ? (
                      <p data-execution-scope={card.executionScope}>
                        <span className="text-white/65">{intelligence.lastExecutionScope} </span>
                        <span className="text-white/80">{card.executionScope}</span>
                      </p>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-white/10 px-4 py-3">
                      <p className="text-3xl font-semibold tracking-tight text-white tabular-nums">{card.modelsAnalyzed == null ? "—" : String(card.modelsAnalyzed)}</p>
                      <p className="mt-1 text-xs text-white/70">{intelligence.modelsAnalyzed}</p>
                      {card.modelsAnalyzed == null ? (
                        <p className="mt-1 text-[11px] leading-4 text-white/50" data-models-analyzed-unavailable>
                          {intelligence.modelsAnalyzedUnavailableNoAnalysis}
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-2xl border border-white/10 px-4 py-3">
                      <p className="text-3xl font-semibold tracking-tight text-white tabular-nums" data-detected-opportunities={card.detectedOpportunities ?? ""}>
                        {card.detectedOpportunities == null ? "—" : String(card.detectedOpportunities)}
                      </p>
                      <p className="mt-1 text-xs text-white/70">{intelligence.detectedOpportunities}</p>
                    </div>
                  </div>
                  {card.coverageLimited ? (
                    <p className="text-xs leading-5 text-amber-100" data-limited-coverage>
                      {intelligence.limitedCoverage}. {intelligence.notComprehensiveAnalysis}
                      {card.collectedRetailers && card.collectedRetailers.length > 0
                        ? ` ${interpolateTenantMessage(intelligence.collectedRetailers, { retailers: card.collectedRetailers.join(", ") })}`
                        : ""}
                      {card.notReachedRetailers && card.notReachedRetailers.length > 0
                        ? ` ${interpolateTenantMessage(intelligence.notReachedRetailers, { retailers: card.notReachedRetailers.join(", ") })}`
                        : ""}
                    </p>
                  ) : null}
                  <div data-monitor-score-distribution={card.id}>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ["exceptional", tiers?.exceptional, view.classExceptional],
                          ["strong", tiers?.strong, view.classStrong],
                          ["emerging", tiers?.emerging, view.classEmerging],
                        ] as const
                      ).map(([key, count, label]) => (
                        <div key={key}>
                          <p className="text-lg font-semibold text-white tabular-nums" data-tier-count={count ?? ""}>
                            <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ backgroundColor: TIER_COLOR[key] }} aria-hidden="true" />
                            {count == null ? "—" : String(count)}
                          </p>
                          <p className="mt-1 text-[11px] leading-4 text-white/70">{label}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3">
                      <ScoreDistributionBar
                        distribution={tiers ?? { exceptional: 0, strong: 0, emerging: 0 }}
                        label={tiers ? distributionLabel(tiers) : intelligence.distributionLabel}
                      />
                    </div>
                  </div>
                  <p className="text-xs leading-5 text-white/70">
                    {intelligence.lastAnalysis}: {card.lastAnalysis ?? intelligence.notAnalyzed}
                    {acquisition ? <span data-acquisition={card.acquisition}> · {acquisition}</span> : null}
                  </p>
                  {card.acquisition === "automatic" ? (
                    <p className="text-xs leading-5 text-white/55" data-automatic-method-note>
                      {intelligence.automaticMethodNote}
                    </p>
                  ) : null}
                  <div className="mt-auto flex flex-col gap-2">
                    <MonitorCardActions
                      copy={copy}
                      card={card}
                      launching={launchingMonitorId === card.id}
                      starting={startingMonitorId === card.id}
                      onView={() => onView(card.id)}
                      onRun={() => onRun(card.id)}
                      onEdit={() => onEdit(card.id)}
                    />
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
          )}
        </>
      ) : null}
      <section
        data-intelligence-network-section
        className="rounded-[28px] border border-[#ff6600]/30 bg-[linear-gradient(180deg,rgba(255,102,0,0.12),rgba(19,19,26,0.4))] p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-xl font-semibold tracking-tight text-white">{intelligence.expandNetwork}</h2>
            <p className="mt-2 text-sm leading-6 text-white/70">{intelligence.networkBody}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryClass} onClick={onOpenNetwork}>
              {intelligence.discoverNetwork}
            </button>
            <button type="button" className={secondaryClass} onClick={onRequestSource}>
              {intelligence.requestAction}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function MonitorCardActions({
  copy,
  card,
  launching,
  starting,
  onView,
  onRun,
  onEdit,
}: {
  copy: TenantMessages["monitor"];
  card: MonitorCardView;
  launching: boolean;
  starting: boolean;
  onView: () => void;
  onRun: () => void;
  onEdit: () => void;
}) {
  const intelligence = copy.intelligence;
  const running = card.statusCode === "queued" || card.statusCode === "processing" || launching;
  const hasIntelligence =
    card.modelsAnalyzed != null || card.detectedOpportunities != null || card.statusCode === "completed" || card.statusCode === "partial";
  const runIsPrimary = !hasIntelligence && !running;
  const runLabel = starting ? copy.tasks.startingAnalysis : running ? copy.tasks.alreadyRunning : intelligence.run;
  const runState = starting ? "starting" : running ? "active" : "ready";
  return (
    <>
      {starting ? <AnalysisStartingNotice copy={copy} /> : null}
      {runIsPrimary ? (
        <button
          type="button"
          className={`${primaryClass} w-full`}
          data-primary-action="run"
          data-run-state={runState}
          disabled={launching || starting}
          aria-busy={launching || starting}
          onClick={onRun}
        >
          {runLabel}
        </button>
      ) : (
        <button type="button" className={`${primaryClass} w-full`} data-primary-action="view" onClick={onView}>
          {intelligence.view}
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {runIsPrimary ? (
          <button type="button" className={secondaryClass} data-run-state="ready" onClick={onView}>
            {intelligence.view}
          </button>
        ) : (
          <button
            type="button"
            className={secondaryClass}
            data-run-state={runState}
            disabled={launching || starting || card.statusCode === "queued" || card.statusCode === "processing"}
            aria-busy={launching || starting}
            onClick={onRun}
          >
            {runLabel}
          </button>
        )}
        <button type="button" className={secondaryClass} onClick={onEdit}>
          {intelligence.edit}
        </button>
      </div>
    </>
  );
}
