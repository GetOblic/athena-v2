"use client";

import { useState } from "react";

import { CommercialIndicators } from "@/components/monitor/CommercialIndicators";
import { ScoreIndicator } from "@/components/monitor/IntelligenceProductCard";
import { commercialReadingCategory } from "@/lib/monitor/commercialFixtures";
import { findCommercialReading, sameCommercialProduct } from "@/lib/monitor/commercialMatch";
import { commercialJoinKey, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
import {
  HISTORICAL_INTELLIGENCE_EVENTS,
  type CustomerEvolutionProduct,
  type CustomerEvolutionSummary,
  type HistoricalIntelligenceEvent,
  type HistoricalScoreSnapshot,
} from "@/lib/monitor/historicalIntelligence";
import type { ExactScoreTier } from "@/lib/monitor/intelligenceResult";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { monitorFieldClass, monitorSecondaryClass as secondaryClass } from "@/components/monitor/monitorInteraction";

const fieldClass = `mt-1 ${monitorFieldClass}`;

const SCORE_TIERS: readonly ExactScoreTier[] = [5, 4, 3];

export type CustomerMarketEvolution = CustomerEvolutionSummary & {
  products: CustomerEvolutionProduct[];
};

function classification(
  score: HistoricalScoreSnapshot,
  copy: TenantMessages["monitor"]["intelligence"]["resultsView"],
): string {
  if (score.classificationKey === "exceptional") return copy.classExceptional;
  if (score.classificationKey === "strong") return copy.classStrong;
  return copy.classEmerging;
}

function ScoreSlot({
  score,
  label,
  empty,
  copy,
}: {
  score: HistoricalScoreSnapshot | null;
  label: string;
  empty: string;
  copy: TenantMessages["monitor"]["intelligence"]["resultsView"];
}) {
  if (!score) {
    return (
      <div data-score="none" className="text-sm text-white/55">
        <p className="text-xs text-white/45">{label}</p>
        <p className="mt-1">{empty}</p>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-1 text-xs text-white/45">{label}</p>
      <ScoreIndicator
        score={score.score}
        maximum={score.maximumScore}
        classification={classification(score, copy)}
        label={copy.bestsellerScore}
      />
    </div>
  );
}

export function MarketEvolution({
  copy,
  locale,
  evolution,
  event,
  score,
  page,
  pageCount,
  onEvent,
  onScore,
  onPage,
  commercialReadings = [],
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  evolution: CustomerMarketEvolution;
  event: string;
  score: string;
  page: number;
  pageCount: number;
  onEvent: (value: string) => void;
  onScore: (value: string) => void;
  onPage: (page: number) => void;
  commercialReadings?: readonly CommercialReading[];
}) {
  const view = copy.evolution;
  const counts = evolution.counts;
  const unmatchedCommercial = commercialReadings.filter(
    (reading) => !evolution.products.some((product) => sameCommercialProduct(reading, product)),
  );
  const summary = [
    [view.rising, counts.risingSignals],
    [view.declining, counts.decliningSignals],
    [view.newOpportunities, counts.newOpportunities],
    [view.stable, counts.stableSignals],
    [view.newlyObserved, counts.newlyObserved],
    [view.noLongerQualifying, counts.noLongerQualifying],
    [view.noLongerObserved, counts.noLongerObserved],
    [view.priceChanges, counts.priceChanges],
  ] as const;
  return (
    <section data-market-evolution className="mb-8 rounded-[24px] border border-white/10 p-5">
      <h2 className="text-2xl font-semibold tracking-tight text-white">{view.title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">{view.compareIntro}</p>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-white/60">{view.derivedNow}</p>
      <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-3 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-white/45">{view.earlier}</dt>
          <dd>{evolution.earlierAt ? formatMonitorDateTime(evolution.earlierAt, locale) : "—"}</dd>
        </div>
        <div>
          <dt className="text-white/45">{view.later}</dt>
          <dd>{evolution.laterAt ? formatMonitorDateTime(evolution.laterAt, locale) : "—"}</dd>
        </div>
        <div>
          <dt className="text-white/45">{copy.intelligence.name}</dt>
          <dd>{evolution.monitorName || "—"}</dd>
        </div>
        <div>
          <dt className="text-white/45">{copy.intelligence.source}</dt>
          <dd>{evolution.sources.map((source) => source.retailer).join(", ") || "—"}</dd>
        </div>
        <div>
          <dt className="text-white/45">{view.scoreType}</dt>
          <dd>{view.bestsellerScore}</dd>
        </div>
        <div>
          <dt className="text-white/45">{view.methodology}</dt>
          <dd data-methodology-compatible={evolution.methodologyCompatible ? "true" : "false"}>
            {evolution.methodologyCompatible ? view.methodologyCompatible : view.methodologyIncompatible}
          </dd>
        </div>
      </dl>
      {!evolution.comprehensive ? (
        <p className="mt-4 text-sm text-amber-100" data-evolution-limitation>
          {view.notComprehensive} {view.coverageLimitation}
        </p>
      ) : null}
      {evolution.limitations.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm text-white/60">
          {evolution.limitations.map((item) => (
            <li key={`${item.sourceId}-${item.reason}`}>{item.retailer}</li>
          ))}
        </ul>
      ) : null}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4" data-evolution-counts>
        {summary.map(([label, count]) => (
          <div
            key={label}
            className={`rounded-2xl border border-white/10 px-3 py-3 ${count === 0 ? "opacity-55" : ""}`}
            data-evolution-count-zero={count === 0 ? "true" : undefined}
          >
            <p className="text-2xl font-semibold text-white" data-evolution-count={count}>{count}</p>
            <p className="text-xs text-white/55">{label}</p>
          </div>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm text-white/70">
          {view.filterEvent}
          <select className={fieldClass} value={event} aria-label={view.filterEvent} data-evolution-event onChange={(input) => onEvent(input.target.value)}>
            <option value="">{view.allEvents}</option>
            {HISTORICAL_INTELLIGENCE_EVENTS.map((key) => (
              <option key={key} value={key}>{copy.changes[key]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm text-white/70">
          {view.filterScore}
          <select className={fieldClass} value={score} aria-label={view.filterScore} data-evolution-score onChange={(input) => onScore(input.target.value)}>
            <option value="">{view.allScores}</option>
            {SCORE_TIERS.map((tier) => (
              <option key={tier} value={String(tier)}>{tier}/5</option>
            ))}
          </select>
        </label>
      </div>
      {evolution.products.length === 0 && unmatchedCommercial.length === 0 ? (
        <p className="mt-5 text-sm text-white/60">{view.empty}</p>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-2">
          {evolution.products.map((product) => (
            <EvolutionProduct key={product.key} product={product} copy={copy} locale={locale} commercialReadings={commercialReadings} />
          ))}
          {unmatchedCommercial.map((reading) => (
            <EvolutionProduct
              key={commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl}
              product={commercialEvolutionProduct(reading, copy.commercial.catalogUntitled)}
              copy={copy}
              locale={locale}
              commercialReadings={commercialReadings}
            />
          ))}
        </div>
      )}
      <div className="mt-4 flex items-center gap-3 text-sm">
        <button type="button" className={secondaryClass} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {copy.results.previous}
        </button>
        <span>{interpolateTenantMessage(copy.results.page, { page: String(page), pages: String(pageCount) })}</span>
        <button type="button" className={secondaryClass} disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
          {copy.results.next}
        </button>
      </div>
    </section>
  );
}

function EvolutionPortrait({ src, alt, unavailable }: { src: string | null; alt: string; unavailable: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="flex h-28 w-24 shrink-0 items-center justify-center rounded-2xl border border-white/10 px-2 text-center text-xs text-white/55" data-image-fallback>
        {unavailable}
      </div>
    );
  }
  return (
    <div className="h-28 w-24 shrink-0 overflow-hidden rounded-2xl bg-black/35" data-product-portrait>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="h-full w-full object-contain" onError={() => setFailed(true)} />
    </div>
  );
}

function EvolutionProduct({
  product,
  copy,
  locale,
  commercialReadings,
}: {
  product: CustomerEvolutionProduct;
  copy: TenantMessages["monitor"];
  locale: string;
  commercialReadings: readonly CommercialReading[];
}) {
  const weekly = findCommercialReading(commercialReadings, product);
  const view = copy.evolution;
  const price = product.laterPriceAmount ?? product.earlierPriceAmount;
  const priceLabel =
    product.earlierPriceAmount && product.laterPriceAmount && product.earlierPriceAmount !== product.laterPriceAmount
      ? `${product.earlierPriceAmount} → ${product.laterPriceAmount} ${product.currency ?? ""}`.trim()
      : [price, product.currency].filter(Boolean).join(" ");
  const weeklyPriceShown = Boolean(weekly?.price.amount);
  const headerRepeatsWeeklyPrice =
    weeklyPriceShown &&
    (product.laterPriceAmount == null || product.laterPriceAmount === weekly?.price.amount) &&
    (product.earlierPriceAmount == null || weekly?.price.priorAmount == null || product.earlierPriceAmount === weekly?.price.priorAmount);
  const category = product.category ? humanCategoryLabel(product.category) : "—";
  const scored = product.earlierScore != null || product.laterScore != null;
  return (
    <article data-evolution-product={product.key} data-v1-score={scored ? "present" : "absent"} className="rounded-[24px] border border-white/10 p-4">
      <div className="flex items-start gap-3">
        <EvolutionPortrait src={product.imageUrl} alt={product.productName} unavailable={copy.states.imageUnavailable} />
        <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#ff6600]">{product.retailer}</p>
          <h3 className="mt-1 text-base font-semibold text-white hyphens-none break-normal">{product.productName}</h3>
          <p className="text-sm text-white/70 hyphens-none break-normal">{category}</p>
          {headerRepeatsWeeklyPrice ? null : <p className="text-sm text-white/85 hyphens-none break-normal">{priceLabel || "—"}</p>}
        </div>
        {product.direction ? (
          <span
            data-score-direction={product.direction}
            className={product.direction === "up" ? "text-sm font-semibold text-emerald-400" : "text-sm font-semibold text-rose-400"}
            aria-label={product.direction === "up" ? view.rising : view.declining}
          >
            {product.direction === "up" ? "↑" : "↓"}
          </span>
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap gap-4">
        <ScoreSlot score={product.earlierScore} label={view.previousScore} empty={view.noScore} copy={copy.intelligence.resultsView} />
        <ScoreSlot score={product.laterScore} label={view.currentScore} empty={view.noScore} copy={copy.intelligence.resultsView} />
      </div>
      {product.events.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2 text-xs text-white/70">
          {product.events.map((item) => (
            <li key={item} className="rounded-full border border-white/10 px-2 py-1">{copy.changes[item]}</li>
          ))}
        </ul>
      ) : null}
        </div>
      </div>
      {weekly ? (
        <div
          className="mt-3"
          data-weekly-change
          data-weekly-initial={weekly.cycle === "initial" ? "true" : "false"}
          data-weekly-comparable={weeklyComparable(weekly) ? "true" : "false"}
        >
          <CommercialIndicators
            reading={weekly}
            copy={copy.commercial}
            locale={locale}
            layout="row"
            explanations={copy.intelligence.explanations}
          />
        </div>
      ) : null}
      {product.productUrl ? (
        <a className="mt-3 inline-flex text-sm font-medium text-[#ff6600]" href={product.productUrl} target="_blank" rel="noreferrer">
          {copy.results.openProduct}
        </a>
      ) : null}
    </article>
  );
}

function weeklyComparable(reading: CommercialReading): boolean {
  if (reading.cycle !== "compared" || reading.evidence === "missing" || reading.evidence === "failed") return false;
  if (reading.assortment.status === "changed" || reading.assortment.status === "unchanged" || reading.assortment.status === "incomparable") {
    return true;
  }
  if (reading.price.status === "comparable") return true;
  return reading.popularity.some((item) => item.comparable && item.priorPosition != null && item.position != null && item.denominator != null);
}

function commercialEvolutionProduct(reading: CommercialReading, untitled: string): CustomerEvolutionProduct {
  return {
    key: commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl,
    sourceId: reading.sourceId,
    retailer: reading.retailer,
    productName: reading.catalog?.productName?.trim() || untitled,
    category: reading.catalog?.category || commercialReadingCategory(reading),
    earlierPriceAmount: reading.price.priorAmount,
    laterPriceAmount: reading.price.amount,
    currency: reading.price.currency,
    productUrl: reading.productUrl,
    imageUrl: reading.catalog?.imageUrl ?? null,
    earlierScore: null,
    laterScore: null,
    events: [],
    direction: null,
  };
}
