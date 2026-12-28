"use client";

import {
  commercialCardFaceBadges,
  type CommercialCardBadge,
} from "@/lib/monitor/commercialCardPresentation";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

export type CommercialCardFaceCopy = TenantMessages["monitor"]["intelligence"]["cardFace"];

function badgeLabel(badge: CommercialCardBadge, copy: CommercialCardFaceCopy): string {
  if (badge.id === "availability-loss") {
    return interpolateTenantMessage(badge.count === 1 ? copy.variantsUnavailableOne : copy.variantsUnavailableMany, {
      count: String(badge.count),
    });
  }
  if (badge.id === "availability-recovery") {
    return interpolateTenantMessage(badge.count === 1 ? copy.variantsAvailableAgainOne : copy.variantsAvailableAgainMany, {
      count: String(badge.count),
    });
  }
  if (badge.id === "price-reduction") {
    if (badge.percent != null) {
      return interpolateTenantMessage(copy.priceReducedPercent, { percent: String(badge.percent) });
    }
    return interpolateTenantMessage(copy.priceReducedAmounts, { prior: badge.prior, current: badge.current });
  }
  if (badge.id === "price-restoration") {
    return interpolateTenantMessage(copy.priceRestored, { amount: badge.amount });
  }
  if (badge.id === "position-improvement") {
    return interpolateTenantMessage(copy.popularityRankMove, {
      prior: String(badge.prior),
      position: String(badge.position),
    });
  }
  if (badge.id === "assortment-expansion") {
    return interpolateTenantMessage(badge.added === 1 ? copy.coloursAddedOne : copy.coloursAddedMany, {
      count: String(badge.added),
    });
  }
  if (badge.id === "colour-breadth") {
    return interpolateTenantMessage(badge.count === 1 ? copy.colourBreadthOne : copy.colourBreadthMany, {
      count: String(badge.count),
    });
  }
  if (badge.id === "variant-availability") {
    return interpolateTenantMessage(copy.variantsAvailable, {
      available: String(badge.available),
      total: String(badge.total),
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
    position: String(badge.position),
    denominator: badge.denominator != null ? String(badge.denominator) : "",
  });
}

export function CommercialCardBadges({
  commercial = null,
  scoreV2 = null,
  pricing = null,
  copy,
}: {
  commercial?: CommercialReading | null;
  scoreV2?: CustomerScoreV2Reading | null;
  pricing?: CustomerPricingIntelligenceReading | null;
  copy: CommercialCardFaceCopy;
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
          {badgeLabel(badge, copy)}
        </li>
      ))}
    </ul>
  );
}
