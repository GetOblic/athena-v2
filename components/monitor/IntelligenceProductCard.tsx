"use client";

import { useState } from "react";
import { Eye } from "lucide-react";

import { CommercialCardBadges, type CommercialCardFaceCopy } from "@/components/monitor/CommercialCardBadges";
import { CommercialIndicators } from "@/components/monitor/CommercialIndicators";
import { CataloguePositionIndicators, type CataloguePositionPresentationCopy } from "@/components/monitor/CataloguePositionIndicators";
import { PricingIntelligenceIndicators, type PricingIntelligencePresentationCopy } from "@/components/monitor/PricingIntelligenceIndicators";
import { ProductLifecycleIndicators, type ProductLifecyclePresentationCopy } from "@/components/monitor/ProductLifecycleIndicators";
import { ScoreV2Indicators } from "@/components/monitor/ScoreV2Indicators";
import { pricingIntelligenceHasDisclosure } from "@/lib/monitor/pricingIntelligence";
import { cataloguePositionHasDisclosure } from "@/lib/monitor/cataloguePosition";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { ScoreV2PresentationCopy } from "@/lib/monitor/scoreV2Presentation";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import type { CustomerIntelligenceResult, CustomerIntelligenceScore, ScoreClassificationKey } from "@/lib/monitor/intelligenceResult";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { monitorFocus, monitorMotion } from "@/components/monitor/monitorInteraction";

export const BESTSELLER_SCORE_COLOR: Record<number, string> = {
  5: "#FF6600",
  4: "#EAB308",
  3: "#94A3B8",
};

export function ScoreIndicator({
  score,
  maximum,
  classification,
  label,
}: {
  score: number;
  maximum: number;
  classification: string;
  label: string;
}) {
  const color = BESTSELLER_SCORE_COLOR[score] ?? "#94A3B8";
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const filled = circumference * (Math.min(score, maximum) / maximum);
  const accessible = `${score} / ${maximum}. ${classification}. ${label}`;
  return (
    <div className="flex items-center gap-3" data-score={score} data-score-maximum={maximum}>
      <svg width="68" height="68" viewBox="0 0 68 68" role="img" aria-label={accessible}>
        <circle cx="34" cy="34" r={radius} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="5" />
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference - filled}`}
          transform="rotate(-90 34 34)"
        />
        <text x="34" y="32" textAnchor="middle" fill="#ffffff" fontSize="16" fontWeight="700">
          {score}
        </text>
        <text x="34" y="46" textAnchor="middle" fill="rgba(255,255,255,0.72)" fontSize="10">
          {`/ ${maximum}`}
        </text>
      </svg>
      <div>
        <p className="text-sm font-semibold text-white">{classification}</p>
        <p className="text-xs text-white/60">{label}</p>
      </div>
    </div>
  );
}

export function displayedPriceLabel(
  amount: string | null | undefined,
  currency: string | null | undefined,
): string {
  if (typeof amount !== "string" || amount.trim() === "" || !Number.isFinite(Number(amount))) {
    return "";
  }
  return [amount, currency].filter(Boolean).join(" ");
}

function classificationText(
  key: ScoreClassificationKey,
  copy: TenantMessages["monitor"]["intelligence"]["resultsView"],
): string {
  if (key === "exceptional") return copy.classExceptional;
  if (key === "strong") return copy.classStrong;
  return copy.classEmerging;
}

function PickBadge({ label }: { label: string }) {
  return (
    <p
      className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1 rounded-full border border-[#ff6600]/80 bg-[#140c08]/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#ff6600] shadow-[0_8px_20px_-14px_#ff6600] backdrop-blur-sm"
      data-athena-pick-badge
    >
      <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
        <path
          fill="currentColor"
          d="M6 .75l1.32 2.98 3.25.34-2.45 2.16.71 3.2L6 7.95 3.17 9.43l.71-3.2L1.43 4.07l3.25-.34L6 .75z"
        />
      </svg>
      {label}
    </p>
  );
}

function ProductPortrait({
  src,
  alt,
  unavailable,
}: {
  src: string | null;
  alt: string;
  unavailable: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="flex aspect-[3/4] flex-col items-center justify-center gap-3 bg-[linear-gradient(180deg,rgba(255,255,255,0.07),rgba(255,255,255,0.02))] px-6"
        data-image-fallback
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/[0.04]" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <rect x="4.75" y="5.75" width="18.5" height="16.5" rx="3" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" />
            <path d="M8 18.5l4-4a1 1 0 0 1 1.4 0L16 17l1.3-1.3a1 1 0 0 1 1.4 0L22 18.5" stroke="#ff6600" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="11" cy="10.5" r="1.3" fill="rgba(255,255,255,0.55)" />
          </svg>
        </div>
        <p className="max-w-[14rem] text-center text-sm leading-5 text-white/60">{unavailable}</p>
      </div>
    );
  }
  return (
    <div className="flex aspect-[3/4] items-center justify-center bg-black/35" data-product-portrait>
      {/* Retailer product image. Contain keeps the full garment visible. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </div>
  );
}

export type IntelligenceCardModel = Omit<CustomerIntelligenceResult, "score" | "observedAt"> & {
  score: CustomerIntelligenceScore | null;
  observedAt: string | null;
};

export type WatchingCardRecommendation = {
  heading: string;
  position: string;
  explanation: string;
  variantDimension: "size" | "variant";
};

function RecommendationHeader({ recommendation }: { recommendation: WatchingCardRecommendation }) {
  return (
    <header
      data-watching-recommendation
      data-variant-dimension={recommendation.variantDimension}
      className="rounded-t-[24px] border-b border-[#ff6600]/30 bg-[#ff6600]/[0.09] px-4 py-3"
    >
      <div className="flex items-center gap-2 text-[#ff6600]">
        <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em]">{recommendation.heading}</p>
      </div>
      {recommendation.position ? (
        <p className="mt-2 text-lg font-semibold leading-6 tracking-tight text-white hyphens-none break-normal" data-watching-position>
          {recommendation.position}
        </p>
      ) : null}
      {recommendation.explanation ? (
        <p className="mt-1.5 text-sm leading-6 text-white/80 hyphens-none break-normal" data-pick-explanation>
          {recommendation.explanation}
        </p>
      ) : null}
    </header>
  );
}

export function IntelligenceProductCard({
  card,
  copy,
  locale,
  imageUnavailable,
  openProduct,
  observedAt,
  changeLabels,
  commercial = null,
  commercialCopy,
  unscoredLabel,
  athenaPick = false,
  pickBadge = "",
  recommendation = null,
  watchingOrder,
  scoreV2Copy,
  lifecycleCopy,
  pricingCopy,
  catalogueCopy,
  cardFaceCopy,
  explanations,
}: {
  card: IntelligenceCardModel;
  copy: TenantMessages["monitor"]["intelligence"]["resultsView"];
  locale: string;
  imageUnavailable: string;
  openProduct: string;
  observedAt: string;
  changeLabels: TenantMessages["monitor"]["changes"];
  commercial?: CommercialReading | null;
  commercialCopy?: TenantMessages["monitor"]["commercial"];
  unscoredLabel?: string;
  athenaPick?: boolean;
  pickBadge?: string;
  recommendation?: WatchingCardRecommendation | null;
  watchingOrder?: number;
  scoreV2Copy?: ScoreV2PresentationCopy;
  lifecycleCopy?: ProductLifecyclePresentationCopy;
  pricingCopy?: PricingIntelligencePresentationCopy;
  catalogueCopy?: CataloguePositionPresentationCopy;
  cardFaceCopy?: CommercialCardFaceCopy;
  explanations?: TenantMessages["monitor"]["intelligence"]["explanations"];
}) {
  const category = card.category ? humanCategoryLabel(card.category) : "—";
  const ranged =
    commercial?.price.amount == null && commercial?.price.minAmount && commercial?.price.maxAmount
      ? [
          commercial.price.minAmount === commercial.price.maxAmount
            ? commercial.price.minAmount
            : `${commercial.price.minAmount}–${commercial.price.maxAmount}`,
          commercial.price.currency,
        ]
          .filter(Boolean)
          .join(" ")
      : "";
  const summaryPrice = displayedPriceLabel(card.priceAmount, card.currency) || ranged;
  const weeklyPrice = displayedPriceLabel(commercial?.price.amount, commercial?.price.currency);
  const weeklyShowsPrice = Boolean(commercial?.price.amount);
  const hideSummaryPrice =
    !cardFaceCopy && weeklyShowsPrice && (summaryPrice.length === 0 || summaryPrice === weeklyPrice);
  const observedDate = card.observedAt ? new Date(card.observedAt) : null;
  const observedLabel = observedDate && !Number.isNaN(observedDate.getTime()) ? formatMonitorDateTime(observedDate, locale) : null;
  const integrated = recommendation != null;
  const showLifecycle = Boolean(
    card.lifecycle &&
      lifecycleCopy &&
      (card.lifecycle.firstObservedAt ||
        card.lifecycle.latestObservedAt ||
        card.lifecycle.reappearance ||
        card.lifecycle.disappearance),
  );
  const showPricing = Boolean(card.pricing && pricingCopy && pricingIntelligenceHasDisclosure(card.pricing));
  const showCatalogue = Boolean(card.catalogue && catalogueCopy && cataloguePositionHasDisclosure(card.catalogue));
  const showSupporting = Boolean((commercial && commercialCopy) || showLifecycle || showPricing || showCatalogue);
  const qaFixture = commercial?.qaFixture === true;
  const collapseSupporting = Boolean(cardFaceCopy);
  return (
    <article
      id={`intelligence-${card.observationId}`}
      data-intelligence-card={card.observationId}
      data-v1-score={card.score ? "present" : "absent"}
      data-watching-order={watchingOrder}
      data-integrated-recommendation={integrated ? "true" : undefined}
      data-qa-fixture-card={qaFixture ? "true" : undefined}
      className={`flex min-w-0 flex-col self-start rounded-[24px] border border-white/10 bg-[var(--athena-card)] ${integrated ? "h-full sm:row-span-2 sm:mb-8 sm:grid sm:grid-rows-subgrid" : "overflow-hidden"}`}
    >
      {recommendation ? <RecommendationHeader recommendation={recommendation} /> : null}
      <div className={integrated ? "flex min-w-0 flex-1 flex-col overflow-hidden rounded-b-[24px]" : "contents"}>
      <div className="relative">
        <ProductPortrait src={card.imageUrl} alt={card.productName} unavailable={imageUnavailable} />
        {athenaPick && pickBadge ? <PickBadge label={pickBadge} /> : null}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        {qaFixture && commercialCopy ? (
          <p
            className="inline-flex w-fit rounded-full border border-[#ff6600]/50 bg-[#ff6600]/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ff6600]"
            data-qa-fixture-label
          >
            {commercialCopy.qaFixture}
          </p>
        ) : null}
        {card.score ? (
          <ScoreIndicator
            score={card.score.score}
            maximum={card.score.maximumScore}
            classification={classificationText(card.score.classificationKey, copy)}
            label={copy.bestsellerScore}
          />
        ) : integrated ? (
          <p
            className="inline-flex w-fit items-center rounded-full border border-[#ff6600]/40 bg-[#ff6600]/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ff6600]"
            data-v1-score="absent"
            data-popularity-signal
          >
            {unscoredLabel}
          </p>
        ) : (
          <p className="text-xs text-white/55" data-v1-score="absent">
            {unscoredLabel}
          </p>
        )}
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#ff6600]">{card.retailer}</p>
          <h3 className="text-base font-semibold leading-5 text-white hyphens-none break-normal">{card.productName}</h3>
          <p className="text-white/70 hyphens-none break-normal">{category}</p>
          {hideSummaryPrice ? null : <p className="text-white/85 hyphens-none break-normal">{summaryPrice || "—"}</p>}
          {observedLabel ? (
            <p className="text-xs text-white/45">
              {observedAt}: {observedLabel}
            </p>
          ) : null}
        </div>
        {card.changes.length > 0 ? (
          <ul className="text-xs text-white/60">
            {card.changes.map((change) => (
              <li key={change}>{changeLabels[change]}</li>
            ))}
          </ul>
        ) : null}
        {cardFaceCopy ? (
          <CommercialCardBadges
            commercial={commercial}
            scoreV2={card.scoreV2}
            pricing={card.pricing}
            copy={cardFaceCopy}
            locale={locale}
          />
        ) : null}
        {card.scoreV2 && scoreV2Copy ? (
          <ScoreV2Indicators
            reading={card.scoreV2}
            copy={scoreV2Copy}
            locale={locale}
            infoLabel={explanations?.moreInformation}
            limitedCoverageNote={commercialCopy?.limitedCoverageNote}
          />
        ) : null}
        {showSupporting && collapseSupporting ? (
          <details className="rounded-2xl border border-white/10 px-3 py-2 text-xs text-white/60" data-supporting-details>
            <summary className="cursor-pointer text-white/70">{cardFaceCopy?.supportingDetails}</summary>
            <div className="mt-2 space-y-2">
              {commercial && commercialCopy ? (
                <div className="rounded-2xl border border-white/10 px-3 py-2">
                  <CommercialIndicators
                    reading={commercial}
                    copy={commercialCopy}
                    locale={locale}
                    explanations={explanations}
                  />
                </div>
              ) : null}
              {showLifecycle && card.lifecycle && lifecycleCopy ? (
                <ProductLifecycleIndicators
                  reading={card.lifecycle}
                  copy={lifecycleCopy}
                  locale={locale}
                  infoLabel={explanations?.moreInformation}
                  trackingPeriodExplanation={explanations?.trackingPeriod}
                />
              ) : null}
              {showPricing && card.pricing && pricingCopy ? (
                <PricingIntelligenceIndicators reading={card.pricing} copy={pricingCopy} commercial={commercial} />
              ) : null}
              {showCatalogue && card.catalogue && catalogueCopy ? (
                <CataloguePositionIndicators reading={card.catalogue} copy={catalogueCopy} />
              ) : null}
            </div>
          </details>
        ) : (
          <>
            {commercial && commercialCopy ? (
              <div className="rounded-2xl border border-white/10 px-3 py-2">
                <CommercialIndicators
                  reading={commercial}
                  copy={commercialCopy}
                  locale={locale}
                  explanations={explanations}
                />
              </div>
            ) : null}
            {card.lifecycle && lifecycleCopy ? (
              <ProductLifecycleIndicators
                reading={card.lifecycle}
                copy={lifecycleCopy}
                locale={locale}
                infoLabel={explanations?.moreInformation}
                trackingPeriodExplanation={explanations?.trackingPeriod}
              />
            ) : null}
            {card.pricing && pricingCopy ? (
              <PricingIntelligenceIndicators reading={card.pricing} copy={pricingCopy} commercial={commercial} />
            ) : null}
            {card.catalogue && catalogueCopy ? (
              <CataloguePositionIndicators reading={card.catalogue} copy={catalogueCopy} />
            ) : null}
          </>
        )}
        {card.productUrl ? (
          <a
            className={`mt-auto inline-flex min-h-11 items-center text-sm font-semibold text-[#ff6600] underline decoration-[#ff6600]/50 underline-offset-4 hover:decoration-[#ff6600] ${monitorMotion} ${monitorFocus}`}
            href={card.productUrl}
            target="_blank"
            rel="noreferrer"
          >
            {openProduct}
          </a>
        ) : null}
      </div>
      </div>
    </article>
  );
}
