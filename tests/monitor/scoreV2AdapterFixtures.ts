/**
 * Deterministic Score V2 adapter fixtures.
 * Records follow the existing weekly and V1 contracts.
 * Product-level numbers are synthetic. They are not Pamela Scott production observations.
 */

import { MONITOR_ADAPTER_VERSION, MONITOR_OBSERVATION_PAYLOAD_VERSION, MONITOR_PUBLIC_SCHEMA_VERSION } from "../../services/monitor/monitorTypes";
import type { MonitorObservation, SharedPublicObservation, WeeklyEvidenceProvenance } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  buildWeeklyManifest,
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  type WeeklyManifestRecord,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import type { ScoreV2AdapterInput } from "../../services/monitor/scoreV2/adapter";
import { ORG_A, ORG_B } from "./helpers";

export const SOURCE_SHARED = "44444444-4444-4444-8444-444444444444";
export const T0 = "2026-12-07T08:00:00.000Z";
export const T1 = "2026-12-14T08:00:00.000Z";
export const T2 = "2026-12-21T08:00:00.000Z";
export const CUTOFF = T1;
export const EVAL_NOW = "2026-12-14T12:00:00.000Z";
export const W50 = isoWeekCycleKey(T0);
export const W51 = isoWeekCycleKey(T1);

export const TOSCANE_CATEGORY = categoryKeyFromUrl("https://www.toscane-boutique.fr/fr/pantalons-c-6.htm");
export const TOSCANE_ROBES = categoryKeyFromUrl("https://www.toscane-boutique.fr/fr/robes-c-4.htm");
export const SHOPIFY_DRESSES = categoryKeyFromUrl("https://www.pamelascott.com/collections/dresses");
export const BREAL_CATEGORY = categoryKeyFromUrl("https://www.breal.net/jeans-femme-sc_010300");
export const BONOBO_CATEGORY = categoryKeyFromUrl("https://www.bonoboplanet.com/femme/jeans-sc_010300");
export const VTEX_DRESSES = categoryKeyFromUrl("https://www.dunnesstores.com/women/clothing/dresses");
export const MANDS_DRESSES = categoryKeyFromUrl("https://www.marksandspencer.com/l/women/dresses");
export const CARRAIG_DRESSES = categoryKeyFromUrl("https://www.carraigdonn.com/collections/dresses-jumpsuits");
export const ARMAND_ROBES = categoryKeyFromUrl("https://www.armandthiery.fr/fr/femme/robes-c-18.htm");
export const MCELHINNEYS_DRESSES = categoryKeyFromUrl("https://www.mcelhinneys.com/collections/womens-dresses");
export const ICLOTHING_DRESSES = categoryKeyFromUrl("https://www.iclothing.com/collections/dresses");

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export function variants(
  count: number,
  unavailable = 0,
  state?: WeeklyVariantFact["state"],
  colorIds?: readonly string[],
): WeeklyVariantFact[] {
  const palette = (colorIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0);
  const colors = palette.length > 0 ? palette : ["c1", "c2", "c3", "c4"];
  return Array.from({ length: count }, (_, index) => ({
    optionId: `opt-${index + 1}`,
    ref: `ref-${index + 1}`,
    colorId: colors[index % colors.length]!,
    state: state && index === 0 ? state : index < unavailable ? "UNAVAILABLE" : "AVAILABLE",
    ...(state === "CONFLICTING" && index === 0 ? { values: ["AVAILABLE", "UNAVAILABLE"] as WeeklyVariantFact["state"][] } : {}),
  }));
}

export function colourCardRank(scopeKey: string, position: number, denominator: number, acquiredAt: string): WeeklyPopularityFact {
  return {
    scopeKey,
    position,
    denominator,
    granularity: "color_card",
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: false,
    representsVerifiedSales: false,
  };
}

export function productCardRank(scopeKey: string, position: number, denominator: number, acquiredAt: string): WeeklyPopularityFact {
  return {
    scopeKey,
    position,
    denominator,
    granularity: "product_card",
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: true,
    representsVerifiedSales: false,
  };
}

export function manifest(input: {
  n: number;
  registeredSourceId: string;
  cycleKey: string;
  categoryKey: string;
  acquiredAt: string;
  coverageStatus?: WeeklyManifestRecord["coverageStatus"];
  organizationId?: string | null;
  finalizedAt?: string | null;
  createdAt?: string;
}): WeeklyManifestRecord {
  return buildWeeklyManifest({
    id: uuid(input.n),
    sourceId: SOURCE_SHARED,
    registeredSourceId: input.registeredSourceId,
    cycleKey: input.cycleKey,
    coverageStatus: input.coverageStatus ?? "complete",
    categoryKeys: [input.categoryKey],
    acquiredAt: input.acquiredAt,
    finalizedAt: input.finalizedAt === undefined ? input.acquiredAt : input.finalizedAt,
    createdAt: input.createdAt ?? input.acquiredAt,
    organizationId: input.organizationId ?? null,
  });
}

export function observedProduct(input: {
  n: number;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  acquiredAt: string;
  categoryKey: string;
  colorIds: readonly string[];
  variants?: WeeklyVariantFact[] | null;
  popularity?: WeeklyPopularityFact[] | null;
  coverageStatus?: "complete" | "partial" | "failed";
  organizationId?: string | null;
  prior?: WeeklyProductRecord | null;
  createdAt?: string;
  finalizedAt?: string | null;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: uuid(input.n),
    sourceId: SOURCE_SHARED,
    registeredSourceId: input.registeredSourceId,
    familyId: input.familyId,
    canonicalUrl: input.canonicalUrl,
    cycleKey: input.cycleKey,
    acquiredAt: input.acquiredAt,
    categoryKeys: [input.categoryKey],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: input.colorIds,
    priceAmount: "49.00",
    currency: "EUR",
    variantRows: null,
    variants: input.variants === undefined ? variants(8, 0, undefined, input.colorIds) : input.variants,
    organizationId: input.organizationId ?? null,
    popularity: input.popularity ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.finalizedAt === undefined ? input.acquiredAt : input.finalizedAt,
    createdAt: input.createdAt ?? input.acquiredAt,
  });
}

export function cachedProduct(input: {
  n: number;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  observedAt: string;
  reusedAt: string;
  categoryKey: string;
  colorIds: readonly string[];
}): WeeklyProductRecord {
  return weeklyProductFromCachedV1({
    id: uuid(input.n),
    sourceId: SOURCE_SHARED,
    registeredSourceId: input.registeredSourceId,
    familyId: input.familyId,
    canonicalUrl: input.canonicalUrl,
    cycleKey: input.cycleKey,
    observedAt: input.observedAt,
    reusedAt: input.reusedAt,
    categoryKeys: [input.categoryKey],
    coverageStatus: "complete",
    colorIds: input.colorIds,
    priceAmount: "49.00",
    currency: "EUR",
    finalizedAt: input.reusedAt,
    createdAt: input.reusedAt,
  });
}

export function publicV1(input: {
  registeredSourceId: string;
  familyId: string;
  observedAt: string;
  colorPatternIds: string[];
  createdAt?: string;
}): SharedPublicObservation {
  return {
    id: uuid(900),
    sourceId: SOURCE_SHARED,
    registeredSourceId: input.registeredSourceId,
    familyId: input.familyId,
    adapterId: "shopify",
    adapterVersion: MONITOR_ADAPTER_VERSION,
    schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
    productName: "Synthetic family",
    canonicalUrl: "https://www.carraigdonn.com/products/synthetic-family",
    priceAmount: "49.00",
    currency: "EUR",
    colorPatternIds: input.colorPatternIds,
    colorPatternNames: input.colorPatternIds,
    distinctVariationCount: input.colorPatternIds.length,
    sizes: ["8"],
    lengths: null,
    imageUrl: null,
    categoryName: "Dresses",
    observedAt: input.observedAt,
    provenance: {
      version: 1,
      adapterId: "shopify",
      adapterVersion: MONITOR_ADAPTER_VERSION,
      schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
      categoryIds: [CARRAIG_DRESSES],
    },
    contentKey: "synthetic",
    createdAt: input.createdAt ?? input.observedAt,
  };
}

export function privateV1(input: {
  organizationId: string;
  registeredSourceId: string;
  familyId: string;
  observedAt: string;
  colorPatternIds: string[];
  reused?: boolean;
}): MonitorObservation {
  return {
    id: uuid(901),
    organizationId: input.organizationId,
    monitorId: uuid(902),
    jobId: uuid(903),
    sourceId: input.registeredSourceId,
    familyId: input.familyId,
    productUrl: "https://www.breal.net/product.html",
    observedAt: input.observedAt,
    thresholdMatch: true,
    payloadVersion: MONITOR_OBSERVATION_PAYLOAD_VERSION,
    payload: {
      version: MONITOR_OBSERVATION_PAYLOAD_VERSION,
      productName: "Synthetic family",
      category: "Jeans",
      price: { amount: "49.00", currency: "EUR" },
      colorPatternIds: input.colorPatternIds,
      colorPatternNames: input.colorPatternIds,
      distinctVariationCount: input.colorPatternIds.length,
      sizes: ["36"],
      lengths: null,
      imageUrl: null,
      thresholdMatch: true,
    },
    publicObservationId: uuid(904),
    sharedSourceId: SOURCE_SHARED,
    reused: input.reused ?? false,
    adapterId: "sfra",
    adapterVersion: MONITOR_ADAPTER_VERSION,
    schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
    contentKey: "synthetic",
    categoryIds: [BREAL_CATEGORY],
    discoveryCoverageId: uuid(905),
    createdAt: input.observedAt,
    acquisitionChannel: "browser_companion",
  };
}

export function weeklyEvidence(input: {
  sealedAt: string;
  manifests: readonly WeeklyManifestRecord[];
}): WeeklyEvidenceProvenance {
  return {
    version: 1,
    sealedAt: input.sealedAt,
    refs: input.manifests.map((item) => ({
      manifestId: item.id,
      sourceId: item.sourceId,
      registeredSourceId: item.registeredSourceId,
      organizationId: item.organizationId ?? null,
      cycleKey: item.cycleKey,
      categoryKey: item.categoryKeys[0]!,
    })),
  };
}

export function adapterInput(overrides: Partial<ScoreV2AdapterInput> = {}): ScoreV2AdapterInput {
  return {
    assessmentCutoff: CUTOFF,
    evaluationTimestamp: EVAL_NOW,
    registeredSourceId: "toscane",
    familyId: "9330",
    scope: "public",
    organizationId: null,
    selectedCategoryKeys: [TOSCANE_CATEGORY],
    manifests: [],
    weeklyProducts: [],
    ...overrides,
  };
}

export { ORG_A, ORG_B };
