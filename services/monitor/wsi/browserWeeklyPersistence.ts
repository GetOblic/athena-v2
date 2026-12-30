/**
 * Organization-scoped weekly baseline for browser-assisted SFRA evidence.
 * A partial execution is not written. It cannot replace a complete baseline,
 * invent missing products, or finalize a popularity rank.
 * A later complete execution in the same tenant reuses one compatible baseline.
 * Private persistence runs only when this process has
 * ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES set to the exact value "on".
 */

import type { CategoryCoverageDiagnostic } from "@/lib/monitor/coverageDiagnostic";
import { isCoverageReason, parseCategoryCoverageDiagnostic } from "@/lib/monitor/coverageDiagnostic";
import { isBrowserCompanionJob } from "@/services/monitor/monitorAcquisition";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import type { MonitorJob, MonitorObservation, MonitorSelection } from "@/services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import { browserSfraCapability } from "@/services/monitor/wsi/browserSfraCapabilities";
import {
  popularityFactFromEvidence,
  type BrowserFamilyEvidence,
} from "@/services/monitor/wsi/browserCompanionEvidence";
import {
  buildMissingProductRecord,
  buildWeeklyManifest,
  isoWeekCycleKey,
  missingFamilyIds,
  weeklyCategoryKey,
  weeklyProductFromObserved,
  qualifyWeeklyRecordForPersistence,
  weeklyOptionalEnrichmentLogFields,
  weeklyCapacityLogFields,
  type WeeklyIndicatorRecord,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "@/services/monitor/wsi/weeklyIndicator";

export const ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV = "ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES";

/** Exact "on" enables private browser weekly writes. Any other value leaves them off. */
export function privateWeeklyWritesEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV] === "on";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type BrowserWeeklyWrite =
  | { action: "skipped" }
  | { action: "reused" }
  | { action: "established"; records: number };

function canonicalWeeklyVariants(variants: readonly WeeklyVariantFact[] | null | undefined): WeeklyVariantFact[] | null {
  if (!variants) return null;
  return variants.map((variant) => ({
    optionId: variant.optionId,
    ref: variant.ref,
    colorId: variant.colorId,
    state: variant.state,
    ...(variant.lengthId ? { lengthId: variant.lengthId } : {}),
    ...(variant.size ? { size: variant.size } : {}),
    ...(variant.values ? { values: [...variant.values] } : {}),
  }));
}

export function browserEvidenceOf(observation: MonitorObservation): BrowserFamilyEvidence | null {
  const payload = observation.payload as MonitorObservation["payload"] & { browserEvidence?: BrowserFamilyEvidence };
  const evidence = payload.browserEvidence;
  if (!evidence || evidence.v !== 1) return null;
  return evidence;
}

export function previousIsoWeek(instant: string): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() - 7);
  return isoWeekCycleKey(date.toISOString());
}

function assertServerOrganization(organizationId: string): string {
  if (!UUID.test(organizationId)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Organization scope is missing.");
  }
  return organizationId;
}

function diagnosticFrom(report: {
  categoryUrl?: unknown;
  reason?: unknown;
  pagesRead?: unknown;
  declaredListingCount?: unknown;
  enumeratedProductLinks?: unknown;
}): CategoryCoverageDiagnostic | null {
  return parseCategoryCoverageDiagnostic(report);
}

/**
 * A partial, failed, blocked, or interrupted browser execution is projected
 * from its own observations. A completed category baseline stays on the weekly rows.
 */
export function selectedExecutionOwnsPointInTimeEvidence(
  job: Pick<MonitorJob, "status" | "progress" | "sourceCoverage" | "claimedBy">,
): boolean {
  if (!isBrowserCompanionJob(job)) return false;
  const coverage = job.progress.coverageClass ?? null;
  if (
    job.status === "completed" &&
    coverage !== "partial_sample" &&
    coverage !== "interrupted" &&
    job.sourceCoverage.length > 0 &&
    job.sourceCoverage.every((source) => source.status === "completed" && source.discoveryStatus === "completed")
  ) {
    return false;
  }
  return (
    job.status === "partial" ||
    job.status === "failed" ||
    job.status === "blocked" ||
    job.status === "cancelled" ||
    coverage === "partial_sample" ||
    coverage === "interrupted"
  );
}

function sameOrganization(record: { organizationId?: string | null }, organizationId: string): boolean {
  return (record.organizationId ?? null) === organizationId;
}

/**
 * Weekly eligibility stays the caller's complete flag.
 * That flag is listing discovery completeness: every selected category reached a natural listing end.
 * Product-family rows are only families that were collected. A later complete week records an absent prior family as missing.
 * Observed color and variant coverage is copied. UNKNOWN and CONFLICTING stay those states and are not treated as available or unavailable.
 * Popularity listing completeness is optional. A rejected or incomplete ranking stores no rank and does not block the baseline.
 * A finalized complete manifest for the same organization, source, week, and category is reused. Another organization does not read it.
 */
export async function persistBrowserWeeklyBaseline(input: {
  store: MonitorStore;
  organizationId: string;
  registeredSourceId: string;
  selection: MonitorSelection;
  observations: readonly MonitorObservation[];
  reports: readonly {
    categoryUrl?: unknown;
    reason?: unknown;
    pagesRead?: unknown;
    declaredListingCount?: unknown;
    enumeratedProductLinks?: unknown;
    naturalEnd?: unknown;
  }[];
  now: string;
  complete: boolean;
}): Promise<BrowserWeeklyWrite> {
  if (!privateWeeklyWritesEnabled()) return { action: "skipped" };
  const capability = browserSfraCapability(input.registeredSourceId);
  if (!capability?.v2Enabled || !input.complete) return { action: "skipped" };
  const explicit = input.reports.some((report) => isCoverageReason(report.reason)) || input.observations.some(browserEvidenceOf);
  if (!explicit) return { action: "skipped" };
  const organizationId = assertServerOrganization(input.organizationId);
  const shared = await input.store.getSharedSourceByRegisteredId(input.registeredSourceId);
  if (!shared) return { action: "skipped" };
  if (input.selection.mode !== "categories") return { action: "skipped" };
  const cycleKey = isoWeekCycleKey(input.now);
  const priorKey = previousIsoWeek(input.now);
  let records = 0;
  let reused = false;
  for (const categoryUrl of input.selection.categoryUrls) {
    let categoryKey: string;
    try {
      categoryKey = categoryKeyFromUrl(categoryUrl);
    } catch {
      continue;
    }
    const existing = await input.store.getWeeklyManifest(shared.id, cycleKey, categoryKey, organizationId);
    if (
      existing?.recordKind === "manifest" &&
      existing.finalizedAt &&
      existing.coverageStatus === "complete" &&
      sameOrganization(existing, organizationId)
    ) {
      reused = true;
      continue;
    }
    const report = input.reports.find((item) => {
      if (typeof item.categoryUrl !== "string") return false;
      try {
        return categoryKeyFromUrl(item.categoryUrl) === categoryKey;
      } catch {
        return false;
      }
    });
    const diagnostic = report ? diagnosticFrom(report) : null;
    const rows = input.observations.filter((observation) => observation.categoryIds.includes(categoryKey));
    const priorManifest = await input.store.getWeeklyManifest(shared.id, priorKey, categoryKey, organizationId);
    const priorComplete = priorManifest?.recordKind === "manifest" && priorManifest.coverageStatus === "complete";
    const priorProducts = priorComplete
      ? (await input.store.listWeeklyProductIndicators(shared.id, priorKey, organizationId)).filter(
          (record): record is WeeklyProductRecord =>
            record.recordKind === "product" &&
            sameOrganization(record, organizationId) &&
            record.categoryKeys[0] === categoryKey &&
            record.coverageStatus === "complete",
        )
      : [];
    const priorByFamily = new Map(priorProducts.map((record) => [record.familyId, record]));
    const currentIds: string[] = [];
    for (const observation of rows) {
      const evidence = browserEvidenceOf(observation);
      const popularity = popularityFactFromEvidence({
        evidence: capability.popularity === "supported" ? (evidence?.popularity ?? null) : null,
        scopeKey: categoryKey,
        acquiredAt: observation.observedAt,
        categoryComplete: true,
      });
      const record = weeklyProductFromObserved({
        id: crypto.randomUUID(),
        sourceId: shared.id,
        registeredSourceId: input.registeredSourceId,
        organizationId,
        familyId: observation.familyId,
        canonicalUrl: observation.productUrl,
        cycleKey,
        acquiredAt: observation.observedAt,
        categoryKeys: [categoryKey],
        coverageStatus: "complete",
        colorIds: observation.payload.colorPatternIds,
        priceAmount: observation.payload.price.amount,
        currency: observation.payload.price.currency,
        variantRows: null,
        variants: capability.variantAvailability ? canonicalWeeklyVariants(evidence?.variants) : null,
        popularity: popularity ? [popularity] : null,
        prior: priorByFamily.get(observation.familyId) ?? null,
        finalizedAt: input.now,
        createdAt: input.now,
      });
      const qualified = qualifyWeeklyRecordForPersistence(record);
      if (qualified.diagnostic) {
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
      await input.store.saveWeeklyIndicator(qualified.record);
      currentIds.push(observation.familyId);
      records += 1;
    }
    if (priorComplete) {
      for (const familyId of missingFamilyIds({
        coverageStatus: "complete",
        priorFamilyIds: priorProducts.map((record) => record.familyId),
        currentFamilyIds: currentIds,
      })) {
        const prior = priorByFamily.get(familyId);
        if (!prior) continue;
        const missing = qualifyWeeklyRecordForPersistence(
          buildMissingProductRecord({
            id: crypto.randomUUID(),
            sourceId: shared.id,
            registeredSourceId: input.registeredSourceId,
            organizationId,
            familyId,
            canonicalUrl: prior.canonicalUrl,
            cycleKey,
            categoryKeys: [categoryKey],
            coverageStatus: "complete",
            createdAt: input.now,
            finalizedAt: input.now,
          }),
        );
        if (missing.capacityDiagnostic) {
          console.info(
            "[ATHENA_MONITOR_WEEKLY] capacity_qualification_unresolved",
            weeklyCapacityLogFields(missing.capacityDiagnostic),
          );
        }
        await input.store.saveWeeklyIndicator(missing.record);
        records += 1;
      }
    }
    const manifest = buildWeeklyManifest({
      id: crypto.randomUUID(),
      sourceId: shared.id,
      registeredSourceId: input.registeredSourceId,
      organizationId,
      cycleKey,
      coverageStatus: "complete",
      categoryKeys: [categoryKey],
      acquiredAt: input.now,
      finalizedAt: input.now,
      createdAt: input.now,
      coverageDiagnostic: diagnostic,
    });
    weeklyCategoryKey(manifest.categoryKeys);
    const qualifiedManifest = qualifyWeeklyRecordForPersistence(manifest);
    if (qualifiedManifest.capacityDiagnostic) {
      console.info(
        "[ATHENA_MONITOR_WEEKLY] capacity_qualification_unresolved",
        weeklyCapacityLogFields(qualifiedManifest.capacityDiagnostic),
      );
    }
    await input.store.saveWeeklyIndicator(qualifiedManifest.record);
    records += 1;
  }
  if (records === 0 && reused) return { action: "reused" };
  if (records === 0) return { action: "skipped" };
  return { action: "established", records };
}

/** In-memory point-in-time rows. They are not saved and cannot form a weekly delta. */
export function pointInTimeBrowserProducts(input: {
  registeredSourceId: string;
  organizationId: string;
  observations: readonly MonitorObservation[];
  now: string;
  /** Used only when the observation itself has no stored category and the execution selected one category. */
  fallbackCategoryKeys?: readonly string[];
  idFor?: () => string;
}): WeeklyProductRecord[] {
  const capability = browserSfraCapability(input.registeredSourceId);
  if (!capability?.v2Enabled) return [];
  const nextId = input.idFor;
  const ordered = [...input.observations].sort(
    (left, right) =>
      left.familyId.localeCompare(right.familyId) ||
      left.observedAt.localeCompare(right.observedAt) ||
      left.id.localeCompare(right.id),
  );
  const records: WeeklyProductRecord[] = [];
  for (const observation of ordered) {
    if (observation.organizationId !== input.organizationId) continue;
    const evidence = browserEvidenceOf(observation);
    if (!evidence) continue;
    const storedCategory = observation.categoryIds.find((key) => key.trim().length > 0) ?? null;
    const categoryKey =
      storedCategory ?? (input.fallbackCategoryKeys?.length === 1 ? input.fallbackCategoryKeys[0] : null);
    if (!categoryKey) continue;
    const acquiredAt = observation.observedAt.trim() ? observation.observedAt : input.now;
    records.push(
      weeklyProductFromObserved({
        id: nextId ? nextId() : observation.id,
        sourceId: observation.sourceId,
        registeredSourceId: input.registeredSourceId,
        organizationId: input.organizationId,
        familyId: observation.familyId,
        canonicalUrl: observation.productUrl,
        cycleKey: isoWeekCycleKey(acquiredAt),
        acquiredAt,
        categoryKeys: [categoryKey],
        coverageStatus: "partial",
        colorIds: observation.payload.colorPatternIds,
        priceAmount: observation.payload.price.amount,
        currency: observation.payload.price.currency,
        variantRows: null,
        variants: canonicalWeeklyVariants(evidence.variants),
        popularity: null,
        prior: null,
        finalizedAt: null,
        createdAt: acquiredAt,
      }),
    );
  }
  return records;
}

export function weeklyOrganizationOf(record: WeeklyIndicatorRecord): string | null {
  return record.organizationId ?? null;
}
