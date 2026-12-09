/**
 * One weekly source pass for the five Fashion indicators.
 * Uses the existing category enumerator, popularity walk, and weekly store.
 * A fresh V1 public observation is not variant evidence and does not skip a fetch.
 * A finalized V2 cycle is reused across customers. This module does not schedule
 * a worker and does not insert a V1 public observation.
 */

import { randomUUID } from "node:crypto";

import type { MonitorPageFetch, MonitorProductionAdapter } from "@/services/monitor/monitorAdapter";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { ATHENA_MONITOR_WORKER_DEFAULTS } from "@/services/monitor/monitorRuntime";
import { productionAdapterFor } from "@/services/monitor/monitorRegistry";
import { getMonitorSource } from "@/services/monitor/monitorSources";
import { readSolusquarePopularityListing } from "@/services/monitor/solusquareAdapter";
import { parseSolusquareProduct } from "@/services/monitor/solusquareProduct";
import type { MonitorSelection } from "@/services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  buildMissingProductRecord,
  buildWeeklyManifest,
  isoWeekCycleKey,
  missingFamilyIds,
  popularityFactForFamily,
  sourceEligibleForWeeklyAcquisition,
  weeklyPersistencePlan,
  weeklyProductFromFailed,
  weeklyProductFromObserved,
  weeklyScopeFromDemandMonitors,
  type WeeklyCoverageStatus,
  type WeeklyIndicatorRecord,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
} from "@/services/monitor/wsi/weeklyIndicator";

type WeeklyStore = Pick<
  MonitorStore,
  | "getSharedSourceByRegisteredId"
  | "listWeeklyDemandMonitors"
  | "getWeeklyManifest"
  | "listWeeklyProductIndicators"
  | "saveWeeklyIndicator"
>;

export type WeeklyAcquisitionReport = {
  action: "skipped" | "acquired" | "reused";
  reason: "inactive_source" | "no_eligible_demand" | "selected_categories" | "reused_v2" | "finalized_scope";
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
};

type ListedFamily = { familyId: string; productUrl: string };

function previousCycleKey(instant: string): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() - 7);
  return isoWeekCycleKey(date.toISOString());
}

function covers(stored: readonly string[], demanded: readonly string[]): boolean {
  const have = new Set(stored);
  return demanded.every((key) => have.has(key));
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
  >,
  products: readonly WeeklyProductRecord[],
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

export async function acquireWeeklySource(input: {
  store: WeeklyStore;
  fetchPage: MonitorPageFetch;
  now: string;
  registeredSourceId: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<WeeklyAcquisitionReport> {
  const cycleKey = isoWeekCycleKey(input.now);
  const requests: string[] = [];
  const fetchPage: MonitorPageFetch = async (page) => {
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
      },
      products,
    );

  const [monitors, shared] = await Promise.all([
    input.store.listWeeklyDemandMonitors(),
    input.store.getSharedSourceByRegisteredId(input.registeredSourceId),
  ]);
  const sourceActive = sourceEligibleForWeeklyAcquisition({
    registeredSourceId: input.registeredSourceId,
    accessStatus: shared?.accessStatus ?? null,
  });
  const scope = weeklyScopeFromDemandMonitors({
    registeredSourceId: input.registeredSourceId,
    sourceActive,
    monitors,
  });
  if (!scope.acquire || !shared) {
    return empty("skipped", scope.reason, scope.categoryKeys, shared?.id ?? null, null);
  }
  const defined = getMonitorSource(input.registeredSourceId);
  const adapter = productionAdapterFor(input.registeredSourceId);
  if (!defined || !adapter || adapter.id !== "solusquare") {
    return empty("skipped", "inactive_source", [], shared.id, null);
  }

  const existingManifest = await input.store.getWeeklyManifest(shared.id, cycleKey);
  if (
    existingManifest?.recordKind === "manifest" &&
    existingManifest.finalizedAt &&
    covers(existingManifest.categoryKeys, scope.categoryKeys)
  ) {
    const stored = (await input.store.listWeeklyProductIndicators(shared.id, cycleKey))
      .map(asProduct)
      .filter((record): record is WeeklyProductRecord => record != null);
    return empty("reused", "reused_v2", existingManifest.categoryKeys, shared.id, existingManifest.coverageStatus, stored);
  }
  if (existingManifest?.recordKind === "manifest" && existingManifest.finalizedAt) {
    return empty("skipped", "finalized_scope", scope.categoryKeys, shared.id, existingManifest.coverageStatus);
  }

  const timeoutMs = input.timeoutMs ?? ATHENA_MONITOR_WORKER_DEFAULTS.requestTimeoutMs;
  await input.store.saveWeeklyIndicator(
    buildWeeklyManifest({
      id: randomUUID(),
      sourceId: shared.id,
      registeredSourceId: input.registeredSourceId,
      cycleKey,
      coverageStatus: "open",
      categoryKeys: scope.categoryKeys,
      createdAt: input.now,
    }),
  );

  const urls = demandedCategoryUrls(monitors, input.registeredSourceId);
  const families = new Map<string, ListedFamily>();
  let listingComplete = true;
  const walks: Awaited<ReturnType<typeof readSolusquarePopularityListing>>[] = [];
  for (const key of scope.categoryKeys) {
    const categoryUrl = urls.get(key);
    if (!categoryUrl) {
      listingComplete = false;
      continue;
    }
    const listed = await enumerateCategory({
      adapter,
      categoryUrl,
      categoryKey: key,
      registrableDomain: defined.registrableDomain,
      fetchPage,
      timeoutMs,
      signal: input.signal,
    });
    if (!listed.complete) listingComplete = false;
    for (const family of listed.families) {
      if (!families.has(family.familyId)) families.set(family.familyId, family);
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

  const popularityScopesComplete = walks.filter((walk) => walk.complete && walk.sortValidated).length;
  const priorRows = (await input.store.listWeeklyProductIndicators(shared.id, previousCycleKey(input.now)))
    .map(asProduct)
    .filter((record): record is WeeklyProductRecord => record != null);
  const priorByFamily = new Map(priorRows.map((record) => [record.familyId, record]));
  const failures: ListedFamily[] = [];
  const observed: Array<{ family: ListedFamily; recordInput: Parameters<typeof weeklyProductFromObserved>[0] }> = [];

  for (const family of families.values()) {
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
    const popularity: WeeklyPopularityFact[] = [];
    for (const walk of walks) {
      const fact = popularityFactForFamily(walk, family.familyId);
      if (fact) popularity.push(fact);
    }
    const colorIds = parsed.family.colorPatternIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    observed.push({
      family,
      recordInput: {
        id: randomUUID(),
        sourceId: shared.id,
        registeredSourceId: input.registeredSourceId,
        familyId: family.familyId,
        canonicalUrl: parsed.family.productUrl.startsWith("https://") ? parsed.family.productUrl : family.productUrl,
        cycleKey,
        acquiredAt: input.now,
        categoryKeys: scope.categoryKeys,
        coverageStatus: "complete",
        colorIds,
        priceAmount: parsed.family.price,
        currency: parsed.family.currency,
        variantRows: parsed.variants,
        popularity,
        prior: priorByFamily.get(family.familyId) ?? null,
        finalizedAt: input.now,
        createdAt: input.now,
      },
    });
  }

  const coverageStatus: Exclude<WeeklyCoverageStatus, "open" | "missed"> =
    !listingComplete || failures.length > 0 ? (observed.length > 0 ? "partial" : "failed") : "complete";
  const products: WeeklyProductRecord[] = observed.map((entry) =>
    weeklyProductFromObserved({ ...entry.recordInput, coverageStatus }),
  );
  for (const family of failures) {
    products.push(
      weeklyProductFromFailed({
        id: randomUUID(),
        sourceId: shared.id,
        registeredSourceId: input.registeredSourceId,
        familyId: family.familyId,
        canonicalUrl: family.productUrl,
        cycleKey,
        categoryKeys: scope.categoryKeys,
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
      if (!prior) continue;
      products.push(
        buildMissingProductRecord({
          id: randomUUID(),
          sourceId: shared.id,
          registeredSourceId: input.registeredSourceId,
          familyId,
          canonicalUrl: prior.canonicalUrl,
          cycleKey,
          categoryKeys: scope.categoryKeys,
          coverageStatus: "complete",
          createdAt: input.now,
          finalizedAt: input.now,
        }),
      );
    }
  }

  for (const record of products) {
    if (payloadBytes(record) > WEEKLY_PAYLOAD_MAX_BYTES) {
      throw new MonitorOperationError("CONSTRAINT_VIOLATION", "Weekly payload is not accepted.");
    }
    assertWeeklyRecord(record);
  }
  for (const record of products) {
    await input.store.saveWeeklyIndicator(record);
  }
  const manifest = await input.store.saveWeeklyIndicator(
    buildWeeklyManifest({
      id: randomUUID(),
      sourceId: shared.id,
      registeredSourceId: input.registeredSourceId,
      cycleKey,
      coverageStatus,
      categoryKeys: scope.categoryKeys,
      acquiredAt: observed.length > 0 ? input.now : null,
      finalizedAt: input.now,
      createdAt: input.now,
    }),
  );

  return summarize(
    {
      action: "acquired",
      reason: "selected_categories",
      sourceId: shared.id,
      registeredSourceId: input.registeredSourceId,
      cycleKey,
      categoryKeys: manifest.record.categoryKeys,
      requests,
      popularityScopesComplete,
      popularityScopes: walks.length,
      coverageStatus: manifest.record.coverageStatus,
    },
    products.filter(asProduct),
  );
}
