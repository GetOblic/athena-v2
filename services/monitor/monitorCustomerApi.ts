/**
 * Organization-scoped Monitor API for the customer workspace.
 * Organization identity comes from the authenticated context.
 * Category refresh is one bounded discovery request. Enqueue does not extract.
 */

import { NextResponse } from "next/server";

import { alsoWorthWatching, athenaPicksShortlist, validatedPopularity, type PickEntry } from "@/lib/monitor/athenaPicks";
import { localCommercialQaReadings } from "@/lib/monitor/commercialFixtures";
import { findCommercialReading, sameCommercialProduct } from "@/lib/monitor/commercialMatch";
import { commercialJoinKey, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { humanCategoryLabel, resolveHistoricalCategoryLabel } from "@/lib/monitor/monitorDashboard";
import {
  isCustomerHistoryFilter,
  isHistoricalIntelligenceEvent,
  type CustomerEvolutionProduct,
  type CustomerHistoryFilter,
  type HistoricalIntelligenceEvent,
} from "@/lib/monitor/historicalIntelligence";
import {
  CUSTOMER_INTELLIGENCE_LEVELS,
  CUSTOMER_INTELLIGENCE_SORTS,
  EMPTY_SCORE_DISTRIBUTION,
  type ConsolidatedIntelligenceOverview,
  type CustomerIntelligenceResult,
  type CustomerIntelligenceScore,
  type ExactScoreTier,
  type IntelligenceLevel,
  type IntelligenceResultFacets,
  type IntelligenceResultSort,
  type IntelligenceScoreDistribution,
} from "@/lib/monitor/intelligenceResult";
import { companionContinuation } from "@/services/monitor/monitorCompanionIngest";
import { deriveCapabilityAssociation } from "@/services/monitor/intelligenceCompatibility";
import { customerIntelligenceCatalog } from "@/services/monitor/intelligenceNetwork";
import {
  assertSupportedScoreType,
  consolidateCurrentOpportunities,
  countQualifyingBestsellerObservations,
  countScoreTiers,
  intelligenceResultFacets,
  soleAssignedCategorySources,
  selectIntelligenceFacts,
  type CurrentOpportunitySet,
} from "@/services/monitor/intelligenceScore";
import { selectableCategoryName } from "@/lib/monitor/categoryLabel";
import { executionIsTerminal, successfulFamilyCount } from "@/lib/monitor/familyCounts";
import { enrichDisplayedMetadata } from "@/services/monitor/cachedMetadataEnrichment";
import { executionEligibleForComparison, opportunityBaselineJob } from "@/lib/monitor/monitorNavigation";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { configurationAcquisitionMode } from "@/services/monitor/monitorAcquisition";
import { rejectUntrustedBindingRequest, rejectUntrustedReleaseBody, rejectUntrustedTenantFields } from "@/services/monitor/monitorCompanionAuth";
import { getMonitorSource, type MonitorAcquisitionMode } from "@/services/monitor/monitorSources";
import type { MonitorService } from "@/services/monitor/monitorService";
import type { MonitorAdapterCategory } from "@/services/monitor/monitorAdapter";
import {
  changesForCurrentResults,
  evolveHistoricalScores,
  toEvolutionSummary,
  type HistoricalEvolutionProduct,
} from "@/services/monitor/historicalIntelligence";
import {
  qualifiesUnderMaximumPrice,
  resolveMonitorResultSourceIds,
  type MonitorObservationFact,
} from "@/services/monitor/monitorResultPage";
import {
  pageMonitorCards,
  presentCategoryCount,
  presentMonitorProgress,
  resolveMonitorPage,
  retailerName,
  type MonitorCustomerCategory,
  type MonitorWebsiteState,
} from "@/lib/monitor/monitorWorkspaceModel";
import type {
  MonitorConfiguration,
  MonitorJob,
  MonitorObservation,
  SavedMonitor,
  SharedMonitorCategory,
} from "@/services/monitor/monitorTypes";
import {
  customerScoreV2FamilyKey,
  evaluateCustomerScoreV2Batch,
} from "@/services/monitor/scoreV2/customerRead";
import { scoreV2CustomerReadEnabled } from "@/services/monitor/scoreV2/customerReadGate";
import {
  evaluateCustomerProductLifecycleBatch,
  productLifecycleFamilyKey,
} from "@/services/monitor/productLifecycle";
import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";
import {
  evaluateCustomerPricingIntelligenceBatch,
  pricingIntelligenceFamilyKey,
} from "@/services/monitor/pricingIntelligence";
import type { CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import {
  cataloguePositionFamilyKey,
  evaluateCustomerCataloguePositionBatch,
} from "@/services/monitor/cataloguePosition";
import type { CustomerCataloguePositionReading } from "@/lib/monitor/cataloguePosition";

const CATEGORY_DISCOVERY_TIMEOUT_MS = 8_000;
const CATEGORY_DISCOVERY_LIMIT = 50;

export type MonitorCategoryDiscoverer = (input: {
  sourceId: string;
  canonicalUrl: string;
  registrableDomain: string;
}) => Promise<
  | { ok: true; categories: MonitorAdapterCategory[] }
  | { ok: false; code: "access_blocked" | "unsupported" | "fetch_failed" }
>;

type WebsiteInspection = {
  state: MonitorWebsiteState;
  sourceId: string | null;
  displayName: string | null;
  canonicalUrl: string | null;
  selectable: boolean;
  categoriesFresh: boolean;
  categories: MonitorCustomerCategory[];
  acquisitionMode: MonitorAcquisitionMode | null;
};

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isOrganizationAccessError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "OrganizationAccessError" || error.name === "OrganizationContextMissingError")
  );
}

function publicError(error: unknown) {
  if (isOrganizationAccessError(error)) {
    return json({ ok: false, error: { code: "UNAUTHORIZED", message: "Authentication required." } }, 401);
  }
  if (error instanceof MonitorOperationError) {
    if (
      error.code === "FOREIGN_KEY_VIOLATION" ||
      error.code === "CONSTRAINT_VIOLATION" ||
      error.code === "PERSISTENCE_FAILED" ||
      error.code === "JOB_EXECUTION_FAILED"
    ) {
      return json(
        { ok: false, error: { code: "REQUEST_FAILED", message: "Athena could not complete that request." } },
        500,
      );
    }
    const status =
      error.code === "ENTITLEMENT_REQUIRED" ||
        error.code === "CROSS_ORGANIZATION" ||
        error.code === "ACCOUNT_MISMATCH"
        ? 403
        : error.code === "RATE_LIMITED"
          ? 429
          : error.code === "IDENTITY_UNAVAILABLE"
            ? 409
            : error.code === "CREDENTIAL_REQUIRED" ||
            error.code === "CREDENTIAL_EXPIRED" ||
            error.code === "CREDENTIAL_REVOKED"
          ? 401
          : error.code === "NOT_FOUND"
            ? 404
            : error.code === "ACTIVE_JOB_EXISTS"
              ? 409
              : error.code === "FEEDBACK_SCHEMA_UNAVAILABLE"
                ? 503
              : error.code === "INVALID_CONFIGURATION" ||
                  error.code === "INVALID_REQUEST" ||
                  error.code === "UNSUPPORTED_SOURCE" ||
                  error.code === "INVALID_OBSERVATION" ||
                  error.code === "BATCH_BOUND"
                ? 400
                : 400;
    const message =
      error.code === "ENTITLEMENT_REQUIRED"
        ? "Full Athena is required."
        : error.code === "RATE_LIMITED"
          ? "The coverage request limit has been reached."
          : error.code === "IDENTITY_UNAVAILABLE"
            ? "Athena could not resolve the account for this request."
            : error.code === "FEEDBACK_SCHEMA_UNAVAILABLE"
            ? "Monitor feedback persistence requires supabase/migrations/20261230220000_create_athena_monitor_analysis_feedback.sql."
            : error.code === "NOT_FOUND"
          ? "Not found."
          : error.code === "ACTIVE_JOB_EXISTS"
            ? "An active search already exists."
              : error.code === "UNSUPPORTED_SOURCE"
              ? "This intelligence source is not available."
              : error.code === "UNAVAILABLE_CAPABILITY"
                ? "This intelligence capability is not available."
                : error.code === "MIXED_ACQUISITION"
                  ? "Automatic analysis and browser-assisted analysis cannot be combined in one monitor."
                  : error.code === "BROWSER_SCOPE_REQUIRED"
                    ? "Browser-assisted analysis requires selected categories."
                    : error.code === "INVALID_CONFIGURATION" &&
                        error.message.includes("at least one discovered category")
                      ? "Select at least one category, or choose the entire catalog explicitly."
                      : "The request could not be accepted.";
    return json({ ok: false, error: { code: error.code, message } }, status);
  }
  return json(
    { ok: false, error: { code: "REQUEST_FAILED", message: "Athena could not complete that request." } },
    500,
  );
}

export async function monitorResponse(work: () => Promise<unknown>) {
  try {
    const data = await work();
    return json({ ok: true, ...(data as Record<string, unknown>) });
  } catch (error) {
    return publicError(error);
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  return readBoundedJson(request, 64_000);
}

export async function readBoundedJson(request: Request, maxChars: number): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > maxChars) {
    throw new MonitorOperationError(maxChars > 64_000 ? "BATCH_BOUND" : "INVALID_REQUEST");
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new MonitorOperationError("INVALID_REQUEST");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof MonitorOperationError) throw error;
    throw new MonitorOperationError("INVALID_REQUEST");
  }
}

function rejectClientAttachment(body: Record<string, unknown>) {
  if ("publicObservationId" in body || "publicObservationIds" in body) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
}

function presentCustomerConfiguration(configuration: MonitorConfiguration) {
  return {
    version: configuration.version,
    name: configuration.name,
    objective: configuration.objective,
    sources: configuration.sources,
  };
}

function presentMonitor(monitor: SavedMonitor) {
  const association = deriveCapabilityAssociation(monitor.configuration);
  return {
    id: monitor.id,
    name: monitor.name,
    configuration: presentCustomerConfiguration(monitor.configuration),
    intelligence: {
      capabilityId: association?.capabilityId ?? null,
      compatible: association != null,
    },
    lastSuccessfulJobId: monitor.lastSuccessfulJobId,
    lastSuccessfulAt: monitor.lastSuccessfulAt,
    createdAt: monitor.createdAt,
    updatedAt: monitor.updatedAt,
  };
}

export async function readIntelligenceCatalog(service: MonitorService) {
  await service.authorizeOperator();
  return { catalog: customerIntelligenceCatalog() };
}

function presentCustomerProgress(
  job: MonitorJob,
  categoryNames?: ReadonlyMap<string, string>,
  familiesSuccessful?: number | null,
) {
  const progress = presentMonitorProgress(job, new Date(), categoryNames);
  return {
    jobId: progress.jobId,
    monitorId: progress.monitorId,
    status: progress.status,
    terminal: progress.terminal,
    catalogComplete: progress.catalogComplete,
    elapsedSeconds: progress.elapsedSeconds,
    currentSourceId: progress.currentSourceId,
    currentRetailer: progress.currentRetailer,
    phase: progress.phase,
    categories: progress.categories,
    wholeCatalog: progress.wholeCatalog,
    familiesDiscovered: progress.familiesDiscovered,
    familiesAnalyzed: progress.familiesAnalyzed,
    ...(familiesSuccessful !== undefined ? { familiesSuccessful } : {}),
    familiesFailed: progress.familiesFailed,
    acquisitionMode: progress.acquisitionMode,
    coverageClass: progress.coverageClass,
    companionPhase: progress.companionPhase,
    sources: progress.sources.map((source) => ({
      sourceId: source.sourceId,
      retailer: source.retailer,
      status: source.status,
      familiesDiscovered: source.familiesDiscovered,
      familiesAnalyzed: source.familiesAnalyzed,
      familiesFailed: source.familiesFailed,
      errorCode: source.errorCode,
      discoveredAt: source.discoveredAt,
    })),
  };
}

function presentJob(
  job: MonitorJob,
  categoryNames?: ReadonlyMap<string, string>,
  familiesSuccessful?: number | null,
) {
  const association = deriveCapabilityAssociation(job.configurationSnapshot);
  return {
    id: job.id,
    monitorId: job.monitorId,
    status: job.status,
    configurationSnapshot: presentCustomerConfiguration(job.configurationSnapshot),
    intelligence: {
      capabilityId: association?.capabilityId ?? null,
      compatible: association != null,
    },
    progress: presentCustomerProgress(job, categoryNames, familiesSuccessful),
    cancellationRequestedAt: job.cancellationRequestedAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    errorCode: job.errorCode,
  };
}

/** One fact read supplies the opportunity count and the unique successful-family count. */
async function executionFamilyEvidence(
  service: MonitorService,
  organizationId: string,
  jobId: string,
): Promise<{ opportunities: number | null; familiesSuccessful: number | null }> {
  try {
    const facts = await service.listMonitorObservationFacts(organizationId, jobId);
    return {
      opportunities: countQualifyingBestsellerObservations(facts),
      familiesSuccessful: successfulFamilyCount(facts.map((fact) => fact.familyId)),
    };
  } catch (error) {
    if (error instanceof MonitorOperationError && error.code === "RESULT_BOUND") {
      return { opportunities: null, familiesSuccessful: null };
    }
    throw error;
  }
}

function presentCategories(categories: readonly SharedMonitorCategory[]): MonitorCustomerCategory[] {
  return categories
    .filter((category) => category.discoveryStatus !== "removed")
    .flatMap((category) => {
      const displayName = selectableCategoryName(category.displayName, category.canonicalUrl);
      if (!displayName) return [];
      return [
        {
          categoryKey: category.categoryKey,
          displayName,
          canonicalUrl: category.canonicalUrl,
          parentCategoryKey: category.parentCategoryKey,
          productFamilyCount: presentCategoryCount(
            category.productFamilyCount,
            category.productFamilyCountBasis,
          ),
        },
      ];
    });
}

function configurationFrom(body: Record<string, unknown>): unknown {
  rejectClientAttachment(body);
  if (!body.configuration || typeof body.configuration !== "object") {
    throw new MonitorOperationError("INVALID_CONFIGURATION");
  }
  return body.configuration;
}

export async function readMonitors(service: MonitorService) {
  const context = await service.authorizeOperator();
  const monitors = await service.listMonitors(context.organizationId);
  const jobs = await service.listMonitorJobs(context.organizationId);
  const perMonitor = new Map<
    string,
    { detectedOpportunities: number | null; distribution: IntelligenceScoreDistribution | null }
  >();
  const sets: CurrentOpportunitySet[] = [];
  let incomplete = false;
  for (const monitor of monitors) {
    const job = opportunityBaselineJob(jobs, monitor);
    if (!job) continue;
    const monitorId = monitor.id;
    try {
      const facts = await service.listMonitorObservationFacts(context.organizationId, job.id);
      const distribution = countScoreTiers({
        facts,
        website: null,
        category: null,
        maxPrice: null,
        observedAfter: null,
        change: null,
        changesByObservationId: new Map(),
      });
      perMonitor.set(monitorId, {
        detectedOpportunities: distribution.exceptional + distribution.strong + distribution.emerging,
        distribution,
      });
      sets.push({ monitorId, executedAt: job.createdAt, facts });
    } catch (error) {
      if (error instanceof MonitorOperationError && error.code === "RESULT_BOUND") {
        incomplete = true;
        perMonitor.set(monitorId, { detectedOpportunities: null, distribution: null });
        continue;
      }
      throw error;
    }
  }
  const overview: ConsolidatedIntelligenceOverview = incomplete
    ? { complete: false, detectedOpportunities: null, distribution: null, overlappingFamilies: 0 }
    : sets.length === 0
      ? { complete: true, detectedOpportunities: null, distribution: null, overlappingFamilies: 0 }
      : {
          complete: true,
          ...consolidateCurrentOpportunities(sets),
        };
  return {
    organizationId: context.organizationId,
    monitors: monitors.map((monitor) => ({
      ...presentMonitor(monitor),
      detectedOpportunities: perMonitor.get(monitor.id)?.detectedOpportunities ?? null,
      scoreDistribution: perMonitor.get(monitor.id)?.distribution ?? null,
    })),
    overview,
  };
}

export async function createMonitorForOperator(service: MonitorService, body: Record<string, unknown>) {
  const context = await service.authorizeOperator();
  const monitor = await service.createMonitor({
    organizationId: context.organizationId,
    userId: context.userId,
    configuration: configurationFrom(body),
  });
  return { monitor: presentMonitor(monitor) };
}

export async function readMonitor(service: MonitorService, monitorId: string) {
  const context = await service.authorizeOperator();
  const monitor = await service.getMonitor(context.organizationId, monitorId);
  return { monitor: presentMonitor(monitor) };
}

export async function updateMonitorForOperator(
  service: MonitorService,
  monitorId: string,
  body: Record<string, unknown>,
) {
  const context = await service.authorizeOperator();
  const monitor = await service.updateMonitor({
    organizationId: context.organizationId,
    monitorId,
    configuration: configurationFrom(body),
  });
  return { monitor: presentMonitor(monitor) };
}

function sourceIdsOf(jobs: readonly MonitorJob[]): string[] {
  return [...new Set(jobs.flatMap((job) => job.configurationSnapshot.sources.map((source) => source.sourceId)))];
}

export async function readJobs(service: MonitorService, monitorId: string | null) {
  const context = await service.authorizeOperator();
  const jobs = await service.listMonitorJobs(context.organizationId, monitorId ?? undefined);
  const names = await service.authorizedCategoryLabels(context.organizationId, sourceIdsOf(jobs));
  const presented = [];
  for (const job of jobs) {
    const evidence = await executionFamilyEvidence(service, context.organizationId, job.id);
    presented.push({
      ...presentJob(job, names, executionIsTerminal(job.status) ? evidence.familiesSuccessful : undefined),
      detectedOpportunities: evidence.opportunities,
    });
  }
  return { jobs: presented };
}

export async function enqueueForOperator(
  service: MonitorService,
  monitorId: string,
  body: Record<string, unknown>,
) {
  rejectClientAttachment(body);
  if ("code" in body || "script" in body || "scraper" in body) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  const context = await service.authorizeOperator();
  const monitor = await service.getMonitor(context.organizationId, monitorId);
  const mode = configurationAcquisitionMode(monitor.configuration);
  const job =
    mode === "BROWSER_COMPANION"
      ? await service.enqueueBrowserCompanionJob({
          organizationId: context.organizationId,
          monitorId,
        })
      : await service.enqueueMonitorJob({
          organizationId: context.organizationId,
          monitorId,
          forceFresh: body.forceFresh === true,
        });
  return { job: presentJob(job, await service.authorizedCategoryLabels(context.organizationId, sourceIdsOf([job]))) };
}

export async function readJob(service: MonitorService, jobId: string) {
  const context = await service.authorizeOperator();
  const job = await service.getMonitorJob(context.organizationId, jobId);
  return { job: presentJob(job, await service.authorizedCategoryLabels(context.organizationId, sourceIdsOf([job]))) };
}

export async function cancelJob(service: MonitorService, jobId: string) {
  const context = await service.authorizeOperator();
  const job = await service.requestMonitorCancellation({
    organizationId: context.organizationId,
    jobId,
  });
  return { job: presentJob(job, await service.authorizedCategoryLabels(context.organizationId, sourceIdsOf([job]))) };
}

function intelligenceQueryFrom(params: URLSearchParams): {
  page: number;
  website: string | null;
  category: string | null;
  level: IntelligenceLevel;
  maxPrice: number | null;
  observedAfter: string | null;
  change: CustomerHistoryFilter | null;
  exactScore: ExactScoreTier | null;
  sort: IntelligenceResultSort;
} {
  if (params.has("minVariations")) {
    throw new MonitorOperationError("INVALID_REQUEST", "Variation thresholds are not a customer filter.");
  }
  assertSupportedScoreType(params.get("scoreType"));
  const levelValue = params.get("level");
  if (levelValue && !CUSTOMER_INTELLIGENCE_LEVELS.includes(levelValue as IntelligenceLevel)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Unknown intelligence level.");
  }
  const sortValue = params.get("sort");
  if (sortValue && !CUSTOMER_INTELLIGENCE_SORTS.includes(sortValue as IntelligenceResultSort)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Unknown result sort.");
  }
  const maxPrice = params.get("maxPrice");
  const change = params.get("change");
  if (change && !isCustomerHistoryFilter(change)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Unknown historical event.");
  }
  const scoreValue = params.get("score");
  let exactScore: ExactScoreTier | null = null;
  if (scoreValue) {
    if (scoreValue !== "3" && scoreValue !== "4" && scoreValue !== "5") {
      throw new MonitorOperationError("INVALID_REQUEST", "Unknown score tier.");
    }
    exactScore = Number(scoreValue) as ExactScoreTier;
  }
  return {
    page: resolveMonitorPage(params.get("page")),
    website: params.get("website"),
    category: params.get("category"),
    level: (levelValue as IntelligenceLevel | null) ?? "all",
    maxPrice: maxPrice && Number.isFinite(Number(maxPrice)) ? Number(maxPrice) : null,
    observedAfter: params.get("observedAfter"),
    change: change && isCustomerHistoryFilter(change) ? change : null,
    exactScore,
    sort: (sortValue as IntelligenceResultSort | null) ?? "score",
  };
}

function httpsProductUrl(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function projectIntelligenceResult(
  observation: MonitorObservation,
  score: CustomerIntelligenceScore,
  changes: readonly HistoricalIntelligenceEvent[],
): CustomerIntelligenceResult {
  return {
    observationId: observation.id,
    sourceId: observation.sourceId,
    retailer: retailerName(observation.sourceId),
    productName: observation.payload.productName?.trim() || observation.familyId,
    category: observation.payload.category,
    priceAmount: observation.payload.price.amount,
    currency: observation.payload.price.currency,
    observedAt: observation.observedAt,
    productUrl: httpsProductUrl(observation.productUrl),
    imageUrl: httpsProductUrl(observation.payload.imageUrl),
    score,
    changes: [...changes],
  };
}

async function historicalContext(
  service: MonitorService,
  organizationId: string,
  job: MonitorJob,
  baselineJobId: string | null,
  currentFacts?: readonly MonitorObservationFact[],
) {
  if (!baselineJobId) return null;
  const baseline = await service.getMonitorJob(organizationId, baselineJobId);
  const [baselineFacts, facts] = await Promise.all([
    service.listMonitorObservationFacts(organizationId, baseline.id),
    currentFacts
      ? Promise.resolve(currentFacts)
      : service.listMonitorObservationFacts(organizationId, job.id),
  ]);
  return evolveHistoricalScores({
    baselineJob: baseline,
    currentJob: job,
    baselineFacts,
    currentFacts: facts,
  });
}

async function withDevelopmentCommercialQaFixtures(
  service: MonitorService,
  organizationId: string,
  monitorId: string,
  readings: CommercialReading[],
  fixtures: boolean,
): Promise<CommercialReading[]> {
  if (!fixtures) return readings;
  const monitor = await service.getMonitor(organizationId, monitorId);
  const toscane = monitor.configuration.sources.some((source) => source.sourceId === "toscane");
  if (!toscane) return readings;
  const qa = localCommercialQaReadings(true);
  if (qa.length === 0) return readings;
  const seen = new Set(
    readings.map((reading) => commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl),
  );
  const extra = qa.filter((reading) => {
    const key = commercialJoinKey(reading.sourceId, reading.productUrl) ?? reading.productUrl;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return extra.length === 0 ? readings : [...readings, ...extra];
}

export async function readCommercialObservations(
  service: MonitorService,
  monitorId: string,
  options?: { fixtures?: boolean; executionJobId?: string | null },
) {
  const context = await service.authorizeOperator();
  const fixtures = options?.fixtures === true && process.env.NODE_ENV !== "production";
  const executionJobId = options?.executionJobId?.trim() || null;
  let readings: CommercialReading[] = [];
  if (executionJobId) {
    const scoped = await service.readCommercialFamilyReadings(
      context.organizationId,
      monitorId,
      executionJobId,
    );
    readings = scoped.map((item) => item.reading);
  } else {
    try {
      readings = await service.readCommercialObservations(context.organizationId, monitorId);
    } catch (error) {
      if (!fixtures || !(error instanceof MonitorOperationError) || error.code !== "PERSISTENCE_FAILED") {
        throw error;
      }
    }
  }
  readings = await withDevelopmentCommercialQaFixtures(
    service,
    context.organizationId,
    monitorId,
    readings,
    fixtures,
  );
  return { readings, networkRequests: 0 as const };
}

function popularityStatesFrom(readings: readonly { popularity: readonly { state: string }[] }[]): string[] {
  const states = new Set<string>();
  for (const reading of readings) {
    if (reading.popularity.length === 0) states.add("missing");
    for (const item of reading.popularity) states.add(item.state);
  }
  return [...states].sort();
}

function familyKey(sourceId: string, familyId: string): string {
  return `${sourceId}\u0000${familyId}`;
}

function displayFact(fact: MonitorObservationFact, reading: CommercialReading | null): MonitorObservationFact {
  const enriched = enrichDisplayedMetadata(
    {
      category: fact.category,
      productName: null,
      imageUrl: null,
      productUrl: null,
      priceAmount: fact.priceAmount,
      currency: fact.currency,
    },
    reading,
  );
  if (
    enriched.category === fact.category &&
    enriched.priceAmount === fact.priceAmount &&
    enriched.currency === fact.currency
  ) {
    return fact;
  }
  return { ...fact, category: enriched.category, priceAmount: enriched.priceAmount, currency: enriched.currency };
}

function projectDisplayedResult(
  observation: MonitorObservation,
  score: CustomerIntelligenceScore,
  changes: readonly HistoricalIntelligenceEvent[],
  reading: CommercialReading | null,
): CustomerIntelligenceResult {
  const projected = projectIntelligenceResult(observation, score, changes);
  const storedName = observation.payload.productName?.trim() || null;
  const enriched = enrichDisplayedMetadata(
    {
      category: projected.category,
      productName: storedName,
      imageUrl: projected.imageUrl,
      productUrl: projected.productUrl,
      priceAmount: projected.priceAmount,
      currency: projected.currency,
    },
    reading,
  );
  return {
    ...projected,
    productName: enriched.productName ?? projected.productName,
    category: enriched.category,
    imageUrl: httpsProductUrl(enriched.imageUrl),
    productUrl: httpsProductUrl(enriched.productUrl),
    priceAmount: enriched.priceAmount,
    currency: enriched.currency,
  };
}

function readingForObservation(
  observation: { sourceId: string; familyId: string; productUrl: string },
  readingByFamily: ReadonlyMap<string, CommercialReading>,
  familyReadings: readonly { reading: CommercialReading }[],
): CommercialReading | null {
  return (
    readingByFamily.get(familyKey(observation.sourceId, observation.familyId)) ??
    findCommercialReading(familyReadings.map((item) => item.reading), observation)
  );
}

function commercialInScope(
  reading: CommercialReading,
  website: string | null,
  category: string | null,
  maxPrice: number | null,
): boolean {
  if (website && reading.sourceId !== website && reading.retailer !== website) return false;
  if (category) {
    const label = humanCategoryLabel(category);
    const positions = validatedPopularity(reading);
    if (!positions.some((row) => row.category === label || row.category === category)) return false;
  }
  if (maxPrice != null && !qualifiesUnderMaximumPrice(reading.price, maxPrice)) return false;
  return true;
}

function scorePickEntry(
  item: { fact: MonitorObservationFact; score: CustomerIntelligenceScore },
  reading: CommercialReading | null,
  changes: readonly HistoricalIntelligenceEvent[],
): PickEntry {
  return {
    result: {
      observationId: item.fact.id,
      sourceId: item.fact.sourceId,
      retailer: retailerName(item.fact.sourceId),
      productName: item.fact.familyId,
      category: item.fact.category,
      priceAmount: item.fact.priceAmount,
      currency: item.fact.currency,
      observedAt: item.fact.observedAt,
      productUrl: reading?.productUrl ?? null,
      imageUrl: null,
      score: item.score,
      changes: [...changes],
    },
    reading,
    categoryIds: item.fact.categoryIds,
  };
}

export async function readResults(service: MonitorService, jobId: string, params: URLSearchParams) {
  const context = await service.authorizeOperator();
  const baseline = params.get("baselineJobId");
  const query = intelligenceQueryFrom(params);
  const job = await service.getMonitorJob(context.organizationId, jobId);
  const sourceIds = resolveMonitorResultSourceIds(query.website);
  if (query.website && sourceIds && sourceIds.length === 0) {
    const window = pageMonitorCards([], query.page);
    return {
      job: presentJob(job),
      networkRequests: 0 as const,
      evolution: null,
      page: window.page,
      pageSize: window.pageSize,
      total: window.total,
      pageCount: window.pageCount,
      results: [] as CustomerIntelligenceResult[],
      picks: [] as PickEntry[],
      watching: [] as CommercialReading[],
      popularityStates: [] as string[],
      distribution: EMPTY_SCORE_DISTRIBUTION,
      facets: { sources: [], categories: [] } satisfies IntelligenceResultFacets,
    };
  }
  const facts = await service.listMonitorObservationFacts(context.organizationId, job.id);
  const history = baseline
    ? await historicalContext(service, context.organizationId, job, baseline, facts)
    : null;
  if (query.change && !history?.historicalComparisonAvailable) {
    throw new MonitorOperationError(
      "INVALID_REQUEST",
      "A compatible historical comparison is required for this filter.",
    );
  }
  const changesByObservationId = history ? changesForCurrentResults(history.products) : new Map<string, HistoricalIntelligenceEvent[]>();
  const facetScope = job.configurationSnapshot.sources.map((source) => ({
    sourceId: source.sourceId,
    familiesAnalyzed: job.sourceCoverage.find((coverage) => coverage.sourceId === source.sourceId)?.familiesAnalyzed ?? 0,
    selection: source.selection,
  }));
  const scoreV2Enabled = scoreV2CustomerReadEnabled();
  const scoreV2Evidence = scoreV2Enabled
    ? await service.readScoreV2ExecutionEvidence(context.organizationId, job.monitorId, job.id)
    : null;
  const familyReadings = scoreV2Evidence
    ? scoreV2Evidence.familyReadings
    : await service.readCommercialFamilyReadings(
        context.organizationId,
        job.monitorId,
        job.id,
      );
  const lifecycleEvidence = scoreV2Evidence
    ? {
        groups: scoreV2Evidence.groups,
        assessmentCutoff: scoreV2Evidence.assessmentCutoff,
      }
    : await service.readProductLifecycleEvidence(context.organizationId, job.monitorId, job.id);
  const priceEvidenceByFamily = new Map<string, { minAmount: string; maxAmount: string; currency: string | null }>();
  for (const item of familyReadings) {
    const price = item.reading.price;
    if (price.amount != null || !price.minAmount || !price.maxAmount) continue;
    priceEvidenceByFamily.set(familyKey(item.reading.sourceId, item.familyId), {
      minAmount: price.minAmount,
      maxAmount: price.maxAmount,
      currency: price.currency,
    });
  }
  const readingByFamily = new Map(
    familyReadings.map((item) => [familyKey(item.reading.sourceId, item.familyId), item.reading]),
  );
  const displayFacts = facts.map((fact) =>
    displayFact(fact, readingByFamily.get(familyKey(fact.sourceId, fact.familyId)) ?? null),
  );
  const businessQuery = {
    facts: displayFacts,
    website: query.website,
    category: query.category,
    maxPrice: query.maxPrice,
    observedAfter: query.observedAfter,
    change: query.change,
    changesByObservationId,
    assignedCategorySources: soleAssignedCategorySources(facetScope, facts),
    priceEvidenceByFamily,
  };
  const distribution: IntelligenceScoreDistribution = countScoreTiers(businessQuery);
  const facets = intelligenceResultFacets(displayFacts, facetScope);
  const ordered = selectIntelligenceFacts({
    ...businessQuery,
    level: query.level,
    exactScore: query.exactScore,
    sort: query.sort,
  });
  const scoreOrdered =
    query.sort === "score"
      ? ordered
      : selectIntelligenceFacts({
          ...businessQuery,
          level: query.level,
          exactScore: query.exactScore,
          sort: "score",
        });
  const qualifiedFamilies = new Set(
    selectIntelligenceFacts({
      facts,
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId,
      assignedCategorySources: businessQuery.assignedCategorySources,
      level: "all",
      exactScore: null,
      sort: "score",
    }).map((item) => familyKey(item.fact.sourceId, item.fact.familyId)),
  );
  const qualifiedKeys = new Set<string>();
  for (const item of familyReadings) {
    if (!qualifiedFamilies.has(familyKey(item.reading.sourceId, item.familyId))) continue;
    const key = commercialJoinKey(item.reading.sourceId, item.reading.productUrl);
    if (key) qualifiedKeys.add(key);
  }
  const pickSelection = athenaPicksShortlist(
    scoreOrdered.map((item) =>
      scorePickEntry(
        item,
        readingByFamily.get(familyKey(item.fact.sourceId, item.fact.familyId)) ?? null,
        changesByObservationId.get(item.fact.id) ?? [],
      ),
    ),
  );
  const watching = alsoWorthWatching(
    familyReadings.flatMap((item) => {
      if (qualifiedFamilies.has(familyKey(item.reading.sourceId, item.familyId))) return [];
      if (!commercialInScope(item.reading, query.website, query.category, query.maxPrice)) return [];
      return [item.reading];
    }),
    qualifiedKeys,
  );
  const window = pageMonitorCards(ordered, query.page);
  const ids = window.items.map((item) => item.fact.id);
  const pickIds = pickSelection.map((entry) => entry.result.observationId);
  const extraPickIds = pickIds.filter((id) => !ids.includes(id));
  const [full, pickObservations] = await Promise.all([
    ids.length
      ? service.getMonitorObservationsByIds({
          organizationId: context.organizationId,
          jobId: job.id,
          observationIds: ids,
        })
      : Promise.resolve([]),
    extraPickIds.length
      ? service.getMonitorObservationsByIds({
          organizationId: context.organizationId,
          jobId: job.id,
          observationIds: extraPickIds,
        })
      : Promise.resolve([]),
  ]);
  const byId = new Map([...full, ...pickObservations].map((observation) => [observation.id, observation]));
  const scoreById = new Map(window.items.map((item) => [item.fact.id, item.score]));
  const scoreV2ByFamily = scoreV2Evidence
    ? evaluateCustomerScoreV2Batch({
        assessmentCutoff: scoreV2Evidence.assessmentCutoff,
        evaluationTimestamp: scoreV2Evidence.evaluationTimestamp,
        organizationId: context.organizationId,
        groups: scoreV2Evidence.groups,
        manifests: scoreV2Evidence.manifests,
        weeklyEvidence: scoreV2Evidence.weeklyEvidence,
        observations: [...byId.values()],
        families: [
          ...[...byId.values()].map((observation) => ({
            sourceId: observation.sourceId,
            familyId: observation.familyId,
          })),
          ...watching.flatMap((reading) => {
            const match = familyReadings.find((item) => sameCommercialProduct(item.reading, reading));
            return match ? [{ sourceId: reading.sourceId, familyId: match.familyId }] : [];
          }),
        ],
        unestablishedSourceIds: scoreV2Evidence.unestablishedSourceIds,
      })
    : null;
  const lifecycleByFamily = evaluateCustomerProductLifecycleBatch({
    assessmentCutoff: lifecycleEvidence.assessmentCutoff,
    organizationId: context.organizationId,
    groups: lifecycleEvidence.groups,
    facts,
    families: [
      ...facts.map((fact) => ({ sourceId: fact.sourceId, familyId: fact.familyId })),
      ...watching.flatMap((reading) => {
        const match = familyReadings.find((item) => sameCommercialProduct(item.reading, reading));
        return match ? [{ sourceId: reading.sourceId, familyId: match.familyId }] : [];
      }),
    ],
  });
  const lifecycleFor = (sourceId: string, familyId: string): CustomerProductLifecycleReading | undefined =>
    lifecycleByFamily.get(productLifecycleFamilyKey(sourceId, familyId));
  const pricingByFamily = evaluateCustomerPricingIntelligenceBatch({
    assessmentCutoff: lifecycleEvidence.assessmentCutoff,
    organizationId: context.organizationId,
    groups: lifecycleEvidence.groups,
    facts,
    families: [
      ...facts.map((fact) => ({ sourceId: fact.sourceId, familyId: fact.familyId })),
      ...watching.flatMap((reading) => {
        const match = familyReadings.find((item) => sameCommercialProduct(item.reading, reading));
        return match ? [{ sourceId: reading.sourceId, familyId: match.familyId }] : [];
      }),
    ],
  });
  const pricingFor = (sourceId: string, familyId: string): CustomerPricingIntelligenceReading | undefined =>
    pricingByFamily.get(pricingIntelligenceFamilyKey(sourceId, familyId));
  const catalogueByFamily = evaluateCustomerCataloguePositionBatch({
    assessmentCutoff: lifecycleEvidence.assessmentCutoff,
    organizationId: context.organizationId,
    groups: lifecycleEvidence.groups,
    families: [
      ...facts.map((fact) => ({ sourceId: fact.sourceId, familyId: fact.familyId })),
      ...watching.flatMap((reading) => {
        const match = familyReadings.find((item) => sameCommercialProduct(item.reading, reading));
        return match ? [{ sourceId: reading.sourceId, familyId: match.familyId }] : [];
      }),
    ],
  });
  const catalogueFor = (sourceId: string, familyId: string): CustomerCataloguePositionReading | undefined => {
    const reading = catalogueByFamily.get(cataloguePositionFamilyKey(sourceId, familyId));
    return reading && reading.positions.length > 0 ? reading : undefined;
  };
  const results = ids.flatMap((id) => {
    const observation = byId.get(id);
    const score = scoreById.get(id);
    if (!observation || !score) return [];
    const familyReading = readingByFamily.get(familyKey(observation.sourceId, observation.familyId)) ?? null;
    const projected = projectDisplayedResult(
      observation,
      score,
      changesByObservationId.get(id) ?? [],
      familyReading,
    );
    const scoreV2 = scoreV2ByFamily?.get(customerScoreV2FamilyKey(observation.sourceId, observation.familyId));
    const lifecycle = lifecycleFor(observation.sourceId, observation.familyId);
    const pricing = pricingFor(observation.sourceId, observation.familyId);
    const catalogue = catalogueFor(observation.sourceId, observation.familyId);
    return [
      {
        ...projected,
        commercial: readingForObservation(observation, readingByFamily, familyReadings),
        ...(scoreV2 ? { scoreV2 } : {}),
        ...(lifecycle ? { lifecycle } : {}),
        ...(pricing ? { pricing } : {}),
        ...(catalogue ? { catalogue } : {}),
      },
    ];
  });
  const picks = pickSelection.flatMap((entry) => {
    const observation = byId.get(entry.result.observationId);
    if (!observation) return [];
    const familyReading = readingByFamily.get(familyKey(observation.sourceId, observation.familyId)) ?? null;
    const scoreV2 = scoreV2ByFamily?.get(customerScoreV2FamilyKey(observation.sourceId, observation.familyId));
    const lifecycle = lifecycleFor(observation.sourceId, observation.familyId);
    const pricing = pricingFor(observation.sourceId, observation.familyId);
    const catalogue = catalogueFor(observation.sourceId, observation.familyId);
    return [
      {
        result: {
          ...projectDisplayedResult(observation, entry.result.score, entry.result.changes, familyReading),
          ...(scoreV2 ? { scoreV2 } : {}),
          ...(lifecycle ? { lifecycle } : {}),
          ...(pricing ? { pricing } : {}),
          ...(catalogue ? { catalogue } : {}),
        },
        reading: entry.reading,
      },
    ];
  });
  return {
    job: {
      ...presentJob(
        job,
        undefined,
        executionIsTerminal(job.status) ? successfulFamilyCount(facts.map((fact) => fact.familyId)) : undefined,
      ),
      detectedOpportunities: countQualifyingBestsellerObservations(facts),
    },
    networkRequests: 0 as const,
    evolution: history ? toEvolutionSummary(history) : null,
    page: window.page,
    pageSize: window.pageSize,
    total: window.total,
    pageCount: window.pageCount,
    results,
    picks,
    watching: watching.map((reading) => {
      const match = familyReadings.find((item) => sameCommercialProduct(item.reading, reading));
      const scoreV2 =
        scoreV2ByFamily && match
          ? scoreV2ByFamily.get(customerScoreV2FamilyKey(reading.sourceId, match.familyId))
          : undefined;
      const lifecycle = match ? lifecycleFor(reading.sourceId, match.familyId) : undefined;
      const pricing = match ? pricingFor(reading.sourceId, match.familyId) : undefined;
      const catalogue = match ? catalogueFor(reading.sourceId, match.familyId) : undefined;
      if (!scoreV2 && !lifecycle && !pricing && !catalogue) return reading;
      return {
        ...reading,
        ...(scoreV2 ? { scoreV2 } : {}),
        ...(lifecycle ? { lifecycle } : {}),
        ...(pricing ? { pricing } : {}),
        ...(catalogue ? { catalogue } : {}),
      };
    }),
    popularityStates: popularityStatesFrom(familyReadings.map((item) => item.reading)),
    distribution,
    facets,
  };
}

export async function refilterJob(
  service: MonitorService,
  jobId: string,
  body: Record<string, unknown>,
): Promise<never> {
  rejectClientAttachment(body);
  void service;
  void jobId;
  throw new MonitorOperationError("INVALID_REQUEST", "Customer results use intelligence level filtering.");
}

function evolutionEvent(value: unknown): HistoricalIntelligenceEvent | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !isHistoricalIntelligenceEvent(value)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Unknown historical event.");
  }
  return value;
}

function evolutionScore(value: unknown): ExactScoreTier | null {
  if (value == null || value === "") return null;
  const text = String(value);
  if (text !== "3" && text !== "4" && text !== "5") {
    throw new MonitorOperationError("INVALID_REQUEST", "Unknown score tier.");
  }
  return Number(text) as ExactScoreTier;
}

function evolutionProductMatches(
  product: HistoricalEvolutionProduct,
  event: HistoricalIntelligenceEvent | null,
  score: ExactScoreTier | null,
): boolean {
  if (event && !product.events.includes(event)) return false;
  if (score != null && product.earlierScore?.score !== score && product.laterScore?.score !== score) return false;
  return true;
}

function presentEvolutionProduct(
  product: HistoricalEvolutionProduct,
  observation: MonitorObservation | undefined,
  index: number,
  names: ReadonlyMap<string, string>,
  reading: CommercialReading | null = null,
): CustomerEvolutionProduct {
  const storedCategory = observation?.payload.category ?? product.category;
  const enriched = enrichDisplayedMetadata(
    {
      category: storedCategory,
      productName: observation?.payload.productName ?? null,
      imageUrl: observation?.payload.imageUrl ?? null,
      productUrl: observation?.productUrl ?? null,
      priceAmount: product.laterPriceAmount,
      currency: product.laterPriceAmount ? laterCurrency(product, observation) : null,
    },
    reading,
  );
  return {
    key: product.laterObservationId ?? product.earlierObservationId ?? `${product.sourceId}-${index}`,
    sourceId: product.sourceId,
    retailer: retailerName(product.sourceId),
    productName: enriched.productName ?? "Product",
    category: resolveHistoricalCategoryLabel(enriched.category, names),
    earlierPriceAmount: product.earlierPriceAmount,
    laterPriceAmount: product.laterPriceAmount ?? enriched.priceAmount,
    currency: enriched.currency,
    productUrl: httpsProductUrl(enriched.productUrl),
    imageUrl: httpsProductUrl(enriched.imageUrl),
    earlierScore: product.earlierScore,
    laterScore: product.laterScore,
    events: product.events,
    direction: product.direction,
  };
}

function laterCurrency(product: HistoricalEvolutionProduct, observation: MonitorObservation | undefined): string | null {
  return observation?.payload.price.currency ?? product.currency;
}

async function observationsById(
  service: MonitorService,
  organizationId: string,
  jobId: string | null,
  observationIds: string[],
) {
  if (!jobId || observationIds.length === 0) return new Map<string, MonitorObservation>();
  const rows = await service.getMonitorObservationsByIds({
    organizationId,
    jobId,
    observationIds,
  });
  return new Map(rows.map((observation) => [observation.id, observation]));
}

export async function compareJobs(service: MonitorService, body: Record<string, unknown>) {
  rejectClientAttachment(body);
  if (typeof body.baselineJobId !== "string" || typeof body.currentJobId !== "string") {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  if (body.baselineJobId === body.currentJobId) {
    throw new MonitorOperationError("INVALID_REQUEST", "Choose two different analyses.");
  }
  assertSupportedScoreType(typeof body.scoreType === "string" ? body.scoreType : null);
  const event = evolutionEvent(body.event);
  const score = evolutionScore(body.score);
  const context = await service.authorizeOperator();
  const current = await service.getMonitorJob(context.organizationId, body.currentJobId);
  const baseline = await service.getMonitorJob(context.organizationId, body.baselineJobId);
  if (
    !executionEligibleForComparison({
      status: current.status,
      familiesAnalyzed: current.progress.familiesAnalyzed,
    }) ||
    !executionEligibleForComparison({
      status: baseline.status,
      familiesAnalyzed: baseline.progress.familiesAnalyzed,
    })
  ) {
    throw new MonitorOperationError("INVALID_REQUEST", "This analysis cannot be compared.");
  }
  const evolution = await historicalContext(service, context.organizationId, current, body.baselineJobId);
  if (!evolution) throw new MonitorOperationError("NOT_FOUND");
  const matched = evolution.products.filter((product) => evolutionProductMatches(product, event, score));
  const window = pageMonitorCards(matched, resolveMonitorPage(body.page ?? 1));
  const laterIds = window.items.flatMap((product) => (product.laterObservationId ? [product.laterObservationId] : []));
  const earlierIds = window.items.flatMap((product) =>
    !product.laterObservationId && product.earlierObservationId ? [product.earlierObservationId] : [],
  );
  const [laterRows, earlierRows] = await Promise.all([
    observationsById(service, context.organizationId, evolution.laterJobId, laterIds),
    observationsById(service, context.organizationId, evolution.earlierJobId, earlierIds),
  ]);
  const names = await service.authorizedCategoryLabels(context.organizationId, sourceIdsOf([current]));
  const familyReadings = await service.readCommercialFamilyReadings(
    context.organizationId,
    current.monitorId,
    current.id,
  );
  const readingByFamily = new Map(
    familyReadings.map((item) => [familyKey(item.reading.sourceId, item.familyId), item.reading]),
  );
  const products = window.items.map((product, index) =>
    presentEvolutionProduct(
      product,
      (product.laterObservationId ? laterRows.get(product.laterObservationId) : undefined) ??
        (product.earlierObservationId ? earlierRows.get(product.earlierObservationId) : undefined),
      index,
      names,
      readingByFamily.get(familyKey(product.sourceId, product.familyId)) ?? null,
    ),
  );
  return {
    evolution: {
      ...toEvolutionSummary(evolution),
      products,
    },
    page: window.page,
    pageSize: window.pageSize,
    total: window.total,
    pageCount: window.pageCount,
  };
}

function categoriesFromAdapter(categories: readonly MonitorAdapterCategory[], stamp: string) {
  const bounded = categories.slice(0, CATEGORY_DISCOVERY_LIMIT);
  const rows = [];
  for (const category of bounded) {
    let categoryKey: string;
    try {
      categoryKey = categoryKeyFromUrl(category.canonicalUrl);
    } catch {
      continue;
    }
    rows.push({
      categoryKey,
      displayName: category.displayName,
      canonicalUrl: category.canonicalUrl,
      parentCategoryKey: category.parentCategoryKey,
      discoveredAt: stamp,
      discoveryStatus: "current" as const,
      productFamilyCount: null,
      productFamilyCountBasis: null,
    });
  }
  return rows;
}

export async function inspectWebsite(
  service: MonitorService,
  body: Record<string, unknown>,
  discover?: MonitorCategoryDiscoverer,
): Promise<{ website: WebsiteInspection }> {
  rejectClientAttachment(body);
  if (typeof body.websiteUrl !== "string") {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  const context = await service.authorizeOperator();
  let listed;
  try {
    listed = await service.listDiscoveredCategories(context.organizationId, body.websiteUrl);
  } catch (error) {
    if (error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SOURCE") {
      return {
        website: {
          state: "unsupported",
          sourceId: null,
          displayName: null,
          canonicalUrl: null,
          selectable: false,
          categoriesFresh: false,
          categories: [],
          acquisitionMode: null,
        },
      };
    }
    throw error;
  }
  const registered = getMonitorSource(listed.source.registeredSourceId);
  const blocked =
    registered?.productionAccess === "blocked" || listed.source.accessStatus === "blocked";
  if (blocked) {
    return {
        website: {
          state: "access_unavailable",
          sourceId: listed.source.registeredSourceId,
          displayName: retailerName(listed.source.registeredSourceId),
          canonicalUrl: listed.source.canonicalUrl,
          selectable: false,
          categoriesFresh: false,
          categories: [],
          acquisitionMode: registered?.acquisitionMode ?? null,
        },
    };
  }
  let categories = listed.categories;
  let fresh = listed.fresh;
  if (body.refresh === true && discover) {
    const discovered = await discover({
      sourceId: listed.source.registeredSourceId,
      canonicalUrl: listed.source.canonicalUrl,
      registrableDomain: registered?.registrableDomain ?? listed.source.normalizedHost,
    });
    if (!discovered.ok) {
      const state: MonitorWebsiteState =
        discovered.code === "access_blocked"
          ? "access_unavailable"
          : discovered.code === "unsupported"
            ? "unsupported"
            : "temporary_error";
      return {
        website: {
          state,
          sourceId: listed.source.registeredSourceId,
          displayName: retailerName(listed.source.registeredSourceId),
          canonicalUrl: listed.source.canonicalUrl,
          selectable: false,
          categoriesFresh: false,
          categories: presentCategories(categories),
          acquisitionMode: registered?.acquisitionMode ?? null,
        },
      };
    }
    const stamp = new Date().toISOString();
    const rows = categoriesFromAdapter(discovered.categories, stamp);
    if (rows.length > 0) {
      const refresh = await service.recordSharedCategoryDiscovery({
        organizationId: context.organizationId,
        websiteUrl: body.websiteUrl,
        discoveredAt: stamp,
        authoritativeTaxonomy: false,
        categories: rows,
      });
      categories = refresh.categories;
      fresh = refresh.freshnessAdvanced && categories.some((category) => category.discoveryStatus === "current");
    } else {
      fresh = false;
    }
  }
  if (listed.source.accessStatus === "cooldown" && !fresh) {
    return {
      website: {
        state: "temporary_error",
        sourceId: listed.source.registeredSourceId,
        displayName: retailerName(listed.source.registeredSourceId),
        canonicalUrl: listed.source.canonicalUrl,
        selectable: false,
        categoriesFresh: false,
        categories: [],
        acquisitionMode: registered?.acquisitionMode ?? null,
      },
    };
  }
  const presented = presentCategories(categories);
  const state: MonitorWebsiteState = fresh && presented.length > 0 ? "available" : "discovering";
  return {
    website: {
      state,
      sourceId: listed.source.registeredSourceId,
      displayName: retailerName(listed.source.registeredSourceId),
      canonicalUrl: listed.source.canonicalUrl,
      selectable: state === "available",
      categoriesFresh: fresh,
      categories: presented,
      acquisitionMode: registered?.acquisitionMode ?? "SERVER",
    },
  };
}

export async function createBoundedCategoryDiscoverer(): Promise<MonitorCategoryDiscoverer> {
  const [{ productionAdapterFor }, { createMonitorPageFetch, createMonitorResources }] = await Promise.all([
    import("@/services/monitor/monitorRegistry"),
    import("@/services/monitor/monitorHttp"),
  ]);
  return async (input) => {
    const adapter = productionAdapterFor(input.sourceId);
    if (!adapter) return { ok: false, code: "unsupported" };
    const resources = createMonitorResources();
    try {
      const fetchPage = createMonitorPageFetch(resources);
      const result = await adapter.discoverCategories({
        canonicalUrl: input.canonicalUrl,
        registrableDomain: input.registrableDomain,
        fetchPage,
        timeoutMs: CATEGORY_DISCOVERY_TIMEOUT_MS,
        signal: AbortSignal.timeout(CATEGORY_DISCOVERY_TIMEOUT_MS),
      });
      if (!result.ok) {
        return {
          ok: false,
          code:
            result.code === "access_blocked"
              ? "access_blocked"
              : result.code === "unsupported"
                ? "unsupported"
                : "fetch_failed",
        };
      }
      return { ok: true, categories: result.value.categories.slice(0, CATEGORY_DISCOVERY_LIMIT) };
    } finally {
      resources.close();
    }
  };
}

export async function monitorServiceForRequest(): Promise<MonitorService> {
  const [{ createSupabaseMonitorStore }, { createMonitorService }, { defaultResolveMonitorPlan }] =
    await Promise.all([
      import("@/services/monitor/monitorSupabaseStore"),
      import("@/services/monitor/monitorService"),
      import("@/services/monitor/monitorAuthorization"),
    ]);
  return createMonitorService({
    store: await createSupabaseMonitorStore(),
    resolvePlan: defaultResolveMonitorPlan,
  });
}

export function companionBearer(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(amc_[A-Za-z0-9_-]{40,80})$/.exec(header.trim());
  if (!match?.[1]) {
    throw new MonitorOperationError("CREDENTIAL_REQUIRED", "Companion credential is required.");
  }
  return match[1];
}

export async function issueCredentialForOperator(service: MonitorService) {
  const context = await service.authorizeOperator();
  const issued = await service.issueMonitorCompanionCredential({
    organizationId: context.organizationId,
    userId: context.userId,
  });
  return {
    credentialId: issued.credential.id,
    expiresAt: issued.credential.expiresAt,
    token: issued.token,
  };
}

export async function revokeCredentialForOperator(service: MonitorService, body: Record<string, unknown>) {
  const context = await service.authenticateOwner();
  if (typeof body.credentialId !== "string") throw new MonitorOperationError("INVALID_REQUEST");
  return service.revokeMonitorCompanionCredential({
    organizationId: context.organizationId,
    userId: context.userId,
    credentialId: body.credentialId,
  });
}

/**
 * The bearer selects the current browser credential. A body credential id is rejected.
 * The session must still be the credential owner. This does not sign the operator out.
 */
export async function releaseCurrentCompanionForOperator(service: MonitorService, request: Request) {
  const body = await readJson(request);
  rejectUntrustedReleaseBody(body);
  const context = await service.authenticateOwner();
  return service.releaseCurrentCompanionConnection({
    token: companionBearer(request),
    organizationId: context.organizationId,
    userId: context.userId,
  });
}

/**
 * Session cookies identify the workspace. The bearer identifies the companion credential.
 * Organization and user query values are rejected and are never read as identity.
 */
export async function readCompanionBinding(service: MonitorService, request: Request) {
  rejectUntrustedBindingRequest(new URL(request.url));
  const context = await service.authorizeOperator();
  return service.verifyMonitorCompanionBinding({
    token: companionBearer(request),
    organizationId: context.organizationId,
    userId: context.userId,
  });
}

export async function listCredentialsForOperator(service: MonitorService) {
  const context = await service.authorizeOperator();
  const credentials = await service.listMonitorCompanionCredentials(
    context.organizationId,
    context.userId,
  );
  return { credentials };
}

export async function listCompanionCategoriesForOperator(service: MonitorService, sourceId: string) {
  const context = await service.authorizeOperator();
  const categories = await service.listMonitorCompanionCategories(context.organizationId, sourceId);
  return {
    categories: categories.flatMap((category) => {
      const displayName = selectableCategoryName(category.displayName, category.canonicalUrl);
      if (!displayName) return [];
      return [
        {
          categoryKey: category.categoryKey,
          displayName,
          canonicalUrl: category.canonicalUrl,
          parentCategoryKey: null,
          productFamilyCount: null,
        },
      ];
    }),
  };
}

export async function readCompanionSession(service: MonitorService, request: Request) {
  const token = companionBearer(request);
  const requestedJobId = new URL(request.url).searchParams.get("jobId");
  try {
    const assignment = await service.readMonitorCompanionAssignment(token);
    return { assignment, terminal: null };
  } catch (error) {
    if (error instanceof MonitorOperationError && error.code === "NOT_FOUND" && !requestedJobId) {
      return { assignment: null, terminal: null, session: "idle" as const };
    }
    if (!(error instanceof MonitorOperationError) || error.code !== "NOT_FOUND" || !requestedJobId) throw error;
    const terminal = await service.readMonitorCompanionTerminal({ token, jobId: requestedJobId });
    return { assignment: null, terminal };
  }
}

export async function ingestCompanionForCredential(
  service: MonitorService,
  request: Request,
  body: Record<string, unknown>,
) {
  rejectUntrustedTenantFields(body);
  if (typeof body.jobId !== "string" || typeof body.batchId !== "string" || !Array.isArray(body.observations)) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  const result = await service.ingestMonitorCompanionBatch({
    token: companionBearer(request),
    jobId: body.jobId,
    batchId: body.batchId,
    observations: body.observations as never,
    contract: body.contract,
    collectorSession: body.collectorSession,
    extensionVersion: body.extensionVersion,
  });
  return { ingestion: result };
}

export async function finishCompanionForCredential(
  service: MonitorService,
  request: Request,
  body: Record<string, unknown>,
) {
  rejectUntrustedTenantFields(body);
  if (typeof body.jobId !== "string") throw new MonitorOperationError("INVALID_REQUEST");
  const job = await service.finishMonitorCompanionCollection({
    token: companionBearer(request),
    jobId: body.jobId,
    report: {
      outcome: body.outcome,
      categories: body.categories,
      contract: body.contract,
      sourceId: body.sourceId,
      browserAcquisition: body.browserAcquisition,
    },
    collectorSession: body.collectorSession,
    extensionVersion: body.extensionVersion,
  });
  return { job: presentJob(job), continuation: companionContinuation(job) };
}

export async function saveCompanionCategoriesForCredential(
  service: MonitorService,
  request: Request,
  body: Record<string, unknown>,
) {
  rejectUntrustedTenantFields(body);
  if (typeof body.websiteUrl !== "string" || !Array.isArray(body.categories)) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  const categories = await service.saveMonitorCompanionCategories({
    token: companionBearer(request),
    websiteUrl: body.websiteUrl,
    categories: body.categories as Array<{ url?: unknown; label?: unknown }>,
  });
  return { categories: categories.map((category) => ({
    categoryKey: category.categoryKey,
    displayName: category.displayName,
    canonicalUrl: category.canonicalUrl,
  })) };
}
