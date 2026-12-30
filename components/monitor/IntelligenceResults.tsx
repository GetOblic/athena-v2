"use client";

import { BESTSELLER_SCORE_COLOR, IntelligenceProductCard, ScoreIndicator, displayedPriceLabel, type IntelligenceCardModel } from "@/components/monitor/IntelligenceProductCard";
import { ScoreV2Indicators } from "@/components/monitor/ScoreV2Indicators";
import type { CustomerCataloguePositionReading } from "@/lib/monitor/cataloguePosition";
import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";
import type { CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import { alsoWorthWatching, commercialExplanation, validatedPopularity, type PickEntry } from "@/lib/monitor/athenaPicks";
import { watchingRecommendation } from "@/lib/monitor/commercialLanguage";
import { commercialQaFixtureProductName, commercialReadingCategory } from "@/lib/monitor/commercialFixtures";
import { findCommercialReading, sameCommercialProduct } from "@/lib/monitor/commercialMatch";
import { commercialJoinKey, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { popularityUnsupportedCopy, summarizeWorthWatching } from "@/lib/monitor/worthWatchingSummary";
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
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { scoreV2IsStale } from "@/lib/monitor/scoreV2Presentation";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { monitorFieldClass, monitorFocus, monitorMotion, monitorSecondaryClass as secondaryClass } from "@/components/monitor/monitorInteraction";
import { ChevronDown } from "lucide-react";

const fieldClass = `mt-1 ${monitorFieldClass}`;

const SCORE_TIERS: readonly ExactScoreTier[] = [5, 4, 3];

const INCOMPLETE_EXECUTION = new Set(["partial", "failed", "blocked", "cancelled"]);

function formatDisplayedExecution(value: string | null, locale: string): string {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "—";
  return formatMonitorDateTime(value, locale) || "—";
}

function DisplayedIntelligenceContext({
  copy,
  locale,
  scope,
  staleEvidence = false,
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  scope: ResultsScopeDescription;
  staleEvidence?: boolean;
}) {
  const view = copy.intelligence.resultsView;
  const incomplete = scope.status != null && INCOMPLETE_EXECUTION.has(scope.status);
  const contextLabel =
    scope.execution === "historical" ? view.scopeHistorical : scope.execution === "latest" ? view.scopeLatest : "";
  const categoryText = [scope.wholeCatalog ? copy.progress.wholeCatalog : "", ...scope.categories]
    .filter(Boolean)
    .join(", ");
  const statusLabel = scope.status
    ? (copy.jobStatus[scope.status as keyof typeof copy.jobStatus] ?? scope.status)
    : "—";
  const chrome = incomplete
    ? "border-amber-200/35 bg-amber-300/[0.08]"
    : "border-[var(--athena-success)]/30 bg-[var(--athena-success)]/[0.08]";
  const accent = incomplete ? "text-amber-100" : "text-[var(--athena-success)]";
  return (
    <section
      id="models-analyzed"
      data-intelligence-context
      data-intelligence-context-tone={incomplete ? "warning" : "complete"}
      data-results-execution={scope.execution}
      className={`mb-5 scroll-mt-24 rounded-[28px] border p-5 sm:p-6 ${chrome}`}
    >
      {contextLabel ? (
        <p className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${accent}`} data-intelligence-context-label>
          {contextLabel}
        </p>
      ) : null}
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{view.heading}</h2>
      {scope.monitorName ? (
        <p className="mt-1 text-sm text-white/70" data-results-monitor>
          {scope.monitorName}
        </p>
      ) : null}
      {scope.retailers.length > 0 ? (
        <div className="mt-4" data-results-retailers>
          <p className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${accent}`}>{view.scopeRetailers}</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {scope.retailers.map((retailer) => (
              <li
                key={retailer}
                data-results-retailer={retailer}
                className={`text-lg font-semibold tracking-tight sm:text-xl ${incomplete ? "text-white" : "text-[var(--athena-success)]"}`}
              >
                {retailer}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {categoryText ? (
        <div className="mt-4" data-results-categories>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{view.scopeCategories}</p>
          <p className="mt-1 text-sm leading-6 text-white sm:text-base">{categoryText}</p>
        </div>
      ) : null}
      <dl className="mt-5 grid grid-cols-1 gap-4 border-t border-white/10 pt-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{copy.history.executedAt}</dt>
          <dd className="mt-1 text-white" data-results-executed-at={scope.executedAt ?? ""}>
            {formatDisplayedExecution(scope.executedAt, locale)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{copy.navigation.status}</dt>
          <dd
            className={`mt-1 font-medium ${incomplete ? "text-amber-100" : "text-white"}`}
            data-results-status={scope.status ?? ""}
          >
            {statusLabel}
          </dd>
        </div>
      </dl>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-white/60" data-analysis-date-note>
        {copy.intelligence.analysisDateNote}
      </p>
      {scope.execution === "historical" || staleEvidence ? (
        <p className="mt-2 max-w-3xl text-sm leading-6 text-white/60" data-historical-results-note>
          {copy.intelligence.historicalResultsNote}
        </p>
      ) : null}
    </section>
  );
}

function readingFor(
  card: { observationId?: string; sourceId: string; productUrl: string | null; commercial?: CommercialReading | null },
  readings: readonly CommercialReading[],
  picks: readonly PickEntry[] = [],
): CommercialReading | null {
  if (card.commercial) return card.commercial;
  const pick = card.observationId
    ? picks.find((entry) => entry.result.observationId === card.observationId)
    : undefined;
  if (pick?.reading) return pick.reading;
  // Null means this execution has no V2 reading. Do not borrow a newer monitor-level reading.
  // An omitted reading still joins a fixture or a same-response commercial array.
  if (card.commercial === null) return null;
  return findCommercialReading(readings, card);
}

type WatchingReading = CommercialReading & {
  scoreV2?: CustomerScoreV2Reading;
  lifecycle?: CustomerProductLifecycleReading;
  pricing?: CustomerPricingIntelligenceReading;
  catalogue?: CustomerCataloguePositionReading;
};

function commercialOnlyCard(reading: WatchingReading, untitled: string): IntelligenceCardModel {
  const storedName = reading.catalog?.productName?.trim() || "";
  const fixtureName = commercialQaFixtureProductName(reading);
  return {
    observationId: `commercial:${reading.productUrl}`,
    sourceId: reading.sourceId,
    retailer: reading.retailer,
    productName: storedName || fixtureName || untitled,
    category: reading.catalog?.category || commercialReadingCategory(reading),
    priceAmount: reading.price.amount,
    currency: reading.price.currency,
    observedAt: reading.observedAt,
    productUrl: reading.productUrl,
    imageUrl: reading.catalog?.imageUrl ?? null,
    score: null,
    changes: [],
    ...(reading.scoreV2 ? { scoreV2: reading.scoreV2 } : {}),
    ...(reading.lifecycle ? { lifecycle: reading.lifecycle } : {}),
    ...(reading.pricing ? { pricing: reading.pricing } : {}),
    ...(reading.catalogue ? { catalogue: reading.catalogue } : {}),
  };
}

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
  commercialReadings = [],
  analysisPicks = [],
  analysisWatching = [],
  modelsAnalyzed = null,
  detectedOpportunities = null,
  executionSourceIds,
  popularityStates = [],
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
  commercialReadings?: readonly CommercialReading[];
  analysisPicks?: readonly PickEntry[];
  analysisWatching?: readonly WatchingReading[];
  /** Authoritative analyzed-model count for this execution. Never derived from the current page. */
  modelsAnalyzed?: number | null;
  /** Unfiltered qualifying opportunity count when the loaded execution already has one. */
  detectedOpportunities?: number | null;
  /** Retailers on the selected execution. The summary does not wait for the monitor commercial array. */
  executionSourceIds?: readonly string[];
  /** Popularity states from this execution's readings. Empty while that response is still loading. */
  popularityStates?: readonly string[];
}) {
  const view = copy.intelligence.resultsView;
  const coversProduct = (reading: CommercialReading, card: { sourceId: string; productUrl: string | null }) =>
    sameCommercialProduct(reading, card);
  const unmatchedCommercial = commercialReadings.filter(
    (reading) => !results.some((card) => coversProduct(reading, card)),
  );
  const latest = scope.execution === "latest";
  const picks = latest
    ? analysisPicks.map((entry) => ({
        result: entry.result,
        // A null reading is this execution's answer. Do not borrow another execution's evidence.
        reading: entry.reading !== undefined ? entry.reading : readingFor(entry.result, commercialReadings),
      }))
    : [];
  const pickIds = new Set(picks.map((entry) => entry.result.observationId));
  const qaFixtureCards = commercialReadings.filter((reading) => reading.qaFixture === true);
  const watching = latest ? alsoWorthWatching(analysisWatching) : [];
  const executionSummary = executionSourceIds
    ? summarizeWorthWatching({
        loading,
        sourceIds: executionSourceIds,
        candidates: watching.length,
        observedStates: popularityStates,
      })
    : null;
  const popularityUnsupported =
    executionSummary?.state === "unsupported" ||
    (executionSummary == null &&
      commercialReadings.length > 0 &&
      watching.length === 0 &&
      commercialReadings.every(
        (reading) => reading.popularity.length > 0 && reading.popularity.every((item) => item.state === "unsupported"),
      ));
  const watchingSummaryState = executionSummary?.state ?? (popularityUnsupported ? "unsupported" : "evaluated");
  const watchingSummaryCount = executionSummary?.state === "evaluated" ? executionSummary.candidates : watching.length;
  const analyzedModels = wholeCount(modelsAnalyzed);
  const opportunityCount = wholeCount(detectedOpportunities) ?? total;
  const insufficientAcquisition =
    scope.status === "partial" && analyzedModels === 0 && results.length === 0;
  const listedCommercial = unmatchedCommercial.filter(
    (reading) =>
      reading.qaFixture === true &&
      !qaFixtureCards.some((item) => sameCommercialProduct(reading, item)) &&
      !watching.some((item) => sameCommercialProduct(reading, item)),
  );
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
      <DisplayedIntelligenceContext
        copy={copy}
        locale={locale}
        scope={scope}
        staleEvidence={results.some((card) => card.scoreV2 != null && scoreV2IsStale(card.scoreV2))}
      />
      {latest ? (
        <CommercialSummary
          copy={copy}
          modelsAnalyzed={analyzedModels}
          opportunities={opportunityCount}
          picks={picks.length}
          watching={watchingSummaryState === "evaluated" ? watchingSummaryCount : watching.length}
          popularityUnsupported={popularityUnsupported}
          popularityUnsupportedText={popularityUnsupportedCopy(
            executionSourceIds ?? [...new Set(commercialReadings.map((reading) => reading.sourceId))],
            copy.commercial,
          )}
          watchingSummary={watchingSummaryState}
          destinations={{
            models: true,
            opportunities: true,
            picks: picks.length > 0,
            watching: watching.length > 0,
          }}
        />
      ) : null}
      {qaFixtureCards.length > 0 ? (
        <section
          id="commercial-qa-fixtures"
          className="mb-6 scroll-mt-24 rounded-[24px] border border-[#ff6600]/50 bg-[#ff6600]/[0.06] p-4"
          data-commercial-qa-fixtures
          data-qa-fixture-count={qaFixtureCards.length}
        >
          <p
            className="inline-flex rounded-full border border-[#ff6600]/50 bg-[#ff6600]/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ff6600]"
            data-qa-fixture-group-label
          >
            {copy.commercial.qaFixture}
            {" · "}
            <span data-qa-fixture-count-label>{qaFixtureCards.length}</span>
          </p>
          <div className="mt-4 grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3" data-commercial-qa-fixture-list>
            {qaFixtureCards.map((reading) => (
              <IntelligenceProductCard
                key={commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl}
                card={commercialOnlyCard(reading, copy.commercial.catalogUntitled)}
                copy={view}
                locale={locale}
                imageUnavailable={copy.states.imageUnavailable}
                openProduct={copy.results.openProduct}
                observedAt={copy.results.observedAt}
                changeLabels={copy.changes}
                commercial={reading}
                commercialCopy={copy.commercial}
                scoreV2Copy={copy.intelligence.scoreV2}
                lifecycleCopy={copy.intelligence.lifecycle}
                pricingCopy={copy.intelligence.pricing}
                catalogueCopy={copy.intelligence.catalogue}
                cardFaceCopy={copy.intelligence.cardFace}
                explanations={copy.intelligence.explanations}
                unscoredLabel={copy.evolution.noScore}
              />
            ))}
          </div>
        </section>
      ) : null}
      {picks.length > 0 ? (
        <section id="athena-picks" className="mb-4 scroll-mt-24 rounded-[24px] border border-[#ff6600]/50 bg-white/[0.04] p-4" data-athena-picks data-picks-count={picks.length}>
          <h3 className="text-xl font-semibold text-white">{copy.commercial.picksTitle}</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.picksSupport}</p>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-white/55">{copy.commercial.picksIncluded}</p>
          <ol className="mt-4 space-y-2">
            {picks.map((entry, index) => (
              <PickRow
                key={entry.result.observationId}
                entry={entry}
                order={index + 1}
                copy={copy}
                locale={locale}
                onThisPage={results.some((card) => card.observationId === entry.result.observationId)}
              />
            ))}
          </ol>
        </section>
      ) : null}
      <section id="detected-opportunities" className="mb-4 scroll-mt-24" data-detected-opportunities>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xl font-semibold text-white">{copy.commercial.opportunitiesTitle}</h3>
          <p className="text-sm font-semibold tabular-nums text-[#ff6600]" data-opportunity-count={opportunityCount}>
            {formatOpportunityCount(opportunityCount, view.opportunityCountOne, view.opportunityCount)}
          </p>
        </div>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.opportunitiesSupport}</p>
      </section>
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
      <p className="mb-3 text-sm text-white/60" data-score-type-static>
        {view.bestsellerScore}
      </p>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
      {!loading && results.length === 0 && listedCommercial.length === 0 && qaFixtureCards.length === 0 && picks.length === 0 && watching.length === 0 ? (
        <div
          data-intelligence-empty
          data-intelligence-empty-kind={insufficientAcquisition ? "insufficient-acquisition" : "no-qualifying-opportunities"}
          className="rounded-[24px] border border-white/10 p-6"
        >
          <h3 className="text-lg font-semibold text-white">
            {insufficientAcquisition ? view.insufficientTitle : view.emptyTitle}
          </h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">
            {insufficientAcquisition ? view.insufficientBody : view.emptyBody}
          </p>
        </div>
      ) : null}
      {results.length > 0 || listedCommercial.length > 0 ? (
        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-3" data-intelligence-list>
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
              commercial={readingFor(card, commercialReadings, picks)}
              commercialCopy={copy.commercial}
              scoreV2Copy={copy.intelligence.scoreV2}
              lifecycleCopy={copy.intelligence.lifecycle}
              pricingCopy={copy.intelligence.pricing}
              catalogueCopy={copy.intelligence.catalogue}
              cardFaceCopy={copy.intelligence.cardFace}
              explanations={copy.intelligence.explanations}
              athenaPick={pickIds.has(card.observationId)}
              pickBadge={copy.commercial.pickBadge}
            />
          ))}
          {listedCommercial.map((reading) => (
            <IntelligenceProductCard
              key={commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl}
              card={commercialOnlyCard(reading, copy.commercial.catalogUntitled)}
              copy={view}
              locale={locale}
              imageUnavailable={copy.states.imageUnavailable}
              openProduct={copy.results.openProduct}
              observedAt={copy.results.observedAt}
              changeLabels={copy.changes}
              commercial={reading}
              commercialCopy={copy.commercial}
              scoreV2Copy={copy.intelligence.scoreV2}
              lifecycleCopy={copy.intelligence.lifecycle}
              pricingCopy={copy.intelligence.pricing}
              catalogueCopy={copy.intelligence.catalogue}
              cardFaceCopy={copy.intelligence.cardFace}
              explanations={copy.intelligence.explanations}
              unscoredLabel={copy.evolution.noScore}
            />
          ))}
        </div>
      ) : null}
      <div className="mt-4 flex items-center gap-3 text-sm" data-results-pagination>
        <button type="button" className={secondaryClass} disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>
          {copy.results.previous}
        </button>
        <span>{interpolateTenantMessage(copy.results.page, { page: String(page), pages: String(pageCount) })}</span>
        <button type="button" className={secondaryClass} disabled={page >= pageCount || loading} onClick={() => onPage(page + 1)}>
          {copy.results.next}
        </button>
      </div>
      {watching.length === 0 && watchingSummaryState !== "evaluated" && watchingSummaryState !== "loading" ? (
        <section className="mt-10 border-t border-white/10 pt-8" data-also-worth-watching data-watching-unavailable="true">
          <h3 id="worth-watching" className="scroll-mt-24 text-xl font-semibold text-white">{copy.commercial.watchingTitle}</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.watchingUnavailable}</p>
        </section>
      ) : null}
      {watching.length > 0 ? (
        <section className="mt-10 border-t border-white/10 pt-8" data-also-worth-watching data-watching-count={watching.length}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="worth-watching" className="scroll-mt-24 text-xl font-semibold text-white">{copy.commercial.watchingTitle}</h3>
            <p className="text-sm font-semibold tabular-nums text-[#ff6600]" data-watching-visible={watching.length}>
              {watching.length}
            </p>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.watchingSupport}</p>
          <div className="mt-6 grid grid-cols-1 items-stretch gap-x-8 gap-y-8 sm:grid-cols-2 sm:gap-y-0 xl:grid-cols-3" data-watching-grid>
            {watching.map((reading, index) => {
              const recommendation = watchingRecommendation(reading, validatedPopularity(reading), copy.commercial, locale);
              return (
                <IntelligenceProductCard
                  key={commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl}
                  card={commercialOnlyCard(reading, copy.commercial.catalogUntitled)}
                  copy={view}
                  locale={locale}
                  imageUnavailable={copy.states.imageUnavailable}
                  openProduct={copy.results.openProduct}
                  observedAt={copy.results.observedAt}
                  changeLabels={copy.changes}
                  commercial={reading}
                  commercialCopy={copy.commercial}
                  scoreV2Copy={copy.intelligence.scoreV2}
                  lifecycleCopy={copy.intelligence.lifecycle}
                  pricingCopy={copy.intelligence.pricing}
                  catalogueCopy={copy.intelligence.catalogue}
                  cardFaceCopy={copy.intelligence.cardFace}
                  explanations={copy.intelligence.explanations}
                  unscoredLabel={copy.commercial.popularitySignal}
                  recommendation={recommendation}
                  watchingOrder={index + 1}
                />
              );
            })}
          </div>
        </section>
      ) : null}
    </section>
  );
}

function wholeCount(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

const SUMMARY_ANCHORS = {
  models: "models-analyzed",
  opportunities: "detected-opportunities",
  picks: "athena-picks",
  watching: "worth-watching",
} as const;

/** Hash-only navigation. The current query string stays on the same page. */
export function commercialSummaryLocation(current: { pathname: string; search: string }, id: string): string {
  return `${current.pathname}${current.search}#${id}`;
}

function onCommercialSummaryNavigate(event: React.MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const hash = event.currentTarget.getAttribute("href") ?? "";
  const id = hash.startsWith("#") ? hash.slice(1) : "";
  const target = id ? document.getElementById(id) : null;
  if (!target) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  const next = commercialSummaryLocation(window.location, id);
  if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
    window.history.pushState(null, "", next);
  }
}

function CommercialSummary({
  copy,
  modelsAnalyzed,
  opportunities,
  picks,
  watching,
  popularityUnsupported = false,
  popularityUnsupportedText,
  watchingSummary = "evaluated",
  destinations,
}: {
  copy: TenantMessages["monitor"];
  modelsAnalyzed: number | null;
  opportunities: number;
  picks: number;
  watching: number;
  popularityUnsupported?: boolean;
  popularityUnsupportedText?: string;
  watchingSummary?: "loading" | "unsupported" | "unknown" | "incomplete" | "evaluated";
  destinations: { models: boolean; opportunities: boolean; picks: boolean; watching: boolean };
}) {
  const watchingState = popularityUnsupported ? "unsupported" : watchingSummary;
  const watchingValue =
    watchingState === "unsupported"
      ? (popularityUnsupportedText ?? copy.commercial.popularityNotProvided)
      : watchingState === "unknown"
        ? copy.commercial.summaryWatchingUnknown
        : watchingState === "incomplete"
          ? copy.commercial.popularityIncomplete
          : watchingState === "loading"
            ? "—"
            : String(watching);
  const watchingIsCount = watchingState === "evaluated";
  const metrics = [
    {
      metric: "models" as const,
      value: modelsAnalyzed == null ? "—" : String(modelsAnalyzed),
      label: copy.intelligence.modelsAnalyzed,
      navLabel: copy.commercial.summaryNavModels,
      count: modelsAnalyzed,
      available: destinations.models,
    },
    {
      metric: "opportunities" as const,
      value: String(opportunities),
      label: copy.intelligence.detectedOpportunities,
      navLabel: copy.commercial.summaryNavOpportunities,
      count: opportunities,
      available: destinations.opportunities,
    },
    {
      metric: "picks" as const,
      value: String(picks),
      label: copy.commercial.picksTitle,
      navLabel: copy.commercial.summaryNavPicks,
      count: picks,
      available: destinations.picks,
    },
    {
      metric: "watching" as const,
      value: watchingValue,
      label: copy.commercial.summaryWatching,
      navLabel: copy.commercial.summaryNavWatching,
      count: watchingIsCount ? watching : null,
      available: watchingIsCount ? destinations.watching : false,
    },
  ];
  return (
    <section
      data-commercial-summary
      className="mb-5 rounded-[24px] border border-white/10 border-l-[#ff6600] bg-white/[0.03] p-3 sm:p-4"
      style={{ borderLeftWidth: 3 }}
    >
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {metrics.map((item) => {
          const href = item.available ? `#${SUMMARY_ANCHORS[item.metric]}` : null;
          const body = (
            <>
              <p className={`${item.metric === "watching" && watchingState !== "evaluated" ? "text-sm leading-5" : "text-2xl"} font-semibold tracking-tight text-white tabular-nums`} data-popularity-support={item.metric === "watching" ? watchingState : undefined}>
                {item.value}
              </p>
              <p className={`mt-1 flex items-center gap-1 text-xs font-medium ${href ? "text-[#ff6600]" : "text-white/70"}`}>
                <span>{item.label}</span>
                {href ? (
                  <ChevronDown
                    aria-hidden
                    data-summary-direction="down"
                    className="h-3.5 w-3.5 shrink-0 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-y-0.5"
                  />
                ) : null}
              </p>
              {item.metric === "models" && modelsAnalyzed == null ? (
                <p className="mt-1 text-[11px] leading-4 text-white/50" data-models-analyzed-unavailable>
                  {copy.intelligence.modelsAnalyzedUnavailable}
                </p>
              ) : null}
            </>
          );
          const countAttr = item.count == null ? {} : { "data-summary-count": item.count };
          if (!href) {
            return (
              <article key={item.metric} data-commercial-metric={item.metric} className="min-w-0 px-1 py-1" {...countAttr}>
                {body}
              </article>
            );
          }
          return (
            <a
              key={item.metric}
              href={href}
              data-commercial-metric={item.metric}
              data-summary-anchor={SUMMARY_ANCHORS[item.metric]}
              aria-label={item.navLabel}
              className={`group block h-full min-w-0 rounded-2xl px-1 py-1 no-underline hover:bg-[#ff6600]/10 ${monitorMotion} ${monitorFocus}`}
              onClick={onCommercialSummaryNavigate}
              {...countAttr}
            >
              {body}
            </a>
          );
        })}
      </div>
    </section>
  );
}

const pickFocusTimers = new Map<string, number>();

function highlightIntelligenceCard(observationId: string) {
  const card = document.getElementById(`intelligence-${observationId}`);
  if (!(card instanceof HTMLElement)) return;
  const pending = pickFocusTimers.get(observationId);
  if (pending != null) window.clearTimeout(pending);
  card.classList.remove("athena-pick-focus");
  void card.offsetWidth;
  card.classList.add("athena-pick-focus");
  pickFocusTimers.set(
    observationId,
    window.setTimeout(() => {
      card.classList.remove("athena-pick-focus");
      pickFocusTimers.delete(observationId);
    }, 1200),
  );
}

function PickRow({
  entry,
  order,
  copy,
  locale,
  onThisPage,
}: {
  entry: PickEntry;
  order: number;
  copy: TenantMessages["monitor"];
  locale: string;
  onThisPage: boolean;
}) {
  const explanation = commercialExplanation(entry.reading, copy.commercial, locale);
  const price = displayedPriceLabel(entry.result.priceAmount, entry.result.currency);
  const detailHref = onThisPage ? `#intelligence-${entry.result.observationId}` : entry.result.productUrl;
  const score = entry.result.score.score;
  return (
    <li
      data-athena-pick={entry.result.observationId}
      data-pick-order={order}
      data-pick-score={score}
      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 px-3 py-2"
    >
      {entry.result.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.result.imageUrl}
          alt=""
          className="h-16 w-12 shrink-0 rounded-lg bg-black/30 object-contain"
          data-pick-thumb
        />
      ) : (
        <div className="h-16 w-12 shrink-0 rounded-lg bg-white/5" data-pick-thumb data-image-fallback />
      )}
      <p className="w-10 shrink-0 text-center text-3xl font-semibold leading-none" style={{ color: BESTSELLER_SCORE_COLOR[score] }}>
        {score}
      </p>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-white hyphens-none break-normal" data-pick-name>
          {entry.result.productName}
        </p>
        <p className="text-sm text-white/80 hyphens-none break-normal" data-pick-price>
          {price || "—"}
        </p>
        {explanation ? (
          <p className="text-xs leading-5 text-white/60 hyphens-none break-normal" data-pick-explanation>
            {explanation}
          </p>
        ) : null}
        {entry.result.scoreV2 ? (
          <ScoreV2Indicators reading={entry.result.scoreV2} copy={copy.intelligence.scoreV2} locale={locale} compact />
        ) : null}
      </div>
      {detailHref ? (
        <a
          className={`shrink-0 text-sm font-semibold text-[#ff6600] underline decoration-[#ff6600]/50 underline-offset-4 ${monitorMotion} ${monitorFocus}`}
          href={detailHref}
          data-pick-detail
          {...(onThisPage ? {} : { target: "_blank", rel: "noreferrer" })}
          onClick={() => {
            if (onThisPage) highlightIntelligenceCard(entry.result.observationId);
          }}
        >
          {copy.commercial.picksDetail}
        </a>
      ) : null}
    </li>
  );
}
