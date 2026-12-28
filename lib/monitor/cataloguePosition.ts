/**
 * Customer-facing default catalogue position.
 * Popularity rank and Shopify JSON order are not default position.
 * The denominator is present only when the default walk established it.
 */

export type CustomerCataloguePositionItem = {
  scopeKey: string;
  position: number;
  denominator: number | null;
  complete: boolean;
  observedAt: string;
};

export type CustomerCataloguePositionReading = {
  positions: CustomerCataloguePositionItem[];
};

export function cataloguePositionHasDisclosure(
  reading: CustomerCataloguePositionReading | null | undefined,
): boolean {
  return Boolean(reading && reading.positions.length > 0);
}
