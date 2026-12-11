/**
 * Browser companion ingestion.
 * Observations are untrusted client input. Thresholds are recomputed here.
 * Rows stay on the submitting organization's job and are not published to the shared pool.
 */

import { randomUUID } from "node:crypto";

import { selectableCategoryName } from "@/lib/monitor/categoryLabel";
import { collectorOwns } from "@/lib/monitor/collectorOwnership";
import { mergeVariantEvidence } from "@/lib/monitor/variantEvidence";
import { companionVersionAccepted } from "@/lib/monitor/companionCommandProtocol";
import { mergeCategoryCoverageDiagnostics } from "@/lib/monitor/coverageDiagnostic";
import {
  BROWSER_COMPANION_ACTOR,
  browserCompanionAbsoluteCap,
  browserCompanionCollectionDeadline,
  browserCompanionLease,
  browserCompanionNextRetailerDeadline,
  browserCompanionWaitingDeadline,
  buildBrowserCompanionCoverage,
  isBrowserCompanionJob,
  SFRA_COMPANION_PARSER_VERSION,
} from "@/services/monitor/monitorAcquisition";
import { resolveColorIdentity } from "@/services/monitor/monitorColorIdentity";
import { retainWeeklyEvidence } from "@/services/monitor/wsi/weeklyEvidenceProvenance";
import type { CompanionCategorySuggestion } from "@/services/monitor/monitorCompanionAuth";
import { resolveCompanionCredential } from "@/services/monitor/monitorCompanionAuth";
import type { MonitorPlanResolver } from "@/services/monitor/monitorAuthorization";
import { matchMonitorCriterion } from "@/services/monitor/monitorCriterion";
import {
  alignCoverageToSnapshot,
  completedSourceIsAccounted,
  deriveMonitorTerminalStatus,
} from "@/services/monitor/monitorExecution";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { MONITOR_MAX_OBSERVATION_PAYLOAD_CHARS } from "@/services/monitor/monitorRuntime";
import { readBrowserFamilyEvidence } from "@/services/monitor/wsi/browserCompanionEvidence";
import { persistBrowserWeeklyBaseline } from "@/services/monitor/wsi/browserWeeklyPersistence";
import { normalizeMonitorObservationDraft } from "@/services/monitor/monitorObservation";
import { getMonitorSource, isMonitorCategoryUrl } from "@/services/monitor/monitorSources";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import {
  mergeBrowserAcquisition,
  readBrowserAcquisitionEconomics,
  type BrowserAcquisitionEconomics,
} from "@/services/monitor/acquisitionEconomics";
import {
  MONITOR_ADAPTER_VERSION,
  type MonitorExecutionCursor,
  type MonitorJob,
  isTerminalMonitorStatus,
  type MonitorObservation,
  type MonitorProgress,
  type MonitorSelection,
  type MonitorSourceCoverage,
  type MonitorTerminalStatus,
} from "@/services/monitor/monitorTypes";

const BATCH_LIMIT = 20;
const BATCH_CHARS = 200_000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const MAX_AGE_MS = 48 * 60 * 60 * 1000;
const BATCH_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,79}$/;
const COLLECTOR_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,80}$/;
const SFRA_PRODUCT = /-\d{12,}\.html$/i;

export const COMPANION_ACQUISITION_CONTRACT = "m36";
/** Required before a companion may advance a monitor that names more than one retailer. */
export const COMPANION_SEQUENTIAL_CONTRACT = "m38j";

const OPEN_RETAILER = new Set(["pending", "discovering", "extracting"]);

export type CompanionContinuationKind =
  | "next_retailer"
  | "execution_complete"
  | "execution_limited"
  | "execution_stopped";

export type CompanionContinuation = {
  kind: CompanionContinuationKind;
  sourceId: string | null;
  retailer: string | null;
  categoryUrls: string[];
  completedRetailers: number;
  requiredRetailers: number;
  priorOutcome: "complete" | "limited" | "failed" | null;
};

export type CompanionObservationInput = {
  sourceId?: unknown;
  familyId?: unknown;
  productUrl?: unknown;
  categoryUrl?: unknown;
  productName?: unknown;
  category?: unknown;
  priceAmount?: unknown;
  currency?: unknown;
  colorPatternIds?: unknown;
  colorPatternNames?: unknown;
  distinctVariationCount?: unknown;
  thresholdMatch?: unknown;
  sizes?: unknown;
  lengths?: unknown;
  imageUrl?: unknown;
  observedAt?: unknown;
  variants?: unknown;
  popularity?: unknown;
};

export type CompanionCategoryReport = {
  categoryUrl?: unknown;
  pagesRead?: unknown;
  naturalEnd?: unknown;
  safetyBoundHit?: unknown;
  accessDenied?: unknown;
  reason?: unknown;
  declaredListingCount?: unknown;
  enumeratedProductLinks?: unknown;
};

export type CompanionFinishReport = {
  outcome?: unknown;
  categories?: unknown;
  contract?: unknown;
  sourceId?: unknown;
  /** Optional 0.4.2 counts. A 0.4.0 or 0.4.1 finish omits this. */
  browserAcquisition?: unknown;
};

function canonicalComparable(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  parsed.hash = "";
  parsed.username = "";
  parsed.password = "";
  return `${parsed.origin}${decodeURIComponent(parsed.pathname).replace(/\/$/, "")}`.toLowerCase();
}

function selectionAllows(selection: MonitorSelection, categoryUrl: string): boolean {
  if (selection.mode !== "categories") return false;
  let comparable: string;
  try {
    comparable = canonicalComparable(categoryUrl);
  } catch {
    return false;
  }
  return selection.categoryUrls.some((url) => {
    try {
      return canonicalComparable(url) === comparable;
    } catch {
      return false;
    }
  });
}

function assertProductBinding(sourceId: string, productUrl: string, familyId: string): void {
  const source = getMonitorSource(sourceId);
  if (!source || source.acquisitionMode !== "BROWSER_COMPANION") {
    throw new MonitorOperationError("UNSUPPORTED_SOURCE", "This retailer is not collected by the companion.");
  }
  let parsed: URL;
  try {
    parsed = new URL(productUrl);
  } catch {
    throw new MonitorOperationError("INVALID_OBSERVATION", "Product URL is invalid.");
  }
  const path = decodeURIComponent(parsed.pathname);
  const sku = path.match(/-(\d{12,})\.html$/i)?.[1];
  if (!SFRA_PRODUCT.test(path) || !sku || !sku.startsWith(familyId)) {
    throw new MonitorOperationError("INVALID_OBSERVATION", "Product URL does not match the family identity.");
  }
}

function activatingCollection(job: MonitorJob): boolean {
  return job.progress.companionPhase !== "collecting";
}

function retailerLabel(sourceId: string): string {
  return getMonitorSource(sourceId)?.displayName ?? sourceId;
}

function categoryUrlsFor(selection: MonitorSelection): string[] {
  return selection.mode === "categories" ? [...selection.categoryUrls] : [];
}

function alignedCoverage(job: MonitorJob): MonitorSourceCoverage[] {
  return alignCoverageToSnapshot(
    job.configurationSnapshot,
    job.sourceCoverage.length > 0 ? job.sourceCoverage : buildBrowserCompanionCoverage(job.configurationSnapshot),
  );
}

function openRetailer(coverage: readonly MonitorSourceCoverage[]): MonitorSourceCoverage | null {
  return coverage.find((source) => OPEN_RETAILER.has(source.status)) ?? null;
}

function completedRetailerCount(coverage: readonly MonitorSourceCoverage[]): number {
  return coverage.filter((source) => source.status === "completed" && completedSourceIsAccounted(source)).length;
}

function priorRetailerOutcome(coverage: readonly MonitorSourceCoverage[]): "complete" | "limited" | "failed" | null {
  let outcome: "complete" | "limited" | "failed" | null = null;
  for (const source of coverage) {
    if (OPEN_RETAILER.has(source.status)) continue;
    if (source.status === "completed") outcome = "complete";
    else if (source.status === "partial") outcome = "limited";
    else if (source.status === "failed" || source.status === "blocked" || source.status === "cancelled") outcome = "failed";
  }
  return outcome;
}

function reportMatches(categoryUrl: string, reports: readonly CompanionCategoryReport[]): CompanionCategoryReport | null {
  return (
    reports.find((item) => {
      if (typeof item.categoryUrl !== "string") return false;
      try {
        return canonicalComparable(item.categoryUrl) === canonicalComparable(categoryUrl);
      } catch {
        return false;
      }
    }) ?? null
  );
}

function categoryReportIsComplete(report: CompanionCategoryReport | null): boolean {
  if (!report) return false;
  const pages = report.pagesRead;
  return (
    report.naturalEnd === true &&
    report.safetyBoundHit !== true &&
    report.accessDenied !== true &&
    typeof pages === "number" &&
    Number.isInteger(pages) &&
    pages >= 1
  );
}

function retailerReportsAreComplete(selection: MonitorSelection, reports: readonly CompanionCategoryReport[]): boolean {
  const selected = categoryUrlsFor(selection);
  if (selected.length === 0) return false;
  return selected.every((url) => categoryReportIsComplete(reportMatches(url, reports)));
}

async function ownedBrowserJob(
  store: MonitorStore,
  organizationId: string,
  jobId: string,
): Promise<MonitorJob> {
  const job = await store.getJob(organizationId, jobId);
  if (!job) {
    const other = await store.getJobById(jobId);
    if (other && other.organizationId !== organizationId) {
      throw new MonitorOperationError("CROSS_ORGANIZATION", "CROSS_ORGANIZATION");
    }
    throw new MonitorOperationError("NOT_FOUND");
  }
  if (!isBrowserCompanionJob(job)) {
    throw new MonitorOperationError("SERVER_ACQUISITION_REQUIRED", "This execution is a server acquisition.");
  }
  if (job.organizationId !== organizationId) {
    throw new MonitorOperationError("CROSS_ORGANIZATION", "CROSS_ORGANIZATION");
  }
  return job;
}

function browserAcquisitionFromFinish(stored: unknown, incoming: unknown): BrowserAcquisitionEconomics | null {
  if (incoming == null) return null;
  const parsed = readBrowserAcquisitionEconomics(incoming);
  if (!parsed) throw new MonitorOperationError("INVALID_REQUEST", "Browser acquisition telemetry is invalid.");
  const merged = mergeBrowserAcquisition(readBrowserAcquisitionEconomics(stored), parsed);
  if (!merged) throw new MonitorOperationError("INVALID_REQUEST", "Browser acquisition telemetry is invalid.");
  return merged;
}

function progressFrom(job: MonitorJob, patch: Partial<MonitorProgress>): MonitorProgress {
  return retainWeeklyEvidence(
    {
      ...job.progress,
      ...patch,
      acquisitionMode: "BROWSER_COMPANION",
      acceptedBatchIds: patch.acceptedBatchIds ?? job.progress.acceptedBatchIds,
      collectorOwner: patch.collectorOwner ?? job.progress.collectorOwner,
      categoryCoverageDiagnostics: patch.categoryCoverageDiagnostics ?? job.progress.categoryCoverageDiagnostics,
    },
    job.progress,
  );
}

function readCollectorSession(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !COLLECTOR_SESSION_ID.test(value)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Collector session is invalid.");
  }
  return value;
}

function readExtensionVersion(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !companionVersionAccepted(value)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Extension version is invalid.");
  }
  return value;
}

async function claimExecutionCollector(input: {
  store: MonitorStore;
  organizationId: string;
  jobId: string;
  collectorSession: unknown;
  extensionVersion: unknown;
}): Promise<MonitorJob> {
  const claim = await input.store.claimBrowserCollector({
    organizationId: input.organizationId,
    jobId: input.jobId,
    sessionId: readCollectorSession(input.collectorSession),
    extensionVersion: readExtensionVersion(input.extensionVersion),
  });
  if (claim.outcome === "rejected") {
    throw new MonitorOperationError("COLLECTOR_REJECTED", "Another collector owns this execution.");
  }
  if (claim.outcome === "unavailable" || !claim.job) throw new MonitorOperationError("NOT_FOUND");
  if (claim.outcome === "closed") {
    if (claim.job.cancellationRequestedAt || claim.job.status === "cancelled") {
      throw new MonitorOperationError("CANCELLED", "The search was cancelled.");
    }
    throw new MonitorOperationError("NOT_CANCELLABLE", "This collection is no longer accepting observations.");
  }
  return claim.job;
}

export async function readCompanionAssignment(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
}): Promise<{
  jobId: string;
  monitorId: string;
  sourceId: string;
  retailer: string;
  categoryUrls: string[];
  cancellationRequested: boolean;
  status: MonitorJob["status"];
  contract: typeof COMPANION_ACQUISITION_CONTRACT | typeof COMPANION_SEQUENTIAL_CONTRACT;
  completedRetailers: number;
  requiredRetailers: number;
  retailerPosition: number;
  monitorName: string;
  acceptedTotal: number;
  retailerAccepted: number;
  priorOutcome: "complete" | "limited" | "failed" | null;
  absoluteCapAt: string;
}> {
  const credential = await resolveCompanionCredential(input);
  await input.store.recoverExpired();
  const jobs = await input.store.listJobs({
    organizationId: credential.organizationId,
    monitorId: null,
    limit: 20,
  });
  const job = jobs.find(
    (item) => isBrowserCompanionJob(item) && (item.status === "processing" || item.status === "queued"),
  );
  if (!job) throw new MonitorOperationError("NOT_FOUND", "No companion collection is waiting.");
  const coverage = alignedCoverage(job);
  const current = openRetailer(coverage);
  if (!current) {
    await settleFinishedCompanion({ ...input, organizationId: credential.organizationId, job });
    throw new MonitorOperationError("NOT_FOUND", "No companion collection is waiting.");
  }
  const source = job.configurationSnapshot.sources.find((item) => item.sourceId === current.sourceId);
  if (!source || source.selection.mode !== "categories") {
    throw new MonitorOperationError("INVALID_CONFIGURATION");
  }
  const requiredRetailers = job.configurationSnapshot.sources.length;
  return {
    jobId: job.id,
    monitorId: job.monitorId,
    sourceId: source.sourceId,
    retailer: retailerLabel(source.sourceId),
    categoryUrls: categoryUrlsFor(source.selection),
    cancellationRequested: job.cancellationRequestedAt != null,
    status: job.status,
    contract: requiredRetailers > 1 ? COMPANION_SEQUENTIAL_CONTRACT : COMPANION_ACQUISITION_CONTRACT,
    completedRetailers: completedRetailerCount(coverage),
    requiredRetailers,
    retailerPosition: job.configurationSnapshot.sources.findIndex((item) => item.sourceId === source.sourceId) + 1,
    monitorName: job.configurationSnapshot.name,
    acceptedTotal: job.progress.familiesAnalyzed,
    retailerAccepted: current.familiesAnalyzed,
    priorOutcome: priorRetailerOutcome(coverage),
    absoluteCapAt: new Date(browserCompanionAbsoluteCap(job.createdAt, requiredRetailers)).toISOString(),
  };
}

export type CompanionTerminalOutcome = {
  jobId: string;
  monitorId: string;
  monitorName: string;
  status: MonitorTerminalStatus;
  acceptedTotal: number;
  coverageClass: MonitorProgress["coverageClass"];
  analyzedRetailers: string[];
};

/**
 * Read one browser execution the companion already knows.
 * A missing or still-open job is not reported as a terminal outcome.
 */
export async function readCompanionTerminalOutcome(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  jobId: string;
  now: Date;
}): Promise<CompanionTerminalOutcome | null> {
  const credential = await resolveCompanionCredential(input);
  const job = await input.store.getJob(credential.organizationId, input.jobId);
  if (!job || !isBrowserCompanionJob(job) || !isTerminalMonitorStatus(job.status)) return null;
  const analyzedRetailers = alignedCoverage(job)
    .filter((source) => source.familiesAnalyzed > 0)
    .map((source) => retailerLabel(source.sourceId));
  return {
    jobId: job.id,
    monitorId: job.monitorId,
    monitorName: job.configurationSnapshot.name,
    status: job.status,
    acceptedTotal: job.progress.familiesAnalyzed,
    coverageClass: job.progress.coverageClass ?? null,
    analyzedRetailers,
  };
}

export async function ingestCompanionBatch(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
  jobId: string;
  batchId: string;
  observations: CompanionObservationInput[];
  contract?: unknown;
  collectorSession?: unknown;
  extensionVersion?: unknown;
}): Promise<{ inserted: number; merged: number; duplicate: boolean; repeatedLabels: string[] }> {
  const credential = await resolveCompanionCredential(input);
  if (!BATCH_ID.test(input.batchId)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Batch identity is invalid.");
  }
  if (!Array.isArray(input.observations) || input.observations.length === 0 || input.observations.length > BATCH_LIMIT) {
    throw new MonitorOperationError("BATCH_BOUND", "The companion batch exceeds the bound.");
  }
  if (JSON.stringify(input.observations).length > BATCH_CHARS) {
    throw new MonitorOperationError("BATCH_BOUND", "The companion batch exceeds the bound.");
  }
  await ownedBrowserJob(input.store, credential.organizationId, input.jobId);
  await claimExecutionCollector({
    store: input.store,
    organizationId: credential.organizationId,
    jobId: input.jobId,
    collectorSession: input.collectorSession,
    extensionVersion: input.extensionVersion,
  });
  const job = await ownedBrowserJob(input.store, credential.organizationId, input.jobId);
  if (job.cancellationRequestedAt || job.status === "cancelled") {
    throw new MonitorOperationError("CANCELLED", "The search was cancelled.");
  }
  if (job.status !== "processing" && job.status !== "queued") {
    throw new MonitorOperationError("NOT_CANCELLABLE", "This collection is no longer accepting observations.");
  }
  if (job.configurationSnapshot.sources.length > 1 && input.contract !== COMPANION_SEQUENTIAL_CONTRACT) {
    throw new MonitorOperationError(
      "COMPANION_UPDATE_REQUIRED",
      "Update Athena Intelligence Companion before collecting another retailer.",
    );
  }
  const knownBatches = job.progress.acceptedBatchIds ?? [];
  if (knownBatches.includes(input.batchId)) {
    return { inserted: 0, merged: 0, duplicate: true, repeatedLabels: [] };
  }
  const coverageNow = alignedCoverage(job);
  const assigned = openRetailer(coverageNow);
  if (!assigned) {
    throw new MonitorOperationError("NOT_CANCELLABLE", "This collection is no longer accepting observations.");
  }

  const repeatedLabels: string[] = [];
  const built: MonitorObservation[] = [];
  const stamp = input.now.toISOString();
  for (const raw of input.observations) {
    if (!raw || typeof raw !== "object") {
      throw new MonitorOperationError("INVALID_OBSERVATION", "Observation is invalid.");
    }
    if ("publicObservationId" in raw || "organizationId" in raw || "organization_id" in raw) {
      throw new MonitorOperationError("INVALID_REQUEST", "Organization identity is taken from the credential.");
    }
    const sourceId = typeof raw.sourceId === "string" ? raw.sourceId : "";
    const configured = job.configurationSnapshot.sources.find((source) => source.sourceId === sourceId);
    if (!configured) throw new MonitorOperationError("UNSUPPORTED_SOURCE", "Unknown observation source.");
    if (sourceId !== assigned.sourceId) {
      const existing = coverageNow.find((source) => source.sourceId === sourceId);
      if (existing && !OPEN_RETAILER.has(existing.status)) {
        throw new MonitorOperationError("STALE_ASSIGNMENT", "This retailer assignment has already finished.");
      }
      throw new MonitorOperationError("WRONG_RETAILER", "Submit observations for the current retailer only.");
    }
    const categoryUrl = typeof raw.categoryUrl === "string" ? raw.categoryUrl : "";
    if (!isMonitorCategoryUrl(sourceId, categoryUrl) || !selectionAllows(configured.selection, categoryUrl)) {
      throw new MonitorOperationError("INVALID_OBSERVATION", "Category is outside the monitor selection.");
    }
    const familyId = typeof raw.familyId === "string" ? raw.familyId.trim() : "";
    const productUrl = typeof raw.productUrl === "string" ? raw.productUrl : "";
    assertProductBinding(sourceId, productUrl, familyId);
    // Client match flags and client variation counts are not trusted.
    const colors = resolveColorIdentity({
      colorPatternIds: raw.colorPatternIds,
      colorPatternNames: raw.colorPatternNames,
      sizes: raw.sizes,
      lengths: raw.lengths,
    });
    repeatedLabels.push(...colors.repeatedLabels);
    const observedAt = typeof raw.observedAt === "string" ? raw.observedAt : "";
    const observedMs = Date.parse(observedAt);
    if (!Number.isFinite(observedMs)) {
      throw new MonitorOperationError("INVALID_OBSERVATION", "Observation timestamp is invalid.");
    }
    if (observedMs > input.now.getTime() + FUTURE_SKEW_MS || input.now.getTime() - observedMs > MAX_AGE_MS) {
      throw new MonitorOperationError("INVALID_OBSERVATION", "Observation timestamp is outside the collection window.");
    }
    const evidence = readBrowserFamilyEvidence(raw, sourceId);
    if (evidence) {
      evidence.variants = mergeVariantEvidence(
        evidence.variants.map((variant) =>
          "observedAt" in variant && typeof (variant as { observedAt?: unknown }).observedAt === "string"
            ? variant
            : { ...variant, observedAt },
        ),
        [],
      ).map((variant) => ({
        optionId: variant.optionId,
        ref: null,
        colorId: variant.colorId,
        state: variant.state,
        ...(variant.lengthId ? { lengthId: variant.lengthId } : {}),
        ...(variant.values ? { values: variant.values } : {}),
        ...(variant.observedAt ? { observedAt: variant.observedAt } : {}),
      }));
    }
    const normalized = normalizeMonitorObservationDraft(
      {
        sourceId,
        familyId,
        productUrl,
        productName: raw.productName,
        category: raw.category,
        priceAmount: raw.priceAmount,
        currency: raw.currency,
        colorPatternIds: colors.colorPatternIds,
        colorPatternNames: colors.colorPatternNames,
        distinctVariationCount: colors.distinctVariationCount,
        sizes: raw.sizes,
        lengths: raw.lengths,
        imageUrl: raw.imageUrl,
        observedAt,
        categoryIds: [categoryKeyFromUrl(categoryUrl)],
      },
      job.configurationSnapshot.criterion,
    );
    const payload = evidence ? { ...normalized.payload, browserEvidence: evidence } : normalized.payload;
    if (JSON.stringify(payload).length > MONITOR_MAX_OBSERVATION_PAYLOAD_CHARS) {
      throw new MonitorOperationError("INVALID_OBSERVATION", "Observation payload exceeds the bound.");
    }
    const allowedCategoryIds =
      configured.selection.mode === "categories" ? (configured.selection.categoryIds ?? []) : [];
    const categoryKey = categoryKeyFromUrl(categoryUrl);
    const categoryIds = allowedCategoryIds.includes(categoryKey) ? [categoryKey] : [];
    built.push({
      id: randomUUID(),
      organizationId: job.organizationId,
      monitorId: job.monitorId,
      jobId: job.id,
      sourceId: normalized.sourceId,
      familyId: normalized.familyId,
      productUrl: normalized.productUrl,
      observedAt: normalized.observedAt,
      thresholdMatch: normalized.payload.thresholdMatch,
      payloadVersion: normalized.payload.version,
      payload,
      publicObservationId: "",
      sharedSourceId: "",
      reused: false,
      adapterId: "sfra",
      adapterVersion: MONITOR_ADAPTER_VERSION,
      schemaVersion: 1,
      contentKey: `browser:${job.id}:${normalized.sourceId}:${normalized.familyId}`,
      categoryIds,
      discoveryCoverageId: null,
      createdAt: stamp,
      acquisitionChannel: "browser_companion",
      parserVersion: SFRA_COMPANION_PARSER_VERSION,
      provenance: {
        version: 1,
        channel: "browser_companion",
        adapterId: "sfra",
        adapterVersion: MONITOR_ADAPTER_VERSION,
        parserVersion: SFRA_COMPANION_PARSER_VERSION,
        collectorSessionId: job.progress.collectorOwner?.sessionId ?? null,
        ...(job.progress.collectorOwner?.extensionVersion
          ? { extensionVersion: job.progress.collectorOwner.extensionVersion }
          : {}),
        batchId: input.batchId,
      },
    });
  }

  const published = await input.store.publishPrivateObservations({
    organizationId: credential.organizationId,
    jobId: job.id,
    observations: built,
  });
  if (published == null) throw new MonitorOperationError("NOT_FOUND");
  const stored = await input.store.listObservations(credential.organizationId, job.id);
  const matching = stored.filter((observation) => observation.thresholdMatch === true).length;
  const coverage = coverageNow.map((source) => {
    if (source.sourceId !== assigned.sourceId) return source;
    const rows = stored.filter((observation) => observation.sourceId === source.sourceId);
    return {
      ...source,
      status: "extracting" as const,
      familiesAnalyzed: rows.length,
      familiesDiscovered: rows.length,
      familiesExtracted: rows.length,
      familiesMatching: rows.filter((observation) => observation.thresholdMatch === true).length,
      familiesFailed: 0,
      failedFamilyIds: [],
    };
  });
  const nextBatches = [...knownBatches, input.batchId].slice(-30);
  const activating = activatingCollection(job);
  const retailerCount = job.configurationSnapshot.sources.length;
  const executionDeadlineAt = activating
    ? browserCompanionCollectionDeadline(job.createdAt, input.now, retailerCount)
    : null;
  await input.store.recordBrowserCompanionProgress({
    organizationId: credential.organizationId,
    jobId: job.id,
    claimExpiresAt: browserCompanionLease(input.now, executionDeadlineAt ?? job.executionDeadlineAt),
    executionDeadlineAt,
    progress: progressFrom(job, {
      companionPhase: "collecting",
      phase: "extract",
      familiesDiscovered: stored.length,
      familiesAnalyzed: stored.length,
      familiesPersisted: stored.length,
      familiesExtracted: stored.length,
      familiesMatching: matching,
      familiesReused: 0,
      currentSourceId: assigned.sourceId,
      updatedAt: stamp,
      acceptedBatchIds: nextBatches,
      coverageClass: null,
    }),
    sourceCoverage: coverage,
  });
  return {
    inserted: published.inserted,
    merged: published.merged,
    duplicate: false,
    repeatedLabels: [...new Set(repeatedLabels)],
  };
}

function categoryReports(value: unknown): CompanionCategoryReport[] {
  if (!Array.isArray(value)) {
    throw new MonitorOperationError("INVALID_REQUEST", "Category coverage is required.");
  }
  return value.filter((item): item is CompanionCategoryReport => !!item && typeof item === "object");
}

type RetailerDecision = {
  status: MonitorSourceCoverage["status"];
  discoveryStatus: MonitorSourceCoverage["discoveryStatus"];
  discoveryCoverageId: string | null;
  errorCode: string | null;
  outcome: "completed" | "partial" | "failed" | "blocked" | "cancelled";
};

function decideRetailer(
  job: MonitorJob,
  source: { sourceId: string; selection: MonitorSelection },
  outcome: string,
  reports: readonly CompanionCategoryReport[],
): RetailerDecision {
  if (outcome === "access_denied") {
    return {
      status: "blocked",
      discoveryStatus: "failed",
      discoveryCoverageId: null,
      errorCode: "ACCESS_DENIED",
      outcome: "blocked",
    };
  }
  if (outcome === "interrupted") {
    return {
      status: "partial",
      discoveryStatus: "partial",
      discoveryCoverageId: null,
      errorCode: "COLLECTION_INTERRUPTED",
      outcome: "partial",
    };
  }
  if (outcome === "completed_category" && retailerReportsAreComplete(source.selection, reports)) {
    return {
      status: "completed",
      discoveryStatus: "completed",
      discoveryCoverageId: `browser:${job.id}:${source.sourceId}`,
      errorCode: null,
      outcome: "completed",
    };
  }
  return {
    status: "partial",
    discoveryStatus: "partial",
    discoveryCoverageId: null,
    errorCode: "PARTIAL_COVERAGE",
    outcome: "partial",
  };
}

function withRetailerDecision(
  coverage: readonly MonitorSourceCoverage[],
  sourceId: string,
  decision: RetailerDecision,
  stored: readonly MonitorObservation[],
  stamp: string,
): MonitorSourceCoverage[] {
  return coverage.map((source) => {
    if (source.sourceId !== sourceId) return source;
    const rows = stored.filter((observation) => observation.sourceId === source.sourceId);
    return {
      ...source,
      status: decision.status,
      errorCode: decision.errorCode,
      familiesAnalyzed: rows.length,
      familiesDiscovered: rows.length,
      familiesExtracted: rows.length,
      familiesMatching: rows.filter((observation) => observation.thresholdMatch === true).length,
      familiesFailed: 0,
      failedFamilyIds: [],
      discoveryStatus: decision.discoveryStatus,
      discoveryCoverageId: decision.discoveryCoverageId,
      discoveredAt: stamp,
    };
  });
}

function executionCursor(job: MonitorJob, storedCount: number): MonitorExecutionCursor {
  return job.executionCursor.sources.length
    ? job.executionCursor
    : {
        version: 1,
        sources: job.configurationSnapshot.sources.map((source) => ({
          sourceId: source.sourceId,
          phase: "extract" as const,
          nextIndex: storedCount,
          categoryUrl: source.selection.mode === "categories" ? (source.selection.categoryUrls[0] ?? null) : null,
        })),
      };
}

function overallCompanionTerminal(coverage: readonly MonitorSourceCoverage[]): {
  status: MonitorTerminalStatus;
  coverageClass: MonitorProgress["coverageClass"];
  errorCode: string | null;
  errorMessage: string | null;
} {
  const status = deriveMonitorTerminalStatus(coverage) ?? "failed";
  if (status === "completed") {
    return {
      status,
      coverageClass: "completed_category",
      errorCode: null,
      errorMessage: null,
    };
  }
  if (status === "blocked") {
    return {
      status,
      coverageClass: "interrupted",
      errorCode: "ACCESS_DENIED",
      errorMessage: "The retailer page denied access or showed a challenge.",
    };
  }
  if (status === "failed") {
    return {
      status,
      coverageClass: "interrupted",
      errorCode: "COLLECTION_FAILED",
      errorMessage: "The companion collection failed.",
    };
  }
  if (status === "cancelled") {
    return {
      status,
      coverageClass: "interrupted",
      errorCode: "CANCELLED",
      errorMessage: "The companion collection was cancelled.",
    };
  }
  const unfinished = coverage.filter((source) => source.status !== "completed");
  const interrupted =
    unfinished.length > 0 && unfinished.every((source) => source.errorCode === "COLLECTION_INTERRUPTED");
  return {
    status: "partial",
    coverageClass: interrupted ? "interrupted" : "partial_sample",
    errorCode: interrupted ? "COLLECTION_INTERRUPTED" : "PARTIAL_COVERAGE",
    errorMessage: interrupted
      ? "The companion collection stopped before the category ended."
      : "Category collection did not reach an accessible end. Coverage stays partial.",
  };
}

function companionProgress(
  job: MonitorJob,
  stored: readonly MonitorObservation[],
  stamp: string,
  patch: Partial<MonitorProgress>,
): MonitorProgress {
  return progressFrom(job, {
    phase: "extract",
    familiesDiscovered: stored.length,
    familiesAnalyzed: stored.length,
    familiesPersisted: stored.length,
    familiesExtracted: stored.length,
    familiesMatching: stored.filter((row) => row.thresholdMatch === true).length,
    updatedAt: stamp,
    ...patch,
  });
}

async function commitCompanionTerminal(input: {
  store: MonitorStore;
  organizationId: string;
  now: Date;
  job: MonitorJob;
  sourceCoverage: MonitorSourceCoverage[];
  progress: MonitorProgress;
  status: MonitorTerminalStatus;
  errorCode: string | null;
  errorMessage: string | null;
  storedCount: number;
}): Promise<MonitorJob> {
  await input.store.recordBrowserCompanionProgress({
    organizationId: input.organizationId,
    jobId: input.job.id,
    claimExpiresAt: browserCompanionLease(input.now, input.job.executionDeadlineAt),
    progress: input.progress,
    sourceCoverage: input.sourceCoverage,
  });
  const claimToken = (await input.store.getJob(input.organizationId, input.job.id))?.claimToken ?? input.job.claimToken;
  if (!claimToken) throw new MonitorOperationError("STALE_CLAIM");
  const finalized = await input.store.finalize({
    jobId: input.job.id,
    claimToken,
    status: input.status,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    errorMetadata: null,
    sourceCoverage: input.sourceCoverage,
    progress: input.progress,
    executionCursor: executionCursor(input.job, input.storedCount),
  });
  if (!finalized) throw new MonitorOperationError("STALE_CLAIM");
  return finalized;
}

async function settleFinishedCompanion(input: {
  store: MonitorStore;
  organizationId: string;
  now: Date;
  job: MonitorJob;
}): Promise<MonitorJob | null> {
  if (input.job.status !== "processing" && input.job.status !== "queued") return input.job;
  const coverage = alignedCoverage(input.job);
  if (openRetailer(coverage)) return null;
  const stored = await input.store.listObservations(input.organizationId, input.job.id);
  const terminal = overallCompanionTerminal(coverage);
  if (terminal.status === "completed" && !coverage.every((source) => completedSourceIsAccounted(source))) {
    throw new MonitorOperationError("INCOMPLETE_COVERAGE");
  }
  const stamp = input.now.toISOString();
  return commitCompanionTerminal({
    store: input.store,
    organizationId: input.organizationId,
    now: input.now,
    job: input.job,
    sourceCoverage: coverage,
    progress: companionProgress(input.job, stored, stamp, {
      companionPhase: null,
      coverageClass: terminal.coverageClass,
      currentSourceId: null,
    }),
    status: terminal.status,
    errorCode: terminal.errorCode,
    errorMessage: terminal.errorMessage,
    storedCount: stored.length,
  });
}

export function companionContinuation(job: MonitorJob): CompanionContinuation {
  const coverage = alignedCoverage(job);
  const requiredRetailers = job.configurationSnapshot.sources.length;
  const completedRetailers = completedRetailerCount(coverage);
  const priorOutcome = priorRetailerOutcome(coverage);
  const current = openRetailer(coverage);
  if ((job.status === "processing" || job.status === "queued") && current) {
    const source = job.configurationSnapshot.sources.find((item) => item.sourceId === current.sourceId);
    return {
      kind: "next_retailer",
      sourceId: current.sourceId,
      retailer: retailerLabel(current.sourceId),
      categoryUrls: source ? categoryUrlsFor(source.selection) : [],
      completedRetailers,
      requiredRetailers,
      priorOutcome,
    };
  }
  if (job.status === "completed" && coverage.every((source) => completedSourceIsAccounted(source))) {
    return {
      kind: "execution_complete",
      sourceId: null,
      retailer: null,
      categoryUrls: [],
      completedRetailers,
      requiredRetailers,
      priorOutcome,
    };
  }
  if (job.status === "partial") {
    return {
      kind: "execution_limited",
      sourceId: null,
      retailer: null,
      categoryUrls: [],
      completedRetailers,
      requiredRetailers,
      priorOutcome,
    };
  }
  return {
    kind: "execution_stopped",
    sourceId: null,
    retailer: null,
    categoryUrls: [],
    completedRetailers,
    requiredRetailers,
    priorOutcome,
  };
}

export async function finishCompanionCollection(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
  jobId: string;
  report: CompanionFinishReport;
  collectorSession?: unknown;
  extensionVersion?: unknown;
}): Promise<MonitorJob> {
  const credential = await resolveCompanionCredential(input);
  const sessionId = readCollectorSession(input.collectorSession);
  const extensionVersion = readExtensionVersion(input.extensionVersion);
  await input.store.recoverExpired();
  const owned = await ownedBrowserJob(input.store, credential.organizationId, input.jobId);
  if (owned.status !== "processing" && owned.status !== "queued") {
    if (owned.progress.collectorOwner && !collectorOwns(owned.progress.collectorOwner, sessionId)) {
      throw new MonitorOperationError("COLLECTOR_REJECTED", "Another collector owns this execution.");
    }
    return owned;
  }
  const claim = await input.store.claimBrowserCollector({
    organizationId: credential.organizationId,
    jobId: input.jobId,
    sessionId,
    extensionVersion,
  });
  if (claim.outcome === "rejected") {
    throw new MonitorOperationError("COLLECTOR_REJECTED", "Another collector owns this execution.");
  }
  if (claim.outcome === "unavailable" || !claim.job) throw new MonitorOperationError("NOT_FOUND");
  if (claim.outcome === "closed") {
    if (claim.job.progress.collectorOwner && !collectorOwns(claim.job.progress.collectorOwner, sessionId)) {
      throw new MonitorOperationError("COLLECTOR_REJECTED", "Another collector owns this execution.");
    }
    return claim.job;
  }
  const job = claim.job;
  if (job.status !== "processing" && job.status !== "queued") return job;
  if (!job.claimToken) throw new MonitorOperationError("STALE_CLAIM");
  const required = job.configurationSnapshot.sources.length;
  const requested = typeof input.report.sourceId === "string" ? input.report.sourceId : "";
  if (required > 1 && (input.report.contract !== COMPANION_SEQUENTIAL_CONTRACT || !requested)) {
    throw new MonitorOperationError(
      "COMPANION_UPDATE_REQUIRED",
      "Update Athena Intelligence Companion before collecting another retailer.",
    );
  }
  const coverage = alignedCoverage(job);
  const current = openRetailer(coverage);
  const sourceId = requested || current?.sourceId || job.configurationSnapshot.sources[0]?.sourceId || "";
  const configured = job.configurationSnapshot.sources.find((source) => source.sourceId === sourceId);
  if (!configured) {
    throw new MonitorOperationError("WRONG_RETAILER", "Submit the finish report for the current retailer only.");
  }
  const row = coverage.find((source) => source.sourceId === sourceId);
  if (!row) {
    throw new MonitorOperationError("WRONG_RETAILER", "Submit the finish report for the current retailer only.");
  }
  if (!OPEN_RETAILER.has(row.status)) return job;
  if (!current || current.sourceId !== sourceId) {
    throw new MonitorOperationError("WRONG_RETAILER", "Submit the finish report for the current retailer only.");
  }

  const telemetry = browserAcquisitionFromFinish(job.progress.browserAcquisition, input.report.browserAcquisition);
  const telemetryPatch = telemetry ? { browserAcquisition: telemetry } : {};
  const outcome = typeof input.report.outcome === "string" ? input.report.outcome : "";
  const reports = categoryReports(input.report.categories ?? []);
  const categoryCoverageDiagnostics = mergeCategoryCoverageDiagnostics(job.progress.categoryCoverageDiagnostics, reports);
  const diagnosticPatch =
    categoryCoverageDiagnostics.length > 0 ? { categoryCoverageDiagnostics } : {};
  const stored = await input.store.listObservations(credential.organizationId, job.id);
  const stamp = input.now.toISOString();
  const cancel = job.cancellationRequestedAt != null || outcome === "cancelled";
  const decision = cancel ? null : decideRetailer(job, configured, outcome, reports);
  if (decision?.outcome === "completed") {
    await persistBrowserWeeklyBaseline({
      store: input.store,
      organizationId: credential.organizationId,
      registeredSourceId: sourceId,
      selection: configured.selection,
      observations: stored.filter((observation) => observation.sourceId === sourceId),
      reports,
      now: stamp,
      complete: true,
    });
  }
  const sourceCoverage = cancel
    ? coverage.map((source) => {
        if (!OPEN_RETAILER.has(source.status)) return source;
        const rows = stored.filter((observation) => observation.sourceId === source.sourceId);
        return {
          ...source,
          status: "cancelled" as const,
          errorCode: "CANCELLED",
          familiesAnalyzed: rows.length,
          familiesDiscovered: rows.length,
          familiesExtracted: rows.length,
          familiesMatching: rows.filter((observation) => observation.thresholdMatch === true).length,
          discoveryStatus: null,
          discoveryCoverageId: null,
          discoveredAt: stamp,
        };
      })
    : withRetailerDecision(
        coverage,
        sourceId,
        decision ?? decideRetailer(job, configured, outcome, reports),
        stored,
        stamp,
      );
  const retailerOutcomes = { ...(job.progress.retailerOutcomes ?? {}) };
  for (const source of sourceCoverage) {
    if (OPEN_RETAILER.has(source.status)) continue;
    if (source.status === "completed") retailerOutcomes[source.sourceId] = "completed";
    else if (source.status === "blocked") retailerOutcomes[source.sourceId] = "blocked";
    else if (source.status === "failed") retailerOutcomes[source.sourceId] = "failed";
    else if (source.status === "cancelled") retailerOutcomes[source.sourceId] = "cancelled";
    else retailerOutcomes[source.sourceId] = "partial";
  }

  if (cancel) {
    return commitCompanionTerminal({
      store: input.store,
      organizationId: credential.organizationId,
      now: input.now,
      job,
      sourceCoverage,
      progress: companionProgress(job, stored, stamp, {
        companionPhase: null,
        coverageClass: "interrupted",
        currentSourceId: null,
        retailerOutcomes,
        ...diagnosticPatch,
        ...telemetryPatch,
      }),
      status: "cancelled",
      errorCode: "CANCELLED",
      errorMessage: "The companion collection was cancelled.",
      storedCount: stored.length,
    });
  }

  const next = openRetailer(sourceCoverage);
  if (next) {
    const requestedDeadline = browserCompanionWaitingDeadline(input.now);
    const nextDeadline = browserCompanionNextRetailerDeadline(
      job.createdAt,
      job.executionDeadlineAt,
      requestedDeadline,
      required,
    );
    if (Date.parse(nextDeadline) <= input.now.getTime()) {
      const expired = sourceCoverage.map((source) =>
        OPEN_RETAILER.has(source.status)
          ? {
              ...source,
              status: "partial" as const,
              discoveryStatus: "partial" as const,
              discoveryCoverageId: null,
              errorCode: "COLLECTION_INTERRUPTED",
              discoveredAt: stamp,
            }
          : source,
      );
      for (const source of expired) {
        if (source.status === "partial" && !retailerOutcomes[source.sourceId]) {
          retailerOutcomes[source.sourceId] = "partial";
        }
      }
      const terminal = overallCompanionTerminal(expired);
      return commitCompanionTerminal({
        store: input.store,
        organizationId: credential.organizationId,
        now: input.now,
        job,
        sourceCoverage: expired,
        progress: companionProgress(job, stored, stamp, {
          companionPhase: null,
          coverageClass: terminal.coverageClass,
          currentSourceId: null,
          retailerOutcomes,
          ...diagnosticPatch,
          ...telemetryPatch,
        }),
        status: terminal.status,
        errorCode: terminal.errorCode,
        errorMessage: terminal.errorMessage,
        storedCount: stored.length,
      });
    }
    const progress = companionProgress(job, stored, stamp, {
      companionPhase: "awaiting",
      coverageClass: null,
      currentSourceId: next.sourceId,
      retailerOutcomes,
      ...diagnosticPatch,
      ...telemetryPatch,
    });
    const saved = await input.store.recordBrowserCompanionProgress({
      organizationId: credential.organizationId,
      jobId: job.id,
      claimExpiresAt: browserCompanionLease(input.now, nextDeadline),
      executionDeadlineAt: requestedDeadline,
      refreshExecutionDeadline: true,
      progress,
      sourceCoverage,
    });
    if (!saved) throw new MonitorOperationError("STALE_CLAIM");
    return saved;
  }

  const terminal = overallCompanionTerminal(sourceCoverage);
  if (terminal.status === "completed" && !sourceCoverage.every((source) => completedSourceIsAccounted(source))) {
    throw new MonitorOperationError("INCOMPLETE_COVERAGE");
  }
  return commitCompanionTerminal({
    store: input.store,
    organizationId: credential.organizationId,
    now: input.now,
    job,
    sourceCoverage,
    progress: companionProgress(job, stored, stamp, {
      companionPhase: null,
      coverageClass: terminal.coverageClass,
      currentSourceId: null,
      retailerOutcomes,
      ...diagnosticPatch,
      ...telemetryPatch,
    }),
    status: terminal.status,
    errorCode: terminal.errorCode,
    errorMessage: terminal.errorMessage,
    storedCount: stored.length,
  });
}

export async function saveCompanionCategories(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
  websiteUrl: string;
  categories: Array<{ url?: unknown; label?: unknown }>;
}): Promise<CompanionCategorySuggestion[]> {
  const credential = await resolveCompanionCredential(input);
  const source = sourceFromWebsite(input.websiteUrl);
  if (!source || source.acquisitionMode !== "BROWSER_COMPANION") {
    throw new MonitorOperationError("UNSUPPORTED_SOURCE");
  }
  if (!Array.isArray(input.categories) || input.categories.length > 80) {
    throw new MonitorOperationError("INVALID_REQUEST");
  }
  const suggestions: CompanionCategorySuggestion[] = [];
  const seen = new Set<string>();
  for (const category of input.categories) {
    const url = typeof category.url === "string" ? category.url : "";
    const label = typeof category.label === "string" ? selectableCategoryName(category.label, url) : null;
    if (!isMonitorCategoryUrl(source.id, url) || !label || label.length > 200) continue;
    const key = categoryKeyFromUrl(url);
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push({
      organizationId: credential.organizationId,
      registeredSourceId: source.id,
      canonicalUrl: new URL(url).toString(),
      displayName: label,
      categoryKey: key,
      discoveredAt: input.now.toISOString(),
    });
  }
  await input.store.saveCompanionSuggestions(credential.organizationId, source.id, suggestions);
  return suggestions;
}

function sourceFromWebsite(websiteUrl: string) {
  let host = "";
  try {
    host = new URL(websiteUrl).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
  return ["bonobo", "breal", "cache-cache"]
    .map((id) => getMonitorSource(id))
    .find((source) => source && (host === source.registrableDomain || host.endsWith(`.${source.registrableDomain}`))) ?? null;
}

export function serverThreshold(minimum: number, distinctVariationCount: number | null): boolean | null {
  return matchMonitorCriterion(
    { id: "distinctColorPatternCount", operator: "gte", minimum },
    distinctVariationCount,
  );
}

export { BROWSER_COMPANION_ACTOR };
