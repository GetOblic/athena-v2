"use client";

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import {
  pricingIntelligenceHasDisclosure,
  sellingMatchesRetainedReference,
  type CustomerPriceAmount,
  type CustomerPricingIntelligenceReading,
} from "@/lib/monitor/pricingIntelligence";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

export type PricingIntelligencePresentationCopy = TenantMessages["monitor"]["intelligence"]["pricing"];

function money(price: CustomerPriceAmount): string {
  if (price.kind === "range") return `${price.minAmount}–${price.maxAmount} ${price.currency}`;
  return `${price.amount} ${price.currency}`;
}

function referenceLabel(
  meaning: CustomerPricingIntelligenceReading["referenceMeaning"],
  copy: PricingIntelligencePresentationCopy,
): string {
  if (meaning === "compare_at") return copy.compareAtPrice;
  if (meaning === "previous_price") return copy.previousPrice;
  if (meaning === "list_price") return copy.listPrice;
  return copy.referencePrice;
}

function commercialAlreadyShowsReduction(commercial: CommercialReading | null | undefined): boolean {
  return commercial?.price.status === "comparable" && commercial.price.direction === "reduced";
}

function matchingReferenceLabel(
  meaning: CustomerPricingIntelligenceReading["referenceMeaning"],
  copy: PricingIntelligencePresentationCopy,
): string {
  if (meaning === "compare_at") return copy.matchesCompareAt;
  if (meaning === "previous_price") return copy.matchesPreviousPrice;
  if (meaning === "list_price") return copy.matchesListPrice;
  return copy.matchesReference;
}

export function PricingIntelligenceIndicators({
  reading,
  copy,
  commercial = null,
}: {
  reading: CustomerPricingIntelligenceReading;
  copy: PricingIntelligencePresentationCopy;
  commercial?: CommercialReading | null;
}) {
  if (!pricingIntelligenceHasDisclosure(reading)) return null;
  const hideReduction = commercialAlreadyShowsReduction(commercial);
  const showReduction = Boolean(reading.reduction) && !hideReduction;
  const hideIncrease = commercial?.price.status === "comparable" && commercial.price.direction === "increased";
  const showIncrease = Boolean(reading.increase) && !hideIncrease && !reading.restoration && !reading.reduction;
  const matchesReference = sellingMatchesRetainedReference(reading);
  if (!reading.reference && !showReduction && !showIncrease && !reading.restoration && !reading.fullPricePersistence) return null;

  return (
    <details className="rounded-2xl border border-white/10 px-3 py-2 text-xs text-white/60" data-pricing-intelligence>
      <summary className="cursor-pointer text-white/70">{copy.details}</summary>
      <ul className="mt-2 space-y-1">
        {reading.reference ? (
          <li
            data-pricing-reference={reading.reference.kind === "single" ? reading.reference.amount : `${reading.reference.minAmount}-${reading.reference.maxAmount}`}
            data-pricing-reference-meaning={reading.referenceMeaning ?? "reference"}
          >
            {referenceLabel(reading.referenceMeaning, copy)}: {money(reading.reference)}
          </li>
        ) : null}
        {matchesReference ? (
          <li data-pricing-reference-match={reading.referenceMeaning ?? "reference"}>
            {matchingReferenceLabel(reading.referenceMeaning, copy)}
          </li>
        ) : null}
        {showReduction && reading.reduction ? (
          <li data-pricing-reduction="true">
            {interpolateTenantMessage(copy.reducedFrom, {
              prior: money(reading.reduction.prior),
              current: money(reading.reduction.current),
            })}
          </li>
        ) : null}
        {showIncrease && reading.increase ? (
          <li data-pricing-increase="true">
            {interpolateTenantMessage(copy.increasedFrom, {
              prior: money(reading.increase.prior),
              current: money(reading.increase.current),
            })}
          </li>
        ) : null}
        {reading.restoration ? (
          <li data-pricing-restoration="true">
            {interpolateTenantMessage(copy.restoredTo, { amount: money(reading.restoration.restored) })}
          </li>
        ) : null}
        {reading.fullPricePersistence ? (
          <li data-pricing-full-price={reading.fullPricePersistence.cycles}>
            {interpolateTenantMessage(copy.fullPriceCycles, { count: String(reading.fullPricePersistence.cycles) })}
          </li>
        ) : null}
      </ul>
      <p className="mt-1.5 text-[11px] leading-4 text-white/45">{copy.qualification}</p>
    </details>
  );
}
