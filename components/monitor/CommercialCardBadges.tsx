"use client";

import {
  commercialCardFaceBadges,
  type CommercialCardBadge,
} from "@/lib/monitor/commercialCardPresentation";
import { formatCommercialOrdinal } from "@/lib/monitor/commercialLanguage";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

export type CommercialCardFaceCopy = TenantMessages["monitor"]["intelligence"]["cardFace"];

function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

function formatMoneyLabel(value: string, locale: string): string {
  const match = value.trim().match(/^(-?\d+(?:\.\d{1,2})?)\s+([A-Z]{3})$/);
  if (!match) return value;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return value;
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: match[2] }).format(amount);
  } catch {
    return value;
  }
}

function badgeLabel(badge: CommercialCardBadge, copy: CommercialCardFaceCopy, locale: string): string {
  if (badge.id === "availability-loss") {
    return interpolateTenantMessage(badge.count === 1 ? copy.variantsUnavailableOne : copy.variantsUnavailableMany, {
      count: formatCount(badge.count, locale),
    });
  }
  if (badge.id === "availability-recovery") {
    return interpolateTenantMessage(badge.count === 1 ? copy.variantsAvailableAgainOne : copy.variantsAvailableAgainMany, {
      count: formatCount(badge.count, locale),
    });
  }
  if (badge.id === "price-reduction") {
    if (badge.percent != null) {
      return interpolateTenantMessage(copy.priceReducedPercent, { percent: formatCount(badge.percent, locale) });
    }
    return interpolateTenantMessage(copy.priceReducedAmounts, {
      prior: formatMoneyLabel(badge.prior, locale),
      current: formatMoneyLabel(badge.current, locale),
    });
  }
  if (badge.id === "price-restoration") {
    return interpolateTenantMessage(copy.priceRestored, { amount: formatMoneyLabel(badge.amount, locale) });
  }
  if (badge.id === "price-increase") {
    return interpolateTenantMessage(copy.priceIncreasedAmounts, {
      prior: formatMoneyLabel(badge.prior, locale),
      current: formatMoneyLabel(badge.current, locale),
    });
  }
  if (badge.id === "position-improvement" || badge.id === "position-deterioration") {
    return interpolateTenantMessage(copy.popularityRankMove, {
      prior: formatCount(badge.prior, locale),
      position: formatCount(badge.position, locale),
    });
  }
  if (badge.id === "assortment-expansion") {
    if (badge.removed > 0) {
      const added = interpolateTenantMessage(badge.added === 1 ? copy.coloursAddedOne : copy.coloursAddedMany, {
        count: formatCount(badge.added, locale),
      });
      const removed = interpolateTenantMessage(badge.removed === 1 ? copy.coloursRemovedOne : copy.coloursRemovedMany, {
        count: formatCount(badge.removed, locale),
      });
      return `${added} · ${removed}`;
    }
    return interpolateTenantMessage(badge.added === 1 ? copy.coloursAddedOne : copy.coloursAddedMany, {
      count: formatCount(badge.added, locale),
    });
  }
  if (badge.id === "assortment-contraction") {
    return interpolateTenantMessage(badge.removed === 1 ? copy.coloursRemovedOne : copy.coloursRemovedMany, {
      count: formatCount(badge.removed, locale),
    });
  }
  if (badge.id === "colour-breadth") {
    return interpolateTenantMessage(badge.count === 1 ? copy.colourBreadthOne : copy.colourBreadthMany, {
      count: formatCount(badge.count, locale),
    });
  }
  if (badge.id === "variant-availability") {
    return interpolateTenantMessage(copy.variantsAvailable, {
      available: formatCount(badge.available, locale),
      total: formatCount(badge.total, locale),
    });
  }
  const rankCopy =
    badge.granularity === "product_card"
      ? badge.denominator != null
        ? copy.popularityRankOf
        : copy.popularityRank
      : badge.denominator != null
        ? copy.colourCardRankOf
        : copy.colourCardRank;
  return interpolateTenantMessage(rankCopy, {
    ordinal: formatCommercialOrdinal(badge.position, locale),
    position: formatCount(badge.position, locale),
    denominator: badge.denominator != null ? formatCount(badge.denominator, locale) : "",
  });
}

export function CommercialCardBadges({
  commercial = null,
  scoreV2 = null,
  pricing = null,
  copy,
  locale = "en",
}: {
  commercial?: CommercialReading | null;
  scoreV2?: CustomerScoreV2Reading | null;
  pricing?: CustomerPricingIntelligenceReading | null;
  copy: CommercialCardFaceCopy;
  locale?: string;
}) {
  const badges = commercialCardFaceBadges({ commercial, scoreV2, pricing });
  if (badges.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" data-commercial-card-badges={badges.map((badge) => badge.id).join(",")}>
      {badges.map((badge) => (
        <li
          key={badge.id}
          className="inline-flex rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-white/85"
          data-commercial-card-badge={badge.id}
          data-commercial-card-badge-kind={badge.kind}
        >
          {badgeLabel(badge, copy, locale)}
        </li>
      ))}
    </ul>
  );
}
