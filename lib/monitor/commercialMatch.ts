/**
 * Joins a scored product to weekly evidence.
 * Same-family color pages stay one product. A different color URL is not a different product.
 */

import { commercialJoinKey, publicHttpsUrl, type CommercialReading } from "@/lib/monitor/commercialIntelligence";

const SOLUSQUARE_FAMILY = /-p-(\d+)-coul-\d+\.htm$/i;

export type CommercialIdentity = {
  sourceId: string;
  productUrl: string | null | undefined;
};

/** Family id encoded in a Toscane product URL. Other retailers stay unmatched here. */
export function retailerFamilyId(productUrl: string | null | undefined): string | null {
  const url = publicHttpsUrl(productUrl);
  if (!url) return null;
  const match = new URL(url).pathname.match(SOLUSQUARE_FAMILY);
  return match?.[1] ?? null;
}

export function sameCommercialProduct(left: CommercialIdentity, right: CommercialIdentity): boolean {
  if (left.sourceId !== right.sourceId) return false;
  const leftKey = commercialJoinKey(left.sourceId, left.productUrl);
  const rightKey = commercialJoinKey(right.sourceId, right.productUrl);
  if (leftKey && leftKey === rightKey) return true;
  const leftFamily = retailerFamilyId(left.productUrl);
  const rightFamily = retailerFamilyId(right.productUrl);
  return leftFamily != null && leftFamily === rightFamily;
}

export function findCommercialReading(
  readings: readonly CommercialReading[],
  card: CommercialIdentity,
): CommercialReading | null {
  return readings.find((reading) => sameCommercialProduct(card, reading)) ?? null;
}
