"use client";

import { useState } from "react";

import { CommercialIndicators } from "@/components/monitor/CommercialIndicators";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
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
}) {
  const category = card.category ? humanCategoryLabel(card.category) : "—";
  const summaryPrice = [card.priceAmount, card.currency].filter(Boolean).join(" ");
  const weeklyPrice = [commercial?.price.amount, commercial?.price.currency].filter(Boolean).join(" ");
  const weeklyShowsPrice = Boolean(commercial?.price.amount);
  const hideSummaryPrice = weeklyShowsPrice && (summaryPrice.length === 0 || summaryPrice === weeklyPrice);
  const observedDate = card.observedAt ? new Date(card.observedAt) : null;
  const observedLabel = observedDate && !Number.isNaN(observedDate.getTime()) ? observedDate.toLocaleString(locale) : null;
  return (
    <article
      id={`intelligence-${card.observationId}`}
      data-intelligence-card={card.observationId}
      data-v1-score={card.score ? "present" : "absent"}
      className="flex h-full flex-col overflow-hidden rounded-[24px] border border-white/10 bg-[var(--athena-card)]"
    >
      <div className="relative">
        <ProductPortrait src={card.imageUrl} alt={card.productName} unavailable={imageUnavailable} />
        {athenaPick && pickBadge ? <PickBadge label={pickBadge} /> : null}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        {card.score ? (
          <ScoreIndicator
            score={card.score.score}
            maximum={card.score.maximumScore}
            classification={classificationText(card.score.classificationKey, copy)}
            label={copy.bestsellerScore}
          />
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
        {commercial && commercialCopy ? (
          <div className="rounded-2xl border border-white/10 px-3 py-2">
            <CommercialIndicators reading={commercial} copy={commercialCopy} locale={locale} />
          </div>
        ) : null}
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
    </article>
  );
}
