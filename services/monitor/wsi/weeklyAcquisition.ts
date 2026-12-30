/**
 * One weekly source pass for the five Fashion indicators.
 * Uses the existing category enumerator, popularity walk, and weekly store.
 * A fresh V1 public observation is not variant evidence and does not skip a fetch.
 * A finalized category is reused. Another category in the same ISO week is a new manifest.
 * An open category has one persisted owner. This module does not schedule a worker
 * and does not insert a V1 public observation.
 *
 * On-demand callers pass requestedMonitor and acquire only that monitor's
 * selected categories. Without it, the preserved autonomous union remains
 * available for V3/V4 research.
 */

import { randomUUID } from "node:crypto";

import type { MonitorPageFetch, MonitorProductionAdapter } from "@/services/monitor/monitorAdapter";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { ATHENA_MONITOR_WORKER_DEFAULTS } from "@/services/monitor/monitorRuntime";
import { productionAdapterFor } from "@/services/monitor/monitorRegistry";
import { getMonitorSource } from "@/services/monitor/monitorSources";
import { readShopifyCategory } from "@/services/monitor/shopifyAdapter";
import { shopifyCoverageDiagnostic } from "@/services/monitor/shopifyAcquisition";
import { shopifyConfigFor } from "@/services/monitor/shopifyConfig";
import type { ShopifyNormalizedProduct } from "@/services/monitor/shopifyProduct";
import {
  readArmandThieryListing,
  readSolusquarePopularityListing,
  readSolusquareSortSelection,
  SOLUSQUARE_POPULARITY_SORT,
} from "@/services/monitor/solusquareAdapter";
import {
  parseSolusquareProduct,
  type SolusquareColourReading,
  type SolusquareVariantReading,
} from "@/services/monitor/solusquareProduct";
import type { MonitorSelection } from "@/services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import {
  WEEKLY_OWNERSHIP_LEASE_MS,
  assertWeeklyRecord,
  rejectOversizedWeeklyPayload,
  buildMissingProductRecord,
  buildWeeklyManifest,
  isoWeekCycleKey,
  missingFamilyIds,
  defaultPositionFactForFamily,
  popularityFactForFamily,
  sourceEligibleForWeeklyAcquisition,
  weeklyPersistencePlan,
  weeklyProductFromFailed,
  weeklyProductFromObserved,
  weeklyOptionalEnrichmentLogFields,
  weeklyCapacityLogFields,
  weeklyScopeFromDemandMonitors,
  qualifyWeeklyRecordForPersistence,
  type WeeklyOptionalEnrichmentDiagnostic,
  type DefaultListingWalk,
  type WeeklyCoverageStatus,
  type WeeklyDefaultPositionFact,
  type WeeklyIndicatorRecord,
  type WeeklyManifestRecord,
  type PopularityWalkCards,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
  type WeeklyReferenceMeaning,
  type WeeklyVariantFact,
} from "@/services/monitor/wsi/weeklyIndicator";

type WeeklyStore = Pick<
  MonitorStore,
  | "getSharedSourceByRegisteredId"
  | "listWeeklyDemandMonitors"
  | "getWeeklyManifest"
  | "listWeeklyProductIndicators"
  | "saveWeeklyIndicator"
  | "claimWeeklyCycle"
  | "releaseWeeklyCycle"
>;

export type WeeklyAcquisitionReport = {
  action: "skipped" | "acquired" | "reused";
  reason:
    | "inactive_source"
    | "no_eligible_demand"
    | "selected_categories"
    | "reused_v2"
    | "finalized_scope"
    | "ownership_held"
    | "retry_exhausted";
  retryable: boolean;
  sourceId: string | null;
  registeredSourceId: string;
  cycleKey: string;
  categoryKeys: string[];
  requests: string[];
  familiesAcquired: number;
  availabilityCovered: number;
  popularityCovered: number;
  popularityScopesComplete: number;
  popularityScopes: number;
  coverageStatus: WeeklyCoverageStatus | null;
  representative: WeeklyProductRecord | null;
  payloadBytes: number | null;
  maxPayloadBytes: number | null;
  publicObservationInserts: number;
  optionalEnrichmentDiagnostics: WeeklyOptionalEnrichmentDiagnostic[];
};

type ListedFamily = { familyId: string; productUrl: string; hydrated?: ShopifyNormalizedProduct };

type RequestedMonitor = {
  monitorId: string;
  sources: readonly { sourceId: string; selection: MonitorSelection }[];
};

const SOLUSQUARE_PRODUCT_PAGE = /-p-[^/]+-coul-[^/]+/i;
const SOLUSQUARE_LISTING_PAGE = /-c-\d+/i;

/**
 * Remembers one successful response for an identical URL inside one execution.
 * Product pages, default listing pages, and popularity pages stay on separate keys.
 * A popularity response is never returned for a default listing URL.
 * Collection JSON is not remembered: the identity confirmation must stay a real read.
 * A V1 public observation is still not a substitute for the page body.
 */
export function shareFetchedProductPages(
  fetchPage: MonitorPageFetch,
  options?: { onReuse?: () => void },
): MonitorPageFetch {
  const bodies = new Map<string, Awaited<ReturnType<MonitorPageFetch>>>();
  return async (page) => {
    const key = reusableResponseKey(page.url);
    if (key) {
      const hit = bodies.get(key);
      if (hit) {
        options?.onReuse?.();
        return hit;
      }
    }
    const result = await fetchPage(page);
    if (key && result.ok && result.bodyText) bodies.set(key, result);
    return result;
  };
}

function isDefaultSolusquareListingUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.searchParams.get("tri")) return false;
    return SOLUSQUARE_LISTING_PAGE.test(url.pathname);
  } catch {
    return false;
  }
}

function listingUrlUsesPopularitySort(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).searchParams.get("tri") === SOLUSQUARE_POPULARITY_SORT;
  } catch {
    return false;
  }
}

/**
 * Default-sort confirmation uses listing responses already fetched for the walk.
 * A popularity sort on those pages withholds C01. Missing sort markup is not a popularity sort.
 */
function defaultSortValidatedFromListingPages(
  pages: readonly { url: string; finalUrl: string; bodyText: string }[],
): boolean {
  if (pages.length === 0) return false;
  for (const page of pages) {
    if (listingUrlUsesPopularitySort(page.url) || listingUrlUsesPopularitySort(page.finalUrl)) return false;
    const selection = readSolusquareSortSelection(page.bodyText);
    if (selection.selectedValue === SOLUSQUARE_POPULARITY_SORT || selection.hiddenValue === SOLUSQUARE_POPULARITY_SORT) {
      return false;
    }
  }
  return true;
}

function reusableResponseKey(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    url.hash = "";
    if (/\.json$/i.test(url.pathname)) return null;
    if (SOLUSQUARE_PRODUCT_PAGE.test(url.pathname)) return `product\u0000${url.toString()}`;
    if (url.searchParams.get("tri") === "ventes") return `popularity\u0000${url.toString()}`;
    if (url.searchParams.get("tri")) return null;
    if (SOLUSQUARE_LISTING_PAGE.test(url.pathname)) return `listing\u0000${url.toString()}`;
    return null;
  } catch {
    return null;
  }
}

function demandForRequest(
  monitors: Awaited<ReturnType<MonitorStore["listWeeklyDemandMonitors"]>>,
  requested: RequestedMonitor | undefined,
): Awaited<ReturnType<MonitorStore["listWeeklyDemandMonitors"]>> {
  if (!requested) return monitors;
  return monitors.flatMap((monitor) =>
    monitor.monitorId === requested.monitorId
      ? [{ ...monitor, configuration: { sources: requested.sources } }]
      : [],
  );
}

function previousCycleKey(instant: string): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() - 7);
  return isoWeekCycleKey(date.toISOString());
}

function asProduct(record: WeeklyIndicatorRecord): WeeklyProductRecord | null {
  return record.recordKind === "product" ? record : null;
}

function payloadBytes(record: WeeklyProductRecord): number {
  return Buffer.byteLength(JSON.stringify(record.payload));
}

function indicatorScore(record: WeeklyProductRecord): number {
  let score = 0;
  if ((record.payload.colors?.count ?? 0) > 0) score += 1;
  if ((record.payload.variants?.length ?? 0) > 0) score += 1;
  if (record.payload.price?.amount) score += 1;
  if (record.payload.popularity?.some((fact) => fact.complete)) score += 1;
  if ((record.payload.assortment.variantIds?.length ?? 0) > 0) score += 1;
  return score;
}

function representativeOf(records: readonly WeeklyProductRecord[]): WeeklyProductRecord | null {
  const observed = records.filter(
    (record) => record.observationOutcome === "observed" || record.observationOutcome === "conflict",
  );
  observed.sort((left, right) => {
    const byScore = indicatorScore(right) - indicatorScore(left);
    if (byScore !== 0) return byScore;
    return left.familyId.localeCompare(right.familyId);
  });
  return observed[0] ?? null;
}

function summarize(
  base: Omit<
    WeeklyAcquisitionReport,
    | "familiesAcquired"
    | "availabilityCovered"
    | "popularityCovered"
    | "representative"
    | "payloadBytes"
    | "maxPayloadBytes"
    | "publicObservationInserts"
    | "optionalEnrichmentDiagnostics"
  >,
  products: readonly WeeklyProductRecord[],
  optionalEnrichmentDiagnostics: readonly WeeklyOptionalEnrichmentDiagnostic[] = [],
): WeeklyAcquisitionReport {
  const acquired = products.filter(
    (record) => record.observationOutcome === "observed" || record.observationOutcome === "conflict",
  );
  const representative = representativeOf(products);
  const sizes = products.map(payloadBytes);
  return {
    ...base,
    familiesAcquired: acquired.length,
    availabilityCovered: acquired.filter((record) => (record.payload.variants?.length ?? 0) > 0).length,
    popularityCovered: acquired.filter((record) => record.payload.popularity?.some((fact) => fact.complete)).length,
    representative,
    payloadBytes: representative ? payloadBytes(representative) : null,
    maxPayloadBytes: sizes.length > 0 ? Math.max(...sizes) : null,
    publicObservationInserts: weeklyPersistencePlan(products).publicObservationInserts.length,
    optionalEnrichmentDiagnostics: [...optionalEnrichmentDiagnostics],
  };
}

function demandedCategoryUrls(
  monitors: Awaited<ReturnType<MonitorStore["listWeeklyDemandMonitors"]>>,
  registeredSourceId: string,
): Map<string, string> {
  const urls = new Map<string, string>();
  for (const monitor of monitors) {
    if (monitor.plan !== "full") continue;
    for (const source of monitor.configuration.sources) {
      if (source.sourceId !== registeredSourceId) continue;
      collectCategoryUrls(source.selection, urls);
    }
  }
  return urls;
}

function collectCategoryUrls(selection: MonitorSelection, urls: Map<string, string>): void {
  if (selection.mode !== "categories") return;
  for (const url of selection.categoryUrls) {
    try {
      const key = categoryKeyFromUrl(url);
      if (!urls.has(key)) urls.set(key, url);
    } catch {
      // An invalid category URL is not expanded into a catalog walk.
    }
  }
}

async function enumerateCategory(input: {
  adapter: MonitorProductionAdapter;
  categoryUrl: string;
  categoryKey: string;
  registrableDomain: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ complete: boolean; families: ListedFamily[] }> {
  const families: ListedFamily[] = [];
  const seen = new Set<string>();
  const seenResume = new Set<string>();
  let resumeUrl: string | null = null;
  for (let step = 0; step < 500; step += 1) {
    const sent: string | null = resumeUrl;
    const listed = await input.adapter.enumerateScope({
      scope: { kind: "category", canonicalUrl: input.categoryUrl, categoryKey: input.categoryKey },
      registrableDomain: input.registrableDomain,
      fetchPage: input.fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      resumeUrl,
      familyLimit: ATHENA_MONITOR_WORKER_DEFAULTS.batchSize,
      alreadySeen: seen,
    });
    if (!listed.ok) return { complete: false, families };
    const before = families.length;
    for (const family of listed.value.families) {
      if (seen.has(family.familyId)) continue;
      seen.add(family.familyId);
      families.push({ familyId: family.familyId, productUrl: family.productUrl });
    }
    if (listed.value.done) return { complete: true, families };
    const resume = listed.value.resumeUrl;
    const grew = families.length > before;
    if (!resume || (resume === sent && !grew) || (seenResume.has(resume) && !grew)) {
      return { complete: false, families };
    }
    seenResume.add(resume);
    resumeUrl = resume;
  }
  return { complete: false, families };
}

function variantRowsFromStored(facts: readonly WeeklyVariantFact[] | null): SolusquareVariantReading[] | null {
  if (!facts) return null;
  const rows: SolusquareVariantReading[] = [];
  for (const fact of facts) {
    const states = fact.state === "CONFLICTING" ? (fact.values ?? []) : [fact.state];
    for (const state of states) {
      rows.push({
        optionId: fact.optionId,
        ref: fact.ref,
        colorId: fact.colorId,
        explicitUnavailable: state === "UNAVAILABLE" ? true : state === "AVAILABLE" ? false : null,
        hidden: false,
        ...(fact.size ? { size: fact.size } : {}),
      });
    }
  }
  return rows;
}

function mergeCoverage(statuses: readonly WeeklyCoverageStatus[]): WeeklyCoverageStatus | null {
  const settled = statuses.filter((status) => status !== "open");
  if (settled.length === 0) return null;
  if (settled.every((status) => status === "complete")) return "complete";
  if (settled.every((status) => status === "failed")) return "failed";
  return "partial";
}

export async function acquireWeeklySource(input: {
  store: WeeklyStore;
  fetchPage: MonitorPageFetch;
  now: string;
  registeredSourceId: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  clock?: () => string;
  /**
   * Intelligence-job scope. Only this monitor's selected categories are acquired.
   * Absent preserves the autonomous union for V3/V4 research.
   */
  requestedMonitor?: RequestedMonitor;
  /** Test override. Production Shopify requests keep the two-second gap. */
  shopifyRequestGapMs?: number;
  shopifySleep?: (ms: number) => Promise<void>;
}): Promise<WeeklyAcquisitionReport> {
  const cycleKey = isoWeekCycleKey(input.now);
  const ownerId = randomUUID();
  const clock = input.clock ?? (() => new Date().toISOString());
  const requests: string[] = [];
  const optionalEnrichmentDiagnostics: WeeklyOptionalEnrichmentDiagnostic[] = [];
  let heldKey: string | null = null;
  let renewOwnership: () => Promise<void> = async () => undefined;
  const fetchPage: MonitorPageFetch = async (page) => {
    await renewOwnership();
    requests.push(page.url);
    return input.fetchPage(page);
  };
  const empty = (
    action: WeeklyAcquisitionReport["action"],
    reason: WeeklyAcquisitionReport["reason"],
    categoryKeys: string[],
    sourceId: string | null,
    coverageStatus: WeeklyCoverageStatus | null,
    products: readonly WeeklyProductRecord[] = [],
    retryable = false,
  ): WeeklyAcquisitionReport =>
    summarize(
      {
        action,
        reason,
        sourceId,
        registeredSourceId: input.registeredSourceId,
        cycleKey,
        categoryKeys,
        requests,
        popularityScopesComplete: 0,
        popularityScopes: 0,
        coverageStatus,
        retryable,
      },
      products,
    );

  const [monitors, shared] = await Promise.all([
    input.store.listWeeklyDemandMonitors(),
    input.store.getSharedSourceByRegisteredId(input.registeredSourceId),
  ]);
  const demand = demandForRequest(monitors, input.requestedMonitor);
  const sourceActive = sourceEligibleForWeeklyAcquisition({
    registeredSourceId: input.registeredSourceId,
    accessStatus: shared?.accessStatus ?? null,
  });
  const scope = weeklyScopeFromDemandMonitors({
    registeredSourceId: input.registeredSourceId,
    sourceActive,
    monitors: demand,
  });
  if (!scope.acquire || !shared) {
    return empty("skipped", scope.reason, scope.categoryKeys, shared?.id ?? null, null);
  }
  const defined = getMonitorSource(input.registeredSourceId);
  const adapter = productionAdapterFor(input.registeredSourceId);
  if (!defined || !adapter || (adapter.id !== "solusquare" && adapter.id !== "shopify")) {
    return empty("skipped", "inactive_source", [], shared.id, null);
  }
  const sourceId = shared.id;

  const leaseFor = () =>
    new Date(Math.max(Date.parse(input.now), Date.parse(clock())) + WEEKLY_OWNERSHIP_LEASE_MS).toISOString();

  renewOwnership = async () => {
    const key = heldKey;
    if (!key) return;
    const renewed = await input.store.claimWeeklyCycle({
      sourceId,
      registeredSourceId: input.registeredSourceId,
      cycleKey,
      categoryKeys: [key],
      ownerId,
      now: input.now,
      leaseExpiresAt: leaseFor(),
    });
    if (renewed.outcome === "owned") return;
    heldKey = null;
    throw new Error("Weekly cycle is owned by another execution.");
  };

  async function productsFor(keys: readonly string[]): Promise<WeeklyProductRecord[]> {
    const wanted = new Set(keys);
    return (await input.store.listWeeklyProductIndicators(sourceId, cycleKey))
      .map(asProduct)
      .filter(
        (record): record is WeeklyProductRecord =>
          record != null && record.categoryKeys[0] != null && wanted.has(record.categoryKeys[0]),
      );
  }

  async function closeExhausted(manifest: WeeklyManifestRecord): Promise<WeeklyManifestRecord> {
    const key = manifest.categoryKeys[0] ?? "";
    const rows = await productsFor(key ? [key] : []);
    const observed = rows.some(
      (record) => record.observationOutcome === "observed" || record.observationOutcome === "conflict",
    );
    const built = buildWeeklyManifest({
      id: manifest.id,
      sourceId,
      registeredSourceId: input.registeredSourceId,
      cycleKey,
      coverageStatus: observed ? "partial" : "failed",
      categoryKeys: manifest.categoryKeys,
      acquiredAt: manifest.acquiredAt,
      finalizedAt: input.now,
      createdAt: manifest.createdAt,
    });
    const next = qualifyWeeklyRecordForPersistence(built).record;
    try {
      const saved = await input.store.saveWeeklyIndicator(next);
      return saved.record.recordKind === "manifest" ? saved.record : built;
    } catch (error) {
      if (error instanceof MonitorOperationError && error.code === "CONSTRAINT_VIOLATION") {
        const current = await input.store.getWeeklyManifest(sourceId, cycleKey, key);
        if (current?.recordKind === "manifest" && current.finalizedAt) return current;
      }
      throw error;
    }
  }

  const urls = demandedCategoryUrls(demand, input.registeredSourceId);
  const timeoutMs = input.timeoutMs ?? ATHENA_MONITOR_WORKER_DEFAULTS.requestTimeoutMs;
  const covered: Array<{ key: string; status: WeeklyCoverageStatus }> = [];
  const pending: string[] = [];
  for (const key of scope.categoryKeys) {
    const manifest = await input.store.getWeeklyManifest(sourceId, cycleKey, key);
    if (manifest?.recordKind === "manifest" && manifest.finalizedAt) covered.push({ key, status: manifest.coverageStatus });
    else pending.push(key);
  }
  if (pending.length === 0) {
    const keys = covered.map((item) => item.key);
    return empty(
      "reused",
      "reused_v2",
      keys,
      sourceId,
      mergeCoverage(covered.map((item) => item.status)),
      await productsFor(keys),
    );
  }

  try {
    const acquiredKeys: string[] = [];
    const acquiredProducts: WeeklyProductRecord[] = [];
    const acquiredStatuses: WeeklyCoverageStatus[] = [];
    const busyKeys: string[] = [];
    const exhaustedKeys: string[] = [];
    const exhaustedProducts: WeeklyProductRecord[] = [];
    const exhaustedStatuses: WeeklyCoverageStatus[] = [];
    let popularityScopesComplete = 0;
    let popularityScopes = 0;

    for (const key of pending) {
      const claim = await input.store.claimWeeklyCycle({
        sourceId,
        registeredSourceId: input.registeredSourceId,
        cycleKey,
        categoryKeys: [key],
        ownerId,
        now: input.now,
        leaseExpiresAt: leaseFor(),
      });
      if (claim.outcome === "finalized") {
        covered.push({ key, status: claim.record.coverageStatus });
        continue;
      }
      if (claim.outcome === "busy") {
        busyKeys.push(key);
        continue;
      }
      if (claim.outcome === "exhausted") {
        const closed = await closeExhausted(claim.record);
        exhaustedKeys.push(key);
        exhaustedStatuses.push(closed.coverageStatus);
        exhaustedProducts.push(...(await productsFor([key])));
        continue;
      }

      heldKey = key;
      const categoryUrl = urls.get(key);
      const keptRows = (await productsFor([key])).filter((record) => record.finalizedAt != null);
      const keptByFamily = new Map(keptRows.map((record) => [record.familyId, record]));
      const sharedByFamily = new Map<string, WeeklyProductRecord>();
      for (const record of (await input.store.listWeeklyProductIndicators(sourceId, cycleKey))
        .map(asProduct)
        .filter((row): row is WeeklyProductRecord => row != null && row.finalizedAt != null)) {
        if (record.categoryKeys[0] === key) continue;
        if (record.observationOutcome !== "observed" && record.observationOutcome !== "conflict") continue;
        if (!sharedByFamily.has(record.familyId)) sharedByFamily.set(record.familyId, record);
      }

      const families = new Map<string, ListedFamily>();
      let listingComplete = categoryUrl != null;
      const walks: PopularityWalkCards[] = [];
      let defaultWalk: DefaultListingWalk | null = null;
      let shopifyDiagnostic: ReturnType<typeof shopifyCoverageDiagnostic> | null = null;
      const shopifyConfig = adapter.id === "shopify" ? shopifyConfigFor(input.registeredSourceId) : null;
      if (categoryUrl && adapter.id === "shopify") {
        if (!shopifyConfig) listingComplete = false;
        else {
          const walked = await readShopifyCategory({
            config: shopifyConfig,
            categoryUrl,
            scopeKey: key,
            acquiredAt: input.now,
            fetchPage,
            timeoutMs,
            signal: input.signal,
            requestGapMs: input.shopifyRequestGapMs,
            sleep: input.shopifySleep,
          });
          if (!walked.json.complete) listingComplete = false;
          if (categoryUrl.startsWith("https://")) {
            shopifyDiagnostic = shopifyCoverageDiagnostic({ categoryUrl, acquisition: walked });
          }
          for (const product of walked.products) {
            if (!families.has(product.productId)) {
              families.set(product.productId, {
                familyId: product.productId,
                productUrl: product.productUrl,
                hydrated: product,
              });
            }
          }
          if (walked.storefront.popularity) walks.push(walked.storefront.popularity);
        }
      } else if (categoryUrl && input.registeredSourceId === "armand-thiery") {
        const walked = await readArmandThieryListing({
          startUrl: categoryUrl,
          categoryKey: key,
          registrableDomain: defined.registrableDomain,
          fetchPage,
          timeoutMs,
          signal: input.signal,
          resumeUrl: null,
          familyLimit: Number.MAX_SAFE_INTEGER,
          alreadySeen: new Set<string>(),
          acquiredAt: input.now,
        });
        if (!walked.done) listingComplete = false;
        for (const family of walked.families) {
          if (!families.has(family.familyId)) families.set(family.familyId, family);
        }
        if (walked.popularity) walks.push(walked.popularity);
      } else if (categoryUrl) {
        const defaultListingPages: Array<{ url: string; finalUrl: string; bodyText: string }> = [];
        const listingFetch: MonitorPageFetch =
          input.registeredSourceId === "toscane"
            ? async (page) => {
                const result = await fetchPage(page);
                if (result.ok && result.bodyText && isDefaultSolusquareListingUrl(page.url)) {
                  defaultListingPages.push({
                    url: page.url,
                    finalUrl: result.finalUrl,
                    bodyText: result.bodyText,
                  });
                }
                return result;
              }
            : fetchPage;
        const listed = await enumerateCategory({
          adapter,
          categoryUrl,
          categoryKey: key,
          registrableDomain: defined.registrableDomain,
          fetchPage: listingFetch,
          timeoutMs,
          signal: input.signal,
        });
        if (!listed.complete) listingComplete = false;
        for (const family of listed.families) {
          if (!families.has(family.familyId)) families.set(family.familyId, family);
        }
        if (input.registeredSourceId === "toscane") {
          defaultWalk = {
            scopeKey: key,
            acquiredAt: input.now,
            complete: listed.complete,
            defaultSortValidated: defaultSortValidatedFromListingPages(defaultListingPages),
            familyIds: listed.families.map((family) => family.familyId),
          };
        }
        walks.push(
          await readSolusquarePopularityListing({
            categoryUrl,
            scopeKey: key,
            registrableDomain: defined.registrableDomain,
            fetchPage,
            timeoutMs,
            signal: input.signal,
            acquiredAt: input.now,
          }),
        );
      }
      popularityScopesComplete += walks.filter((walk) => walk.complete && walk.sortValidated).length;
      popularityScopes += walks.length;

      const priorRows = (await input.store.listWeeklyProductIndicators(sourceId, previousCycleKey(input.now)))
        .map(asProduct)
        .filter((record): record is WeeklyProductRecord => record != null && record.categoryKeys[0] === key);
      const priorByFamily = new Map(priorRows.map((record) => [record.familyId, record]));
      const failures: ListedFamily[] = [];
      const observed: Array<{ recordInput: Parameters<typeof weeklyProductFromObserved>[0] }> = [];

      for (const family of families.values()) {
        if (keptByFamily.get(family.familyId)?.finalizedAt) continue;
        const sharedPage = sharedByFamily.get(family.familyId);
        let canonicalUrl = family.productUrl;
        let colorIds: string[] | null = null;
        let colourReadings: SolusquareColourReading[] | null = null;
        let colorLabels: WeeklyProductRecord["payload"]["colorLabels"] | null = null;
        let priceAmount: string | number | null = null;
        let currency: string | null = null;
        let priceSpan: { minAmount: string; maxAmount: string } | null = null;
        let referenceAmount: string | number | null = null;
        let referenceMeaning: WeeklyReferenceMeaning | null = null;
        let variantRows: SolusquareVariantReading[] | null = null;
        const hydrated = family.hydrated;
        if (hydrated) {
          canonicalUrl = hydrated.productUrl;
          colorIds = hydrated.colorIds;
          priceAmount = hydrated.sharedPriceAmount;
          currency = hydrated.currency;
          priceSpan = hydrated.priceEvidence.kind === "range" ? hydrated.priceEvidence : null;
          variantRows = hydrated.variantRows;
          if (hydrated.sharedCompareAtAmount && hydrated.sharedPriceAmount && hydrated.currency) {
            referenceAmount = hydrated.sharedCompareAtAmount;
            referenceMeaning = "compare_at";
          }
        } else if (sharedPage) {
          canonicalUrl = sharedPage.canonicalUrl.startsWith("https://") ? sharedPage.canonicalUrl : family.productUrl;
          colorIds = sharedPage.payload.colors?.ids ?? null;
          colorLabels = sharedPage.payload.colorLabels ?? null;
          priceAmount = sharedPage.payload.price?.amount ?? null;
          currency = sharedPage.payload.price?.currency ?? null;
          variantRows = variantRowsFromStored(sharedPage.payload.variants);
          if (sharedPage.payload.price?.referenceAmount && sharedPage.payload.price.referenceMeaning) {
            referenceAmount = sharedPage.payload.price.referenceAmount;
            referenceMeaning = sharedPage.payload.price.referenceMeaning;
          }
        } else {
          const page = await fetchPage({
            url: family.productUrl,
            registrableDomain: defined.registrableDomain,
            timeoutMs,
            signal: input.signal,
          });
          const parsed = page.ok && page.bodyText ? parseSolusquareProduct(page.bodyText, page.finalUrl, input.now) : null;
          const familyId = parsed ? (parsed.htmlProdId ?? parsed.urlProdId) : null;
          if (!parsed || familyId !== family.familyId) {
            failures.push(family);
            continue;
          }
          canonicalUrl = parsed.family.productUrl.startsWith("https://") ? parsed.family.productUrl : family.productUrl;
          colorIds = parsed.family.colorPatternIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
          colourReadings = parsed.colours;
          priceAmount = parsed.family.price;
          currency = parsed.family.currency;
          variantRows = parsed.variants;
          if (parsed.originalPrice != null && parsed.family.currency) {
            referenceAmount = parsed.originalPrice;
            referenceMeaning = "previous_price";
          }
        }
        const popularity: WeeklyPopularityFact[] = [];
        for (const walk of walks) {
          const fact = popularityFactForFamily(walk, family.familyId, adapter.id === "shopify" ? "product_card" : "color_card");
          if (fact) popularity.push(fact);
        }
        const defaultPosition: WeeklyDefaultPositionFact | null = defaultWalk
          ? defaultPositionFactForFamily(defaultWalk, family.familyId)
          : null;
        observed.push({
          recordInput: {
            id: randomUUID(),
            sourceId,
            registeredSourceId: input.registeredSourceId,
            familyId: family.familyId,
            canonicalUrl,
            cycleKey,
            acquiredAt: input.now,
            categoryKeys: [key],
            coverageStatus: "complete",
            colorIds,
            colourReadings,
            colorLabels,
            priceAmount,
            currency,
            priceSpan,
            referenceAmount,
            referenceMeaning,
            variantRows,
            popularity,
            defaultPosition,
            prior: priorByFamily.get(family.familyId) ?? null,
            finalizedAt: input.now,
            createdAt: input.now,
          },
        });
      }

      const keptFailed = [...keptByFamily.values()].filter((record) => record.observationOutcome === "failed").length;
      const keptObserved = [...keptByFamily.values()].filter(
        (record) => record.observationOutcome === "observed" || record.observationOutcome === "conflict",
      ).length;
      const coverageStatus: Exclude<WeeklyCoverageStatus, "open" | "missed"> =
        !listingComplete || failures.length > 0 || keptFailed > 0
          ? observed.length + keptObserved > 0
            ? "partial"
            : "failed"
          : "complete";
      const products: WeeklyProductRecord[] = observed.map((entry) =>
        weeklyProductFromObserved({ ...entry.recordInput, coverageStatus }),
      );
      for (const family of failures) {
        products.push(
          weeklyProductFromFailed({
            id: randomUUID(),
            sourceId,
            registeredSourceId: input.registeredSourceId,
            familyId: family.familyId,
            canonicalUrl: family.productUrl,
            cycleKey,
            categoryKeys: [key],
            coverageStatus: coverageStatus === "failed" ? "failed" : "partial",
            createdAt: input.now,
            finalizedAt: input.now,
          }),
        );
      }
      if (coverageStatus === "complete") {
        const priorIds = priorRows
          .filter((record) => record.observationOutcome === "observed" || record.observationOutcome === "conflict")
          .map((record) => record.familyId);
        for (const familyId of missingFamilyIds({
          coverageStatus,
          priorFamilyIds: priorIds,
          currentFamilyIds: [...families.keys()],
        })) {
          const prior = priorByFamily.get(familyId);
          if (!prior || keptByFamily.has(familyId)) continue;
          products.push(
            buildMissingProductRecord({
              id: randomUUID(),
              sourceId,
              registeredSourceId: input.registeredSourceId,
              familyId,
              canonicalUrl: prior.canonicalUrl,
              cycleKey,
              categoryKeys: [key],
              coverageStatus: "complete",
              createdAt: input.now,
              finalizedAt: input.now,
            }),
          );
        }
      }

      const fresh = products.filter((record) => !keptByFamily.has(record.familyId));
      for (let index = 0; index < fresh.length; index += 1) {
        const qualified = qualifyWeeklyRecordForPersistence(fresh[index]!);
        if (qualified.record.recordKind === "product") {
          fresh[index] = qualified.record;
        }
        if (qualified.diagnostic) {
          optionalEnrichmentDiagnostics.push(qualified.diagnostic);
          console.info(
            "[ATHENA_MONITOR_WEEKLY] optional_enrichment_withheld",
            weeklyOptionalEnrichmentLogFields(qualified.diagnostic),
          );
        }
        if (qualified.capacityDiagnostic) {
          console.info(
            "[ATHENA_MONITOR_WEEKLY] capacity_qualification_unresolved",
            weeklyCapacityLogFields(qualified.capacityDiagnostic),
          );
        }
        rejectOversizedWeeklyPayload(qualified.record);
        assertWeeklyRecord(qualified.record);
      }
      for (const record of fresh) {
        try {
          await input.store.saveWeeklyIndicator(record);
        } catch (error) {
          if (!(error instanceof MonitorOperationError) || error.code !== "CONSTRAINT_VIOLATION") throw error;
          const kept = (await productsFor([key])).find(
            (row) => row.familyId === record.familyId && row.finalizedAt != null,
          );
          if (!kept) throw error;
        }
      }
      await renewOwnership();
      const qualifiedManifest = qualifyWeeklyRecordForPersistence(
        buildWeeklyManifest({
          id: claim.record.id,
          sourceId,
          registeredSourceId: input.registeredSourceId,
          cycleKey,
          coverageStatus,
          categoryKeys: [key],
          acquiredAt: observed.length + keptObserved > 0 ? input.now : null,
          finalizedAt: input.now,
          createdAt: claim.record.createdAt,
          coverageDiagnostic: shopifyDiagnostic,
        }),
      );
      if (qualifiedManifest.capacityDiagnostic) {
        console.info(
          "[ATHENA_MONITOR_WEEKLY] capacity_qualification_unresolved",
          weeklyCapacityLogFields(qualifiedManifest.capacityDiagnostic),
        );
      }
      const manifest = await input.store.saveWeeklyIndicator(qualifiedManifest.record);
      heldKey = null;
      acquiredKeys.push(key);
      acquiredStatuses.push(manifest.record.coverageStatus);
      acquiredProducts.push(...keptByFamily.values(), ...fresh);
    }

    if (acquiredKeys.length === 0) {
      if (busyKeys.length > 0) {
        return empty("skipped", "ownership_held", busyKeys, sourceId, "open", [], true);
      }
      if (exhaustedKeys.length > 0) {
        return empty(
          "skipped",
          "retry_exhausted",
          exhaustedKeys,
          sourceId,
          mergeCoverage(exhaustedStatuses),
          exhaustedProducts,
        );
      }
      const keys = covered.map((item) => item.key);
      return empty(
        "reused",
        "reused_v2",
        keys,
        sourceId,
        mergeCoverage(covered.map((item) => item.status)),
        await productsFor(keys),
      );
    }
    return summarize(
      {
        action: "acquired",
        reason: "selected_categories",
        sourceId,
        registeredSourceId: input.registeredSourceId,
        cycleKey,
        categoryKeys: acquiredKeys,
        requests,
        popularityScopesComplete,
        popularityScopes,
        coverageStatus: mergeCoverage(acquiredStatuses),
        retryable: busyKeys.length > 0,
      },
      acquiredProducts,
      optionalEnrichmentDiagnostics,
    );
  } catch (error) {
    const key = heldKey;
    heldKey = null;
    if (key) {
      await input.store.releaseWeeklyCycle({
        sourceId,
        cycleKey,
        categoryKey: key,
        ownerId,
        now: input.now,
      });
    }
    throw error;
  }
}
