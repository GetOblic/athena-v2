/**
 * Customer-facing pricing intelligence.
 * Selling price remains on the existing card presentation.
 * Missing reference price is not full-price status.
 * Equality with a previous, compare-at or list price is not full-price persistence.
 * D07 requires explicit regular-price authority.
 * A price range is not an individual price.
 */

export type CustomerPriceAmount =
  | { kind: "single"; amount: string; currency: string }
  | { kind: "range"; minAmount: string; maxAmount: string; currency: string };

export type CustomerPriceReduction = {
  prior: CustomerPriceAmount;
  current: CustomerPriceAmount;
  priorObservedAt: string;
  currentObservedAt: string;
};

export type CustomerPriceRestoration = {
  restored: CustomerPriceAmount;
  reduced: CustomerPriceAmount;
  restoredObservedAt: string;
  reducedObservedAt: string;
  priorHigherObservedAt: string;
};

export type CustomerPriceIncrease = {
  prior: CustomerPriceAmount;
  current: CustomerPriceAmount;
  priorObservedAt: string;
  currentObservedAt: string;
};

export const CUSTOMER_REFERENCE_MEANINGS = ["compare_at", "previous_price", "list_price"] as const;
export type CustomerReferenceMeaning = (typeof CUSTOMER_REFERENCE_MEANINGS)[number];

/**
 * Currently retained source meanings are factual reference observations.
 * None of them is explicit regular-price authority for D07.
 */
export function hasRegularPriceAuthority(
  meaning: CustomerReferenceMeaning | null | undefined,
): boolean {
  void meaning;
  return false;
}

export type CustomerPricingIntelligenceReading = {
  /** Latest retained selling price. Presentation reuses the existing card price. */
  selling: CustomerPriceAmount | null;
  sellingObservedAt: string | null;
  sellingOrigin: "observed" | "cached" | null;
  /** Present only when a reference price was explicitly retained. */
  reference: CustomerPriceAmount | null;
  /** Source meaning of the retained reference price. Absent when no reference was retained. */
  referenceMeaning: CustomerReferenceMeaning | null;
  reduction: CustomerPriceReduction | null;
  restoration: CustomerPriceRestoration | null;
  /** Comparable selling-price increase. Absent on historical customer fixtures. */
  increase?: CustomerPriceIncrease | null;
  fullPricePersistence: { cycles: number; amount: CustomerPriceAmount } | null;
};

export function sellingMatchesRetainedReference(
  reading: CustomerPricingIntelligenceReading | null | undefined,
): boolean {
  if (!reading?.selling || !reading.reference) return false;
  if (reading.selling.kind !== reading.reference.kind || reading.selling.currency !== reading.reference.currency) {
    return false;
  }
  if (reading.selling.kind === "single" && reading.reference.kind === "single") {
    return reading.selling.amount === reading.reference.amount;
  }
  if (reading.selling.kind === "range" && reading.reference.kind === "range") {
    return (
      reading.selling.minAmount === reading.reference.minAmount &&
      reading.selling.maxAmount === reading.reference.maxAmount
    );
  }
  return false;
}

export function pricingIntelligenceHasDisclosure(
  reading: CustomerPricingIntelligenceReading | null | undefined,
): boolean {
  if (!reading) return false;
  return Boolean(
    reading.reference || reading.reduction || reading.restoration || reading.increase || reading.fullPricePersistence,
  );
}
