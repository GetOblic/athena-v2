/**
 * Projects stored weekly rows into customer commercial readings.
 * Selected-category isolation happens here. Score thresholds are not an input.
 * This module does not fetch pages.
 */

import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import { canonicalProductLink } from "@/services/monitor/canonicalProductUrl";
import {
  assertPublicCommercialReading,
  publicHttpsUrl,
  type CommercialAssortmentChange,
  type CommercialAvailability,
  type CommercialBreadth,
  type CommercialEvidence,
  type CommercialPopularityPosition,
  type CommercialPriceChange,
  type CommercialReading,
} from "@/lib/monitor/commercialIntelligence";
import type { MonitorSelection } from "@/services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import { selectCommercialCatalog, type StoredCommercialProduct } from "@/services/monitor/wsi/commercialCatalog";
import { mandsSsrConfigFor, mandsSsrRankingAcquisition, mandsSsrRankingPresentation } from "@/services/monitor/mandsSsrConfig";
import { shopifyConfigFor, shopifyRankingAcquisition, shopifyRankingPresentation } from "@/services/monitor/shopifyConfig";
import { vtexConfigFor, vtexRankingAcquisition, vtexRankingPresentation } from "@/services/monitor/vtexConfig";
import { browserPopularitySupport, browserSfraCapability } from "@/services/monitor/wsi/browserSfraCapabilities";
import {
  colourAvailabilityOf,
  colourSetEvolution,
  persistentVariantUnavailability,
  prominentRankingPersistence,
  repeatedAvailabilityCycles,
  sizeAvailabilityOf,
  sizeRangeEvolution,
  variantBreadthOf,
} from "@/services/monitor/commercialWeakSignals";
import { isoWeekCycleKey, type WeeklyIndicatorRecord, type WeeklyProductRecord, type WeeklyVariantState } from "@/services/monitor/wsi/weeklyIndicator";

/**
 * A completed execution can show a weekly row only when that row was already
 * stored. createdAt is the insert, finalizedAt is the seal, and reusedAt is
 * an explicit reuse into this cycle. acquiredAt stays the observed fact time.
 * The comparison is exact against the execution completion instant.
 */
export function weeklyRecordEstablishedBy(
  record: Pick<WeeklyIndicatorRecord, "createdAt" | "finalizedAt" | "reusedAt">,
  completedAt: string,
): boolean {
  const boundary = Date.parse(completedAt);
  if (!Number.isFinite(boundary)) return false;
  let established = false;
  for (const instant of [record.createdAt, record.finalizedAt, record.reusedAt]) {
    if (instant == null || instant === "") continue;
    const parsed = Date.parse(instant);
    if (!Number.isFinite(parsed) || parsed > boundary) return false;
    established = true;
  }
  return established;
}

export type WeeklyCycleGroup = {
  registeredSourceId: string;
  retailer: string;
  allowedCategoryKeys: readonly string[];
  current: readonly WeeklyIndicatorRecord[];
  previous: readonly WeeklyIndicatorRecord[];
  earlier: readonly WeeklyIndicatorRecord[];
  /** Stored category display names, keyed by category identity. */
  categoryNames?: ReadonlyMap<string, string>;
  /** Stored product extraction, keyed by family. Not written back to weekly rows. */
  catalogRows?: ReadonlyMap<string, readonly StoredCommercialProduct[]>;
};

export function categoryKeysForSelection(selection: MonitorSelection): string[] {
  if (selection.mode !== "categories") return [];
  const keys = new Set<string>();
  for (const url of selection.categoryUrls) {
    try {
      keys.add(categoryKeyFromUrl(url));
    } catch {
      // An invalid category URL is not expanded into another category.
    }
  }
  return [...keys].sort();
}

export function weeklyCycleKeys(instant: string): { current: string; previous: string; earlier: string } {
  return {
    current: isoWeekCycleKey(instant),
    previous: isoWeekCycleKey(shiftDays(instant, 7)),
    earlier: isoWeekCycleKey(shiftDays(instant, 14)),
  };
}

function shiftDays(instant: string, days: number): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

function asProduct(record: WeeklyIndicatorRecord): WeeklyProductRecord | null {
  return record.recordKind === "product" ? record : null;
}

function attributable(record: WeeklyProductRecord, allowed: ReadonlySet<string>): boolean {
  if (!record.categoryKeys.some((key) => allowed.has(key))) return false;
  const sharesForeignCategory = record.categoryKeys.some((key) => !allowed.has(key));
  if (!sharesForeignCategory) return true;
  return (record.payload.popularity ?? []).some((fact) => allowed.has(fact.scopeKey));
}

function countVariants(record: WeeklyProductRecord): Record<WeeklyVariantState, number> | null {
  const variants = record.payload.variants;
  if (!variants || variants.length === 0) return null;
  const counts: Record<WeeklyVariantState, number> = {
    AVAILABLE: 0,
    UNAVAILABLE: 0,
    UNKNOWN: 0,
    CONFLICTING: 0,
  };
  for (const variant of variants) counts[variant.state] += 1;
  return counts;
}

function projectOne(
  current: WeeklyProductRecord,
  prior: WeeklyProductRecord | null,
  earlier: WeeklyProductRecord | null,
  group: WeeklyCycleGroup,
  allowed: ReadonlySet<string>,
): CommercialReading | null {
  if (!attributable(current, allowed)) return null;
  const link = canonicalProductLink(group.registeredSourceId, current.canonicalUrl, current.familyId);
  const productUrl = link.state === "product" ? link.url : link.state === "rejected" ? null : publicHttpsUrl(current.canonicalUrl);
  if (!productUrl) return null;
  const usablePrior = prior && attributable(prior, allowed) ? prior : null;
  const usableEarlier = earlier && attributable(earlier, allowed) ? earlier : null;
  const evidence = current.observationOutcome as CommercialEvidence;
  const observedAt = evidence === "missing" || evidence === "failed" ? null : current.acquiredAt;
  const reading: CommercialReading = {
    sourceId: group.registeredSourceId,
    retailer: group.retailer,
    productUrl,
    observedAt,
    cycle: usablePrior ? "compared" : "initial",
    evidence,
    breadth: breadthOf(current),
    assortment: assortmentOf(current, usablePrior),
    availability: availabilityOf(current),
    popularity: popularityOf(current, usablePrior, allowed, group.categoryNames),
    price: priceOf(current, usablePrior),
    colourEvolution: colourSetEvolution(usablePrior, current),
    variantBreadth: variantBreadthOf(current),
    colourAvailability: colourAvailabilityOf(current),
    variantPersistence: persistentVariantUnavailability(usableEarlier, usablePrior, current),
    repeatedAvailabilityCycles: repeatedAvailabilityCycles(usableEarlier, usablePrior, current),
    prominentRankingPersistence: prominentRankingPersistence(usableEarlier, usablePrior, current),
    sizeAvailability: sizeAvailabilityOf(current),
    sizeEvolution: sizeRangeEvolution(usablePrior, current),
  };
  const catalog = selectCommercialCatalog(
    group.catalogRows?.get(current.familyId) ?? [],
    current.canonicalUrl,
    allowed,
  );
  if (catalog) {
    const category =
      catalog.category ||
      (current.categoryKeys.filter((key) => allowed.has(key)).length === 1
        ? categoryPresentation(current.categoryKeys.find((key) => allowed.has(key)) ?? "", group.categoryNames)
        : null);
    reading.catalog = category && category !== catalog.category ? { ...catalog, category } : catalog;
  }
  assertPublicCommercialReading(reading);
  return reading;
}

function breadthOf(record: WeeklyProductRecord): CommercialBreadth {
  if (record.observationOutcome === "failed") return { state: "failed", colorCount: null };
  if (record.observationOutcome === "missing" || record.payload.colors == null) {
    return { state: "missing", colorCount: null };
  }
  return {
    state: record.payload.colors.origin === "cached" ? "cached" : "observed",
    colorCount: record.payload.colors.count,
  };
}

function assortmentOf(current: WeeklyProductRecord, prior: WeeklyProductRecord | null): CommercialAssortmentChange {
  if (current.observationOutcome === "failed") return { status: "failed", added: null, removed: null };
  if (current.observationOutcome === "missing") return { status: "missing", added: null, removed: null };
  if (!prior) return { status: "initial", added: null, removed: null };
  const change = current.payload.assortment;
  if (!change.comparable || change.added == null || change.removed == null) {
    return { status: "incomparable", added: null, removed: null };
  }
  if (change.added.length === 0 && change.removed.length === 0) {
    return { status: "unchanged", added: 0, removed: 0 };
  }
  return { status: "changed", added: change.added.length, removed: change.removed.length };
}

function availabilityOf(record: WeeklyProductRecord): CommercialAvailability {
  const empty: CommercialAvailability = {
    confirmedInventory: false,
    state: "missing",
    available: null,
    unavailable: null,
    unknown: null,
    conflicting: null,
  };
  if (record.observationOutcome === "failed") return { ...empty, state: "failed" };
  if (record.observationOutcome === "missing") return empty;
  const counts = countVariants(record);
  if (!counts) return { ...empty, state: "not_confirmed" };
  const knownColors = record.payload.colors?.count ?? null;
  const observedColors = new Set(
    (record.payload.variants ?? []).map((variant) => variant.colorId).filter((colorId) => colorId.length > 0),
  ).size;
  return {
    confirmedInventory: false,
    state: "observed",
    available: counts.AVAILABLE,
    unavailable: counts.UNAVAILABLE,
    unknown: counts.UNKNOWN,
    conflicting: counts.CONFLICTING,
    observedColors,
    knownColors,
  };
}

function categoryPresentation(scopeKey: string, names: ReadonlyMap<string, string> | undefined): string {
  const named = names?.get(scopeKey)?.trim();
  return humanCategoryLabel(named || scopeKey);
}

function popularityOf(
  current: WeeklyProductRecord,
  prior: WeeklyProductRecord | null,
  allowed: ReadonlySet<string>,
  names: ReadonlyMap<string, string> | undefined,
): CommercialPopularityPosition[] {
  const shopifyConfig = shopifyConfigFor(current.registeredSourceId);
  const vtexConfig = vtexConfigFor(current.registeredSourceId);
  const mandsConfig = mandsSsrConfigFor(current.registeredSourceId);
  const rankingNotProvided =
    (shopifyConfig != null && shopifyRankingAcquisition(shopifyConfig) === "not_provided") ||
    (vtexConfig != null && vtexRankingAcquisition(vtexConfig) === "not_provided") ||
    (mandsConfig != null && mandsSsrRankingAcquisition(mandsConfig) === "not_provided");
  const rankingPresentation = shopifyConfig
    ? (shopifyRankingPresentation(shopifyConfig) ?? "not_provided")
    : vtexConfig
      ? vtexRankingPresentation(vtexConfig)
      : mandsConfig
        ? mandsSsrRankingPresentation(mandsConfig)
        : null;
  if (browserPopularitySupport(current.registeredSourceId) === "unsupported" || rankingNotProvided) {
    return [
      {
        category: "",
        position: null,
        denominator: null,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: false,
        granularity: rankingNotProvided ? "product_card" : "color_card",
        state: "unsupported",
        ...(rankingNotProvided && rankingPresentation ? { rankingPresentation } : {}),
      },
    ];
  }
  if (current.observationOutcome === "missing" || current.observationOutcome === "failed") return [];
  const facts = (current.payload.popularity ?? []).filter((fact) => allowed.has(fact.scopeKey));
  return facts
    .map((fact) => {
      const earlier = (prior?.payload.popularity ?? []).find(
        (item) => item.scopeKey === fact.scopeKey && allowed.has(item.scopeKey),
      );
      const colorCard = fact.granularity === "color_card" && fact.representsUniqueFamilyRank === false;
      const productCard = fact.granularity === "product_card" && fact.representsUniqueFamilyRank === true;
      const reported =
        fact.complete &&
        fact.sortValidated &&
        fact.position != null &&
        fact.denominator != null &&
        fact.representsVerifiedSales === false &&
        (colorCard || productCard);
      const sameCoverage =
        current.coverageStatus === "complete" && prior?.coverageStatus === "complete";
      const earlierReported =
        sameCoverage &&
        earlier != null &&
        earlier.complete &&
        earlier.sortValidated &&
        earlier.position != null &&
        earlier.denominator != null &&
        earlier.denominator === fact.denominator &&
        earlier.granularity === fact.granularity &&
        earlier.representsUniqueFamilyRank === fact.representsUniqueFamilyRank &&
        earlier.representsVerifiedSales === false;
      const rankingRule =
        browserSfraCapability(current.registeredSourceId)?.popularityRuleId ??
        (current.registeredSourceId === "armand-thiery" ? "ventes" : null) ??
        (shopifyConfig && shopifyRankingAcquisition(shopifyConfig) === "best_selling" ? "best-selling" : null);
      return {
        category: categoryPresentation(fact.scopeKey, names),
        // The display label stays on `category`. Comparability uses the stored scope and the confirmed rule.
        ...(rankingRule ? { rankingCategory: fact.scopeKey, rankingRule } : {}),
        position: reported ? fact.position : null,
        denominator: reported ? fact.denominator : null,
        priorPosition: reported && earlierReported ? earlier.position : null,
        comparable: Boolean(reported && earlierReported),
        verifiedSales: false as const,
        uniqueFamilyRank: productCard,
        granularity: productCard ? ("product_card" as const) : ("color_card" as const),
        state: reported ? ("reported" as const) : ("incomplete" as const),
      };
    })
    .sort((left, right) => left.category.localeCompare(right.category));
}

function priceOf(current: WeeklyProductRecord, prior: WeeklyProductRecord | null): CommercialPriceChange {
  const absent: CommercialPriceChange = {
    status: "missing",
    amount: null,
    currency: null,
    priorAmount: null,
    direction: null,
    origin: null,
  };
  if (current.observationOutcome === "failed") return { ...absent, status: "failed" };
  if (current.observationOutcome === "missing") return absent;
  const price = current.payload.price;
  if (price?.minAmount && price.maxAmount && price.amount == null) {
    const origin = price.origin === "cached" || price.origin === "observed" ? price.origin : null;
    const direction =
      price.comparable && (price.direction === "reduced" || price.direction === "increased")
        ? price.direction
        : price.comparable
          ? "unchanged"
          : null;
    return {
      status: "range",
      amount: null,
      minAmount: price.minAmount,
      maxAmount: price.maxAmount,
      currency: price.currency,
      priorAmount: null,
      direction,
      origin,
    };
  }
  if (!price || price.amount == null) return absent;
  const origin = price.origin === "cached" || price.origin === "observed" ? price.origin : null;
  const base: CommercialPriceChange = {
    status: "initial",
    amount: price.amount,
    currency: price.currency,
    priorAmount: null,
    direction: null,
    origin,
  };
  if (!prior) return base;
  const priorPrice = prior.payload.price;
  const sameCurrency = priorPrice?.currency != null && priorPrice.currency === price.currency;
  if (
    !price.comparable ||
    price.origin !== "observed" ||
    priorPrice?.origin !== "observed" ||
    priorPrice.amount == null ||
    !sameCurrency
  ) {
    return { ...base, status: "incomparable" };
  }
  const direction =
    price.direction === "reduced" || price.direction === "increased"
      ? price.direction
      : price.amount === priorPrice.amount
        ? "unchanged"
        : null;
  if (direction == null) return { ...base, status: "incomparable" };
  return {
    ...base,
    status: "comparable",
    priorAmount: priorPrice.amount,
    direction,
  };
}

function projectCycle(
  rows: readonly WeeklyIndicatorRecord[],
  priorRows: readonly WeeklyIndicatorRecord[],
  earlierRows: readonly WeeklyIndicatorRecord[],
  group: WeeklyCycleGroup,
): { familyId: string; reading: CommercialReading }[] {
  const allowed = new Set(group.allowedCategoryKeys);
  const priorGroups = productsByFamily(priorRows, allowed);
  const earlierGroups = productsByFamily(earlierRows, allowed);
  const readings: { familyId: string; reading: CommercialReading }[] = [];
  for (const [familyId, products] of productsByFamily(rows, allowed)) {
    const current = combineCategoryPopularity(products) ?? products[0]!;
    const prior = combineCategoryPopularity(priorGroups.get(familyId) ?? []);
    const earlier = combineCategoryPopularity(earlierGroups.get(familyId) ?? []);
    const reading = projectOne(current, prior, earlier, group, allowed);
    if (reading) readings.push({ familyId, reading });
  }
  return readings;
}

function productsByFamily(
  rows: readonly WeeklyIndicatorRecord[],
  allowed: ReadonlySet<string>,
): Map<string, WeeklyProductRecord[]> {
  const grouped = new Map<string, WeeklyProductRecord[]>();
  for (const row of rows) {
    const product = asProduct(row);
    if (!product || !attributable(product, allowed)) continue;
    const current = grouped.get(product.familyId);
    if (current) current.push(product);
    else grouped.set(product.familyId, [product]);
  }
  return grouped;
}

function combineCategoryPopularity(products: readonly WeeklyProductRecord[]): WeeklyProductRecord | null {
  const primary =
    products.find(
      (product) => product.observationOutcome === "observed" || product.observationOutcome === "conflict",
    ) ??
    products[0] ??
    null;
  if (!primary || products.length < 2) return primary;
  const facts: NonNullable<WeeklyProductRecord["payload"]["popularity"]> = [];
  const seen = new Set<string>();
  for (const product of products) {
    for (const fact of product.payload.popularity ?? []) {
      if (seen.has(fact.scopeKey)) continue;
      seen.add(fact.scopeKey);
      facts.push(fact);
    }
  }
  return {
    ...primary,
    payload: { ...primary.payload, popularity: facts.length > 0 ? facts : null },
  };
}

/** Server join key only. Family identity is not part of the customer reading. */
export function familyReadingsFromWeeklyCycles(
  groups: readonly WeeklyCycleGroup[],
): { familyId: string; reading: CommercialReading }[] {
  const readings: { familyId: string; reading: CommercialReading }[] = [];
  for (const group of groups) {
    if (group.allowedCategoryKeys.length === 0) continue;
    const current = projectCycle(group.current, group.previous, group.earlier, group);
    readings.push(...(current.length > 0 ? current : projectCycle(group.previous, group.earlier, [], group)));
  }
  readings.sort(
    (left, right) =>
      left.reading.productUrl.localeCompare(right.reading.productUrl) ||
      left.reading.sourceId.localeCompare(right.reading.sourceId),
  );
  return readings;
}

export function readingsFromWeeklyCycles(groups: readonly WeeklyCycleGroup[]): CommercialReading[] {
  return familyReadingsFromWeeklyCycles(groups).map((item) => item.reading);
}
