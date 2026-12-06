/**
 * Browser companion ingestion.
 * Observations are untrusted client input. Thresholds are recomputed here.
 * Rows stay on the submitting organization's job and are not published to the shared pool.
 */

import { randomUUID } from "node:crypto";

import {
  BROWSER_COMPANION_ACTOR,
  browserCompanionCollectionDeadline,
  browserCompanionLease,
  buildBrowserCompanionCoverage,
  isBrowserCompanionJob,
  SFRA_COMPANION_PARSER_VERSION,
} from "@/services/monitor/monitorAcquisition";
import { resolveColorIdentity } from "@/services/monitor/monitorColorIdentity";
import type { CompanionCategorySuggestion } from "@/services/monitor/monitorCompanionAuth";
import { resolveCompanionCredential } from "@/services/monitor/monitorCompanionAuth";
import type { MonitorPlanResolver } from "@/services/monitor/monitorAuthorization";
import { matchMonitorCriterion } from "@/services/monitor/monitorCriterion";
import { completedSourceIsAccounted } from "@/services/monitor/monitorExecution";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { normalizeMonitorObservationDraft } from "@/services/monitor/monitorObservation";
import { getMonitorSource, isMonitorCategoryUrl } from "@/services/monitor/monitorSources";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import {
  MONITOR_ADAPTER_VERSION,
  type MonitorConfiguration,
  type MonitorExecutionCursor,
  type MonitorJob,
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
const SFRA_PRODUCT = /-\d{12,}\.html$/i;

export const COMPANION_ACQUISITION_CONTRACT = "m36";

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
};

export type CompanionCategoryReport = {
  categoryUrl?: unknown;
  pagesRead?: unknown;
  naturalEnd?: unknown;
  safetyBoundHit?: unknown;
  accessDenied?: unknown;
};

export type CompanionFinishReport = {
  outcome?: unknown;
  categories?: unknown;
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

function progressFrom(job: MonitorJob, patch: Partial<MonitorProgress>): MonitorProgress {
  return {
    ...job.progress,
    ...patch,
    acquisitionMode: "BROWSER_COMPANION",
    acceptedBatchIds: patch.acceptedBatchIds ?? job.progress.acceptedBatchIds,
  };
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
  contract: typeof COMPANION_ACQUISITION_CONTRACT;
}> {
  const credential = await resolveCompanionCredential(input);
  const jobs = await input.store.listJobs({
    organizationId: credential.organizationId,
    monitorId: null,
    limit: 20,
  });
  const job = jobs.find(
    (item) => isBrowserCompanionJob(item) && (item.status === "processing" || item.status === "queued"),
  );
  if (!job) throw new MonitorOperationError("NOT_FOUND", "No companion collection is waiting.");
  const source = job.configurationSnapshot.sources[0];
  if (!source || source.selection.mode !== "categories") {
    throw new MonitorOperationError("INVALID_CONFIGURATION");
  }
  return {
    jobId: job.id,
    monitorId: job.monitorId,
    sourceId: source.sourceId,
    retailer: getMonitorSource(source.sourceId)?.displayName ?? source.sourceId,
    categoryUrls: [...source.selection.categoryUrls],
    cancellationRequested: job.cancellationRequestedAt != null,
    status: job.status,
    contract: COMPANION_ACQUISITION_CONTRACT,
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
}): Promise<{ inserted: number; duplicate: boolean; repeatedLabels: string[] }> {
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
  const job = await ownedBrowserJob(input.store, credential.organizationId, input.jobId);
  if (job.cancellationRequestedAt || job.status === "cancelled") {
    throw new MonitorOperationError("CANCELLED", "The search was cancelled.");
  }
  if (job.status !== "processing" && job.status !== "queued") {
    throw new MonitorOperationError("NOT_CANCELLABLE", "This collection is no longer accepting observations.");
  }
  const knownBatches = job.progress.acceptedBatchIds ?? [];
  if (knownBatches.includes(input.batchId)) {
    return { inserted: 0, duplicate: true, repeatedLabels: [] };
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
      payload: normalized.payload,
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
  const coverage = job.sourceCoverage.map((source) => ({
    ...source,
    status: "extracting" as const,
    familiesAnalyzed: stored.filter((observation) => observation.sourceId === source.sourceId).length,
    familiesDiscovered: stored.filter((observation) => observation.sourceId === source.sourceId).length,
    familiesExtracted: stored.filter((observation) => observation.sourceId === source.sourceId).length,
    familiesMatching: stored.filter(
      (observation) => observation.sourceId === source.sourceId && observation.thresholdMatch === true,
    ).length,
    discoveryStatus: null,
    discoveryCoverageId: null,
  }));
  const nextBatches = [...knownBatches, input.batchId].slice(-30);
  const activating = activatingCollection(job);
  const executionDeadlineAt = activating
    ? browserCompanionCollectionDeadline(job.createdAt, input.now)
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
      currentSourceId: job.configurationSnapshot.sources[0]?.sourceId ?? null,
      updatedAt: stamp,
      acceptedBatchIds: nextBatches,
      coverageClass: null,
    }),
    sourceCoverage: coverage,
  });
  return {
    inserted: published.inserted,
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

function serverAcceptsComplete(
  configuration: MonitorConfiguration,
  reports: readonly CompanionCategoryReport[],
): boolean {
  const selected = configuration.sources.flatMap((source) =>
    source.selection.mode === "categories" ? source.selection.categoryUrls : [],
  );
  if (selected.length === 0 || reports.length < selected.length) return false;
  return selected.every((url) => {
    const report = reports.find((item) => {
      if (typeof item.categoryUrl !== "string") return false;
      try {
        return canonicalComparable(item.categoryUrl) === canonicalComparable(url);
      } catch {
        return false;
      }
    });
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
  });
}

export async function finishCompanionCollection(input: {
  store: MonitorStore;
  resolvePlan: MonitorPlanResolver;
  token: string;
  now: Date;
  jobId: string;
  report: CompanionFinishReport;
}): Promise<MonitorJob> {
  const credential = await resolveCompanionCredential(input);
  await input.store.recoverExpired();
  const job = await ownedBrowserJob(input.store, credential.organizationId, input.jobId);
  if (job.status !== "processing" && job.status !== "queued") return job;
  if (!job.claimToken) throw new MonitorOperationError("STALE_CLAIM");
  const outcome = typeof input.report.outcome === "string" ? input.report.outcome : "";
  const reports = categoryReports(input.report.categories ?? []);
  const stored = await input.store.listObservations(credential.organizationId, job.id);
  const stamp = input.now.toISOString();
  let status: MonitorTerminalStatus = "partial";
  let coverageClass: MonitorProgress["coverageClass"] = "partial_sample";
  let errorCode: string | null = null;
  let errorMessage: string | null = null;
  let discoveryStatus: MonitorSourceCoverage["discoveryStatus"] = "partial";
  let discoveryCoverageId: string | null = null;

  if (job.cancellationRequestedAt || outcome === "cancelled") {
    status = "cancelled";
    coverageClass = "interrupted";
    errorCode = "CANCELLED";
    errorMessage = "The companion collection was cancelled.";
    discoveryStatus = null;
  } else if (outcome === "access_denied") {
    status = "blocked";
    coverageClass = "interrupted";
    errorCode = "ACCESS_DENIED";
    errorMessage = "The retailer page denied access or showed a challenge.";
    discoveryStatus = "failed";
  } else if (outcome === "interrupted") {
    status = "partial";
    coverageClass = "interrupted";
    errorCode = "COLLECTION_INTERRUPTED";
    errorMessage = "The companion collection stopped before the category ended.";
  } else if (outcome === "completed_category" && serverAcceptsComplete(job.configurationSnapshot, reports)) {
    status = "completed";
    coverageClass = "completed_category";
    discoveryStatus = "completed";
    discoveryCoverageId = `browser:${job.id}`;
  } else {
    status = "partial";
    coverageClass = "partial_sample";
    errorCode = "PARTIAL_COVERAGE";
    errorMessage = "Category collection did not reach an accessible end. Coverage stays partial.";
    discoveryStatus = "partial";
    discoveryCoverageId = null;
  }

  const sourceCoverage = (job.sourceCoverage.length > 0
    ? job.sourceCoverage
    : buildBrowserCompanionCoverage(job.configurationSnapshot)
  ).map((source) => {
    const rows = stored.filter((observation) => observation.sourceId === source.sourceId);
    const next: MonitorSourceCoverage = {
      ...source,
      status: status === "completed" ? "completed" : status === "cancelled" ? "cancelled" : status === "blocked" ? "blocked" : "partial",
      errorCode,
      familiesAnalyzed: rows.length,
      familiesDiscovered: rows.length,
      familiesExtracted: rows.length,
      familiesMatching: rows.filter((observation) => observation.thresholdMatch === true).length,
      familiesFailed: 0,
      failedFamilyIds: [],
      discoveryStatus,
      discoveryCoverageId,
      discoveredAt: stamp,
    };
    return next;
  });

  if (status === "completed" && !sourceCoverage.every((source) => completedSourceIsAccounted(source))) {
    throw new MonitorOperationError("INCOMPLETE_COVERAGE");
  }

  const progress = progressFrom(job, {
    companionPhase: null,
    coverageClass,
    phase: "extract",
    familiesDiscovered: stored.length,
    familiesAnalyzed: stored.length,
    familiesPersisted: stored.length,
    familiesExtracted: stored.length,
    familiesMatching: stored.filter((row) => row.thresholdMatch === true).length,
    updatedAt: stamp,
  });
  const cursor: MonitorExecutionCursor = job.executionCursor.sources.length
    ? job.executionCursor
    : {
        version: 1,
        sources: job.configurationSnapshot.sources.map((source) => ({
          sourceId: source.sourceId,
          phase: "extract" as const,
          nextIndex: stored.length,
          categoryUrl: source.selection.mode === "categories" ? (source.selection.categoryUrls[0] ?? null) : null,
        })),
      };
  await input.store.recordBrowserCompanionProgress({
    organizationId: credential.organizationId,
    jobId: job.id,
    claimExpiresAt: browserCompanionLease(input.now, job.executionDeadlineAt),
    progress,
    sourceCoverage,
  });
  const finalized = await input.store.finalize({
    jobId: job.id,
    claimToken: (await input.store.getJob(credential.organizationId, job.id))?.claimToken ?? job.claimToken,
    status,
    errorCode,
    errorMessage,
    errorMetadata: null,
    sourceCoverage,
    progress,
    executionCursor: cursor,
  });
  if (!finalized) throw new MonitorOperationError("STALE_CLAIM");
  return finalized;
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
    const label = typeof category.label === "string" ? category.label.trim() : "";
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
