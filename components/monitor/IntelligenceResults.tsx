"use client";

import { BESTSELLER_SCORE_COLOR, IntelligenceProductCard, ScoreIndicator, type IntelligenceCardModel } from "@/components/monitor/IntelligenceProductCard";
import { alsoWorthWatching, commercialExplanation, type PickEntry } from "@/lib/monitor/athenaPicks";
import { commercialReadingCategory } from "@/lib/monitor/commercialFixtures";
import { findCommercialReading, sameCommercialProduct } from "@/lib/monitor/commercialMatch";
import { commercialJoinKey, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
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
  return findCommercialReading(readings, card);
}

function commercialOnlyCard(reading: CommercialReading, untitled: string): IntelligenceCardModel {
  const storedName = reading.catalog?.productName?.trim() || "";
  return {
    observationId: `commercial:${reading.productUrl}`,
    sourceId: reading.sourceId,
    retailer: reading.retailer,
    productName: storedName || untitled,
    category: reading.catalog?.category || commercialReadingCategory(reading),
    priceAmount: reading.price.amount,
    currency: reading.price.currency,
    observedAt: reading.observedAt,
    productUrl: reading.productUrl,
    imageUrl: reading.catalog?.imageUrl ?? null,
    score: null,
    changes: [],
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
  analysisWatching?: readonly CommercialReading[];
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
        reading: entry.reading ?? readingFor(entry.result, commercialReadings),
      }))
    : [];
  const pickIds = new Set(picks.map((entry) => entry.result.observationId));
  const fixtureReadings = commercialReadings.filter((reading) => {
    if (reading.qaFixture !== true) return false;
    return !results.some((card) => coversProduct(reading, card));
  });
  const watching = latest ? alsoWorthWatching([...analysisWatching, ...fixtureReadings]) : [];
  const listedCommercial = unmatchedCommercial.filter(
    (reading) => !watching.some((item) => sameCommercialProduct(reading, item)),
  );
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
      {picks.length > 0 ? (
        <section className="mb-4 rounded-[24px] border border-[#ff6600]/50 bg-white/[0.04] p-4" data-athena-picks data-picks-count={picks.length}>
          <h3 className="text-xl font-semibold text-white">{copy.commercial.picksTitle}</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.picksSupport}</p>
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
      {!loading && results.length === 0 && listedCommercial.length === 0 && picks.length === 0 && watching.length === 0 ? (
        <div data-intelligence-empty className="rounded-[24px] border border-white/10 p-6">
          <h3 className="text-lg font-semibold text-white">{view.emptyTitle}</h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">{view.emptyBody}</p>
        </div>
      ) : null}
      {results.length > 0 || listedCommercial.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" data-intelligence-list>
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
      {watching.length > 0 ? (
        <section className="mt-10 border-t border-white/10 pt-8" data-also-worth-watching data-watching-count={watching.length}>
          <h3 className="text-lg font-semibold text-white">{copy.commercial.watchingTitle}</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-white/60">{copy.commercial.watchingSupport}</p>
          <div className="mt-6 grid grid-cols-1 items-start gap-8 sm:grid-cols-2 xl:grid-cols-3">
            {watching.map((reading, index) => {
              const explanation = commercialExplanation(reading, copy.commercial, locale);
              return (
                <div
                  key={commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl}
                  className="flex min-w-0 flex-col gap-3 self-start [&_article]:h-auto"
                  data-watching-order={index + 1}
                >
                  {explanation ? (
                    <p className="text-sm leading-6 text-white/70 hyphens-none break-normal" data-pick-explanation>
                      {explanation}
                    </p>
                  ) : null}
                  <IntelligenceProductCard
                    card={commercialOnlyCard(reading, copy.commercial.catalogUntitled)}
                    copy={view}
                    locale={locale}
                    imageUnavailable={copy.states.imageUnavailable}
                    openProduct={copy.results.openProduct}
                    observedAt={copy.results.observedAt}
                    changeLabels={copy.changes}
                    commercial={reading}
                    commercialCopy={copy.commercial}
                    unscoredLabel={copy.evolution.noScore}
                  />
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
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
  const price = [entry.result.priceAmount, entry.result.currency].filter(Boolean).join(" ");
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
