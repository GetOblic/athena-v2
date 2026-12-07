"use client";

import { useState } from "react";

import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import type { CustomerIntelligenceResult, ScoreClassificationKey } from "@/lib/monitor/intelligenceResult";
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

export function IntelligenceProductCard({
  card,
  copy,
  locale,
  imageUnavailable,
  openProduct,
  observedAt,
  changeLabels,
}: {
  card: CustomerIntelligenceResult;
  copy: TenantMessages["monitor"]["intelligence"]["resultsView"];
  locale: string;
  imageUnavailable: string;
  openProduct: string;
  observedAt: string;
  changeLabels: TenantMessages["monitor"]["changes"];
}) {
  const category = card.category ? humanCategoryLabel(card.category) : "—";
  const price = [card.priceAmount, card.currency].filter(Boolean).join(" ") || "—";
  return (
    <article data-intelligence-card={card.observationId} className="flex h-full flex-col overflow-hidden rounded-[24px] border border-white/10 bg-[var(--athena-card)]">
      <ProductPortrait src={card.imageUrl} alt={card.productName} unavailable={imageUnavailable} />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <ScoreIndicator
          score={card.score.score}
          maximum={card.score.maximumScore}
          classification={classificationText(card.score.classificationKey, copy)}
          label={copy.bestsellerScore}
        />
        <div className="space-y-1 text-sm">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#ff6600]">{card.retailer}</p>
          <h3 className="text-base font-semibold leading-5 text-white">{card.productName}</h3>
          <p className="text-white/70">{category}</p>
          <p className="text-white/85">{price}</p>
          <p className="text-xs text-white/45">
            {observedAt}: {new Date(card.observedAt).toLocaleString(locale)}
          </p>
        </div>
        {card.changes.length > 0 ? (
          <ul className="text-xs text-white/60">
            {card.changes.map((change) => (
              <li key={change}>{changeLabels[change]}</li>
            ))}
          </ul>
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
