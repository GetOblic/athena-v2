/**
 * Read-only display lookup.
 * Titles and photographs come from stored extraction. Missing fields stay empty.
 */

import { categoryLabelCompatible } from "@/lib/monitor/categoryLabel";
import {
  httpsCatalogImage,
  publicHttpsUrl,
  type CommercialCatalog,
} from "@/lib/monitor/commercialIntelligence";
import type { MonitorObservation } from "@/services/monitor/monitorTypes";

export type StoredCommercialProduct = {
  familyId: string;
  productName: string | null;
  imageUrl: string | null;
  categoryName: string | null;
  observedAt: string;
  canonicalUrl: string;
  /** Already stored on the public observation. Not copied into the customer catalog. */
  sizes?: readonly string[] | null;
  lengths?: readonly string[] | null;
  /** Storage time. A later insert is not display evidence for an earlier execution. */
  createdAt?: string | null;
};

function explicitSizeAxis(row: Pick<StoredCommercialProduct, "sizes" | "lengths">): boolean {
  const sizes = (row.sizes ?? []).filter((label) => label.trim().length > 0);
  const lengths = (row.lengths ?? []).filter((label) => label.trim().length > 0);
  return sizes.length > 0 && lengths.length === 0;
}

export function categoryNamesFrom(
  categories: readonly { categoryKey: string; displayName: string | null | undefined }[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const category of categories) {
    const name = category.displayName?.trim();
    if (!category.categoryKey || !name) continue;
    names.set(category.categoryKey, name);
  }
  return names;
}

/**
 * Display fields already stored on one execution's private observations.
 * Size and length axes stay off this row so a catalog join cannot change the card's variant sentence.
 * The weekly indicator payload is not an input and is not rewritten.
 */
export function commercialProductsFromPrivateObservations(
  observations: readonly MonitorObservation[],
  scope: { organizationId: string; sourceId: string },
): StoredCommercialProduct[] {
  const rows: StoredCommercialProduct[] = [];
  for (const observation of observations) {
    if (observation.organizationId !== scope.organizationId) continue;
    if (observation.sourceId !== scope.sourceId) continue;
    if (!observation.familyId.trim() || !observation.productUrl.trim()) continue;
    rows.push({
      familyId: observation.familyId,
      productName: observation.payload.productName,
      imageUrl: observation.payload.imageUrl,
      categoryName: observation.payload.category,
      observedAt: observation.observedAt,
      canonicalUrl: observation.productUrl,
      createdAt: observation.createdAt,
    });
  }
  return rows;
}

export function catalogRowsByFamily(
  rows: readonly StoredCommercialProduct[],
): Map<string, StoredCommercialProduct[]> {
  const grouped = new Map<string, StoredCommercialProduct[]>();
  for (const row of rows) {
    if (!row.familyId) continue;
    const current = grouped.get(row.familyId);
    if (current) current.push(row);
    else grouped.set(row.familyId, [row]);
  }
  return grouped;
}

/** A missing storage time stays eligible. A stored time after the cutoff does not. */
export function catalogRowEstablishedBy(createdAt: string | null | undefined, cutoff: string | null): boolean {
  if (!cutoff || !createdAt) return true;
  const boundary = Date.parse(cutoff);
  const created = Date.parse(createdAt);
  if (!Number.isFinite(boundary) || !Number.isFinite(created)) return true;
  return created <= boundary;
}

/**
 * Prefers the stored row for the observed color page, then a row that has both a title and a photograph.
 * Missing category or image may be filled from another row of the same family.
 * A present value is not replaced. Category fill must match the execution scope.
 */
export function selectCommercialCatalog(
  rows: readonly StoredCommercialProduct[],
  canonicalUrl: string | null,
  allowedCategoryKeys?: Iterable<string>,
): CommercialCatalog | null {
  const wanted = canonicalUrl ? publicHttpsUrl(canonicalUrl) : null;
  const ranked = rows.flatMap((row) => {
    const productName = row.productName?.trim() || null;
    if (!productName) return [];
    return [{ row, productName, imageUrl: httpsCatalogImage(row.imageUrl), url: publicHttpsUrl(row.canonicalUrl) }];
  });
  if (ranked.length === 0) return null;
  ranked.sort((left, right) => {
    const leftUrl = wanted != null && left.url === wanted ? 1 : 0;
    const rightUrl = wanted != null && right.url === wanted ? 1 : 0;
    if (leftUrl !== rightUrl) return rightUrl - leftUrl;
    const leftImage = left.imageUrl ? 1 : 0;
    const rightImage = right.imageUrl ? 1 : 0;
    if (leftImage !== rightImage) return rightImage - leftImage;
    return right.row.observedAt.localeCompare(left.row.observedAt);
  });
  const chosen = ranked[0];
  if (!chosen) return null;
  const allowed = allowedCategoryKeys ? [...allowedCategoryKeys] : undefined;
  const category = allowed
    ? compatibleCategory(chosen.row.categoryName, rows, allowed)
    : chosen.row.categoryName?.trim() || null;
  const imageUrl = allowed ? (chosen.imageUrl ?? latestImage(rows)) : chosen.imageUrl;
  return {
    productName: chosen.productName,
    imageUrl,
    category,
    ...(explicitSizeAxis(chosen.row) ? { variantDimension: "size" as const } : {}),
  };
}

function categoryAllowed(category: string, allowedCategoryKeys: readonly string[] | undefined): boolean {
  if (!allowedCategoryKeys) return true;
  return categoryLabelCompatible(category, allowedCategoryKeys);
}

function compatibleCategory(
  current: string | null | undefined,
  rows: readonly StoredCommercialProduct[],
  allowedCategoryKeys: readonly string[] | undefined,
): string | null {
  const present = current?.trim() || "";
  if (present) return present;
  if (!allowedCategoryKeys) return null;
  const alternatives = rows
    .filter((row) => row.categoryName?.trim() && categoryAllowed(row.categoryName.trim(), allowedCategoryKeys))
    .sort((left, right) => right.observedAt.localeCompare(left.observedAt));
  return alternatives[0]?.categoryName?.trim() || null;
}

function latestImage(rows: readonly StoredCommercialProduct[]): string | null {
  const ranked = rows
    .flatMap((row) => {
      const imageUrl = httpsCatalogImage(row.imageUrl);
      return imageUrl ? [{ imageUrl, observedAt: row.observedAt }] : [];
    })
    .sort((left, right) => right.observedAt.localeCompare(left.observedAt));
  return ranked[0]?.imageUrl ?? null;
}
