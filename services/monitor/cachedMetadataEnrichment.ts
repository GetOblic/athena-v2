/**
 * Read-time display fill for cached observations.
 * Stored public rows and weekly records are not rewritten.
 * A present value is kept. Currency is copied only when the evidence states it.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";

const CURRENCY = /^[A-Z]{3}$/;

export type DisplayedProductMetadata = {
  category: string | null;
  productName: string | null;
  imageUrl: string | null;
  productUrl: string | null;
  priceAmount: string | null;
  currency: string | null;
};

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function explicitCurrency(value: string | null | undefined): string | null {
  const currency = text(value);
  return currency && CURRENCY.test(currency) ? currency : null;
}

function singleCategory(reading: CommercialReading | null): string | null {
  if (!reading) return null;
  const fromCatalog = text(reading.catalog?.category);
  if (fromCatalog) return fromCatalog;
  const labels = [
    ...new Set(reading.popularity.map((item) => text(item.category)).filter((item): item is string => item != null)),
  ];
  return labels.length === 1 ? labels[0] ?? null : null;
}

/**
 * Fills only missing display fields from the execution-scoped reading for the same family.
 * A different amount is not a currency source. A price range does not become a single amount.
 */
export function enrichDisplayedMetadata(
  current: DisplayedProductMetadata,
  reading: CommercialReading | null,
): DisplayedProductMetadata {
  const category = text(current.category) ?? singleCategory(reading);
  const productName = text(current.productName) ?? text(reading?.catalog?.productName);
  const imageUrl = text(current.imageUrl) ?? text(reading?.catalog?.imageUrl);
  const productUrl = text(current.productUrl) ?? text(reading?.productUrl);
  const currentAmount = text(current.priceAmount);
  const evidenceAmount = text(reading?.price.amount);
  const priceAmount = currentAmount ?? evidenceAmount;
  const currentCurrency = explicitCurrency(current.currency);
  const evidenceCurrency = explicitCurrency(reading?.price.currency);
  const sameAmount = currentAmount != null && evidenceAmount != null && currentAmount === evidenceAmount;
  const copiedAmount = currentAmount == null && evidenceAmount != null;
  const currency = currentCurrency ?? (sameAmount || copiedAmount ? evidenceCurrency : null);
  return { category, productName, imageUrl, productUrl, priceAmount, currency };
}
