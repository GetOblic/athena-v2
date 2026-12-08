"use client";

import { BESTSELLER_SCORE_COLOR, IntelligenceProductCard, ScoreIndicator } from "@/components/monitor/IntelligenceProductCard";
import { IntelligenceLoadingPanel } from "@/components/monitor/MonitorPendingNotice";
import { humanCategoryLabel, type ResultsScopeDescription } from "@/lib/monitor/monitorDashboard";
import { CUSTOMER_RESULT_HISTORY_FILTERS } from "@/lib/monitor/historicalIntelligence";
import {
  formatOpportunityCount,
  type CustomerIntelligenceResult,
  type ExactScoreTier,
  type IntelligenceLevel,
  type IntelligenceResultCategory,
  type IntelligenceResultSort,
  type IntelligenceResultSource,
  type IntelligenceScoreDistribution,
} from "@/lib/monitor/intelligenceResult";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { monitorFieldClass, monitorFocus, monitorMotion, monitorSecondaryClass as secondaryClass } from "@/components/monitor/monitorInteraction";

const fieldClass = `mt-1 ${monitorFieldClass}`;

const SCORE_TIERS: readonly ExactScoreTier[] = [5, 4, 3];

export function IntelligenceResults({
  copy,
  locale,
  loading,
  results,
  total,
  page,
  pageCount,
  level,
  sort,
  website,
  category,
  maxPrice,
  change,
  exactScore,
  distribution,
  filterSources,
  filterCategories,
  scope,
  onLevel,
  onSort,
  onWebsite,
  onCategory,
  onMaxPrice,
  onChange,
  onExactScore,
  onApply,
  onReset,
  onPage,
  historicalComparisonAvailable = false,
  monitors = [],
  selectedMonitorId = null,
  selection = "ready",
  onMonitor,
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  loading: boolean;
  results: CustomerIntelligenceResult[];
  total: number;
  page: number;
  pageCount: number;
  level: IntelligenceLevel;
  sort: IntelligenceResultSort;
  website: string;
  category: string;
  maxPrice: string;
  change: string;
  exactScore: ExactScoreTier | null;
  distribution: IntelligenceScoreDistribution;
  filterSources: readonly IntelligenceResultSource[];
  filterCategories: readonly IntelligenceResultCategory[];
  scope: ResultsScopeDescription;
  onLevel: (level: IntelligenceLevel) => void;
  onSort: (sort: IntelligenceResultSort) => void;
  onWebsite: (value: string) => void;
  onCategory: (value: string) => void;
  onMaxPrice: (value: string) => void;
  onChange: (value: string) => void;
  onExactScore: (score: ExactScoreTier | null) => void;
  onApply: () => void;
  onReset: () => void;
  onPage: (page: number) => void;
  historicalComparisonAvailable?: boolean;
  monitors?: readonly { id: string; name: string }[];
  selectedMonitorId?: string | null;
  selection?: "unselected" | "unanalyzed" | "ready";
  onMonitor?: (monitorId: string) => void;
}) {
  const view = copy.intelligence.resultsView;
  const executionLabel = scope.execution === "historical" ? view.scopeHistorical : scope.execution === "latest" ? view.scopeLatest : "";
  const categoryOptions = filterCategories
    .filter((item) => !website || item.sourceId === website)
    .map((item) => ({ ...item, label: humanCategoryLabel(item.value) }))
    .filter((item) => item.label.length > 0)
    .sort((left, right) => left.label.localeCompare(right.label, locale) || left.value.localeCompare(right.value));
  const tierCopy: Record<ExactScoreTier, { classification: string; count: number }> = {
    5: { classification: view.classExceptional, count: distribution.exceptional },
    4: { classification: view.classStrong, count: distribution.strong },
    3: { classification: view.classEmerging, count: distribution.emerging },
  };
  const monitorSelector = onMonitor ? (
    <label className="mb-4 block max-w-md text-sm font-medium text-white/75">
      {view.monitorSelector}
      <select
        className={fieldClass}
        data-results-monitor-selector
        aria-label={view.monitorSelector}
        value={selectedMonitorId ?? ""}
        onChange={(event) => onMonitor(event.target.value)}
      >
        <option value="">{view.noSelectionTitle}</option>
        {monitors.map((monitor) => (
          <option key={monitor.id} value={monitor.id}>
            {monitor.name}
          </option>
        ))}
      </select>
    </label>
  ) : null;
  if (selection === "unanalyzed" && loading) {
    return (
      <section data-intelligence-results data-results-selection="loading" aria-busy="true">
        {monitorSelector}
        <IntelligenceLoadingPanel copy={copy} />
      </section>
    );
  }
  if (selection !== "ready") {
    const unanalyzed = selection === "unanalyzed";
    return (
      <section data-intelligence-results data-results-selection={selection} aria-busy={loading}>
        {monitorSelector}
        <div className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-6">
          <h3 className="text-lg font-semibold text-white">{unanalyzed ? view.unanalyzedTitle : view.noSelectionTitle}</h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">
            {unanalyzed ? view.unanalyzedBody : view.noSelectionBody}
          </p>
        </div>
      </section>
    );
  }
  if (loading && results.length === 0) {
    return (
      <section data-intelligence-results data-results-selection="loading" aria-busy="true">
        {monitorSelector}
        <IntelligenceLoadingPanel copy={copy} />
      </section>
    );
  }
  return (
    <section data-intelligence-results data-results-selection="ready" aria-busy={loading}>
      {monitorSelector}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          {scope.monitorName ? (
            <p className="text-sm font-medium text-[#ff6600]" data-results-monitor>
              {scope.monitorName}
            </p>
          ) : null}
          <h2 className="text-2xl font-semibold tracking-tight text-white">{view.heading}</h2>
          {executionLabel ? (
            <p className="mt-1 text-sm text-white/80" data-results-execution={scope.execution}>
              {executionLabel}
              {scope.execution === "historical" && scope.executedAt
                ? ` · ${new Date(scope.executedAt).toLocaleString(locale)}`
                : ""}
            </p>
          ) : null}
          {scope.retailers.length > 0 ? (
            <p className="mt-1 text-sm text-white/60" data-results-retailers>
              {view.scopeRetailers}: {scope.retailers.join(", ")}
            </p>
          ) : null}
          {scope.wholeCatalog || scope.categories.length > 0 ? (
            <p className="text-sm text-white/60" data-results-categories>
              {view.scopeCategories}: {[scope.wholeCatalog ? copy.progress.wholeCatalog : "", ...scope.categories].filter(Boolean).join(", ")}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-white/60" data-opportunity-count={total}>
            {formatOpportunityCount(total, view.opportunityCountOne, view.opportunityCount)}
          </p>
        </div>
      </div>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3" data-score-distribution>
        {SCORE_TIERS.map((score) => {
          const selected = exactScore === score;
          const tier = tierCopy[score];
          return (
            <button
              key={score}
              type="button"
              data-score-tier={score}
              data-tier-count={tier.count}
              aria-pressed={selected}
              className={`min-h-11 rounded-[24px] border bg-white/[0.04] p-3 text-left hover:bg-white/[0.08] ${selected ? "ring-2 ring-[#ff6600] ring-offset-2 ring-offset-[#0c0c0d]" : ""} ${monitorMotion} ${monitorFocus}`}
              style={{ borderColor: selected ? BESTSELLER_SCORE_COLOR[score] : "rgba(255,255,255,0.1)" }}
              onClick={() => onExactScore(selected ? null : score)}
            >
              <ScoreIndicator
                score={score}
                maximum={5}
                classification={tier.classification}
                label={formatOpportunityCount(tier.count, view.opportunityCountOne, view.opportunityCount)}
              />
            </button>
          );
        })}
      </div>
      <div className="mb-4">
        <button type="button" className={secondaryClass} data-score-show-all onClick={() => onExactScore(null)}>
          {view.showAll}
        </button>
      </div>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="text-sm text-white/70">
          {view.scoreType}
          <select className={fieldClass} value="BESTSELLER_SCORE" aria-label={view.scoreType} onChange={() => undefined}>
            <option value="BESTSELLER_SCORE">{view.bestsellerScore}</option>
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.intelligenceLevel}
          <select
            className={fieldClass}
            value={level}
            aria-label={view.intelligenceLevel}
            onChange={(event) => onLevel(event.target.value as IntelligenceLevel)}
          >
            <option value="all">{view.levelAll}</option>
            <option value="strong_exceptional">{view.levelStrong}</option>
            <option value="exceptional">{view.levelExceptional}</option>
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.sortResults}
          <select
            className={fieldClass}
            value={sort}
            aria-label={view.sortResults}
            onChange={(event) => onSort(event.target.value as IntelligenceResultSort)}
          >
            <option value="score">{view.sortScore}</option>
            <option value="price_asc">{view.sortPriceLow}</option>
            <option value="price_desc">{view.sortPriceHigh}</option>
            <option value="observed">{view.sortRecent}</option>
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.filterSource}
          <select
            className={fieldClass}
            value={website}
            aria-label={view.filterSource}
            data-source-filter
            onChange={(event) => onWebsite(event.target.value)}
          >
            <option value="">{view.allSources}</option>
            {filterSources.map((source) => (
              <option key={source.id} value={source.id} disabled={source.analyzed === false} data-source-analyzed={source.analyzed === false ? "false" : "true"}>
                {source.analyzed === false ? `${source.name} — ${copy.tasks.retailerNotReached}` : source.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.filterCategory}
          <select
            className={fieldClass}
            value={category}
            aria-label={view.filterCategory}
            data-category-filter
            onChange={(event) => onCategory(event.target.value)}
          >
            <option value="">{view.allCategories}</option>
            {categoryOptions.map((item) => (
              <option key={`${item.sourceId}:${item.value}`} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.filterPrice}
          <input className={fieldClass} inputMode="decimal" value={maxPrice} aria-label={view.filterPrice} onChange={(event) => onMaxPrice(event.target.value)} />
        </label>
        {historicalComparisonAvailable ? (
          <label className="text-sm text-white/70">
            {copy.results.filterChange}
            <select className={fieldClass} value={change} aria-label={copy.results.filterChange} data-change-filter onChange={(event) => onChange(event.target.value)}>
              <option value="">{copy.results.allOpportunities}</option>
              {CUSTOMER_RESULT_HISTORY_FILTERS.map((key) => (
                <option key={key} value={key}>
                  {copy.changes[key]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="text-sm text-white/55 sm:col-span-2" data-historical-filter-note>
            {copy.evolution.filtersNeedComparison}
          </p>
        )}
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <button type="button" className={secondaryClass} disabled={loading} aria-busy={loading} onClick={onApply}>
          {loading ? copy.tasks.loadingIntelligence : view.apply}
        </button>
        <button type="button" className={secondaryClass} data-reset-filters disabled={loading} onClick={onReset}>
          {view.resetFilters}
        </button>
      </div>
      {!loading && results.length === 0 ? (
        <div data-intelligence-empty className="rounded-[24px] border border-white/10 p-6">
          <h3 className="text-lg font-semibold text-white">{view.emptyTitle}</h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">{view.emptyBody}</p>
        </div>
      ) : null}
      {results.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {results.map((card) => (
            <IntelligenceProductCard
              key={card.observationId}
              card={card}
              copy={view}
              locale={locale}
              imageUnavailable={copy.states.imageUnavailable}
              openProduct={copy.results.openProduct}
              observedAt={copy.results.observedAt}
              changeLabels={copy.changes}
            />
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex items-center gap-3 text-sm">
        <button type="button" className={secondaryClass} disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>
          {copy.results.previous}
        </button>
        <span>{interpolateTenantMessage(copy.results.page, { page: String(page), pages: String(pageCount) })}</span>
        <button type="button" className={secondaryClass} disabled={page >= pageCount || loading} onClick={() => onPage(page + 1)}>
          {copy.results.next}
        </button>
      </div>
    </section>
  );
}
