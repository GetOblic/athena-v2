/**
 * Customer metrics and labels for the Market Intelligence dashboard.
 * A completed baseline stays the comprehensive count. Without one, the latest eligible partial is used.
 * Running, failed, and cancelled executions are not added and do not replace that snapshot.
 */

import { presentCategoryLabel } from "@/lib/monitor/categoryLabel";
import { commercialModelsAnalyzed } from "@/lib/monitor/familyCounts";
import { opportunityBaselineJob, retailerChecklist } from "@/lib/monitor/monitorNavigation";

export type DashboardAcquisitionId = "autonomous" | "browser_companion";

export type CustomerIntelligenceCatalog = {
  industries: Array<{ id: string; displayName: string }>;
  capabilities: Array<{
    id: string;
    displayName: string;
    description: string;
    industryIds: string[];
    compatibleSourceIds: string[];
    availability: "available";
  }>;
  sources: Array<{
    id: string;
    displayName: string;
    industryId: string;
    industryName: string;
    canonicalWebsite: string;
    supportedCapabilityIds: string[];
    availability: "available";
    requiredCustomerAcquisitionInteraction: {
      id: DashboardAcquisitionId;
      customerActionRequired: boolean;
    };
  }>;
  sourceRequest: {
    kind: "request_new_intelligence_source";
    acceptsArbitraryWebsiteMonitoring: false;
    submissionAvailable: false;
  };
};

export type CreationStep = "industry" | "capability" | "sources" | "scope" | "review";

export const CREATION_STEPS: readonly CreationStep[] = [
  "industry",
  "capability",
  "sources",
  "scope",
  "review",
];

export type DashboardMonitorSource = {
  sourceId: string;
  selection:
    | { mode: "whole_catalog" }
    | { mode: "categories"; categoryUrls?: string[]; categoryIds?: string[] };
};

export type DashboardMonitor = {
  id: string;
  name: string;
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  configuration: { sources: DashboardMonitorSource[] };
  lastSuccessfulJobId?: string | null;
};

export type DashboardJob = {
  id: string;
  monitorId: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  progress: { familiesAnalyzed: number; familiesSuccessful?: number | null };
};

export type DashboardMetrics = {
  configuredMonitors: number;
  modelsAnalyzed: number;
  distinctSources: number;
};

export function humanCategoryLabel(value: string): string {
  return presentCategoryLabel(value);
}

function commercialFamilyCount(job: {
  status: string;
  progress: { familiesAnalyzed: number; familiesSuccessful?: number | null };
}): number {
  const counted = Object.prototype.hasOwnProperty.call(job.progress, "familiesSuccessful");
  return (
    commercialModelsAnalyzed({
      status: job.status,
      processed: job.progress.familiesAnalyzed,
      familiesSuccessful: job.progress.familiesSuccessful,
      successfulCounted: counted,
    }) ?? 0
  );
}

/**
 * Presents an authorized category name.
 * The stored identifier is unchanged. An unknown identifier becomes a readable form of itself.
 */
export function resolveHistoricalCategoryLabel(
  identifier: string | null | undefined,
  names: ReadonlyMap<string, string> = new Map(),
): string | null {
  if (!identifier || !identifier.trim()) return null;
  const key = identifier.trim();
  const named = names.get(key)?.trim();
  if (named) return humanCategoryLabel(named);
  const readable = humanCategoryLabel(key).trim();
  return readable || key;
}

export type ResultsScopeDescription = {
  monitorName: string | null;
  execution: "latest" | "historical" | "unavailable";
  retailers: string[];
  categories: string[];
  wholeCatalog: boolean;
  /** Completion time of the displayed execution, otherwise its creation time. */
  executedAt: string | null;
  /** Customer status of the displayed execution. Omitted only by older fixtures. */
  status?: string | null;
};

/**
 * Describes the one execution currently open in Results.
 * Other monitors are not added together.
 */
function displayedExecutionAt(job: { createdAt: string; completedAt?: string | null }): string {
  const completed = job.completedAt?.trim();
  return completed || job.createdAt;
}

export function describeResultsScope(input: {
  selectedJob: {
    id: string;
    monitorId: string;
    createdAt: string;
    completedAt?: string | null;
    status?: string | null;
    configurationSnapshot: { name: string };
    progress: {
      wholeCatalog: boolean;
      categories: readonly string[];
      sources: readonly { retailer: string }[];
    };
  } | null;
  jobs: readonly { id: string; monitorId: string; createdAt: string }[];
  /**
   * Completed-analysis fallback shown as Latest Intelligence.
   * A newer partial execution does not make this fallback historical.
   */
  fallbackJobId?: string | null;
}): ResultsScopeDescription {
  if (!input.selectedJob) {
    return {
      monitorName: null,
      execution: "unavailable",
      retailers: [],
      categories: [],
      wholeCatalog: false,
      executedAt: null,
      status: null,
    };
  }
  const latest = latestMonitorJob(input.jobs, input.selectedJob.monitorId);
  const currentExecution =
    input.selectedJob.id === latest?.id ||
    (input.fallbackJobId != null && input.selectedJob.id === input.fallbackJobId);
  const retailers: string[] = [];
  const seenRetailers = new Set<string>();
  for (const source of input.selectedJob.progress.sources) {
    const retailer = source.retailer.trim();
    if (!retailer || seenRetailers.has(retailer)) continue;
    seenRetailers.add(retailer);
    retailers.push(retailer);
  }
  const categories: string[] = [];
  const seenCategories = new Set<string>();
  for (const category of input.selectedJob.progress.categories) {
    const label = humanCategoryLabel(category);
    if (!label || seenCategories.has(label)) continue;
    seenCategories.add(label);
    categories.push(label);
  }
  return {
    monitorName: input.selectedJob.configurationSnapshot.name,
    execution: currentExecution ? "latest" : "historical",
    retailers,
    categories,
    wholeCatalog: input.selectedJob.progress.wholeCatalog,
    executedAt: displayedExecutionAt(input.selectedJob),
    status: input.selectedJob.status ?? null,
  };
}

export function monitorCardFigures(input: {
  monitorId: string;
  lastSuccessfulJobId: string | null;
  jobs: readonly {
    id: string;
    monitorId: string;
    status: string;
    createdAt: string;
    progress: {
      familiesAnalyzed: number;
      familiesSuccessful?: number | null;
      currentSourceId?: string | null;
      sources?: ReadonlyArray<{
        sourceId: string;
        retailer: string;
        status: string;
        familiesAnalyzed?: number;
        familiesDiscovered?: number;
        familiesExtracted?: number;
        errorCode?: string | null;
        discoveredAt?: string | null;
      }>;
    };
  }[];
}): {
  modelsAnalyzed: number | null;
  comprehensive: boolean;
  limited: boolean;
  collectedRetailers: string[];
  notReachedRetailers: string[];
} {
  const baseline = opportunityBaselineJob(input.jobs, {
    id: input.monitorId,
    lastSuccessfulJobId: input.lastSuccessfulJobId,
  });
  if (!baseline) {
    return {
      modelsAnalyzed: null,
      comprehensive: false,
      limited: false,
      collectedRetailers: [],
      notReachedRetailers: [],
    };
  }
  const comprehensive = baseline.status === "completed";
  const collectedRetailers: string[] = [];
  const notReachedRetailers: string[] = [];
  const sources = baseline.progress.sources ?? [];
  if (!comprehensive && sources.length > 0) {
    const items = retailerChecklist({
      status: baseline.status,
      terminal: baseline.status !== "queued" && baseline.status !== "processing",
      acquisitionMode: "BROWSER_COMPANION",
      companionPhase: null,
      currentSourceId: baseline.progress.currentSourceId ?? null,
      sources,
    });
    for (const item of items) {
      if (item.state === "completed" || item.state === "limited" || (item.state === "interrupted" && item.familiesAnalyzed > 0)) {
        collectedRetailers.push(item.retailer);
      } else if (item.state === "not_reached") {
        notReachedRetailers.push(item.retailer);
      }
    }
  }
  return {
    modelsAnalyzed: commercialFamilyCount(baseline),
    comprehensive,
    limited: !comprehensive,
    collectedRetailers,
    notReachedRetailers,
  };
}

export function latestMonitorJob<T extends { monitorId: string; createdAt: string }>(
  jobs: readonly T[],
  monitorId: string,
): T | null {
  let latest: T | null = null;
  for (const job of jobs) {
    if (job.monitorId !== monitorId) continue;
    if (!latest || Date.parse(job.createdAt) >= Date.parse(latest.createdAt)) latest = job;
  }
  return latest;
}

export function summarizeMarketIntelligence(input: {
  monitors: readonly DashboardMonitor[];
  jobs: readonly DashboardJob[];
}): DashboardMetrics {
  const sourceIds = new Set<string>();
  let modelsAnalyzed = 0;
  for (const monitor of input.monitors) {
    for (const source of monitor.configuration.sources) sourceIds.add(source.sourceId);
    const baseline = opportunityBaselineJob(input.jobs, {
      id: monitor.id,
      lastSuccessfulJobId: monitor.lastSuccessfulJobId ?? null,
    });
    modelsAnalyzed += baseline ? commercialFamilyCount(baseline) : 0;
  }
  return {
    configuredMonitors: input.monitors.length,
    modelsAnalyzed,
    distinctSources: sourceIds.size,
  };
}

export function mergeDiscoveredCategories<T extends { categoryKey: string }>(
  previousCategories: readonly T[],
  previousSelected: readonly string[],
  discovered: readonly T[],
): { categories: T[]; selectedKeys: string[] } {
  const discoveredKeys = new Set(discovered.map((category) => category.categoryKey));
  const retained = previousCategories.filter(
    (category) => previousSelected.includes(category.categoryKey) && !discoveredKeys.has(category.categoryKey),
  );
  return {
    categories: [...discovered, ...retained],
    selectedKeys: [...previousSelected],
  };
}

export function explicitScopeReady(input: {
  mode: "whole_catalog" | "categories";
  selectedCount: number;
  wholeCatalogSupported: boolean;
}): boolean {
  if (input.mode === "whole_catalog") return input.wholeCatalogSupported;
  return input.selectedCount > 0;
}

export function scopeTextsDiffer(configured: string, executed: string | null | undefined): boolean {
  if (!executed) return false;
  return configured.trim() !== executed.trim();
}

export function selectionMixesAcquisition(
  sources: readonly { interactionId: DashboardAcquisitionId }[],
): boolean {
  const modes = new Set(sources.map((source) => source.interactionId));
  return modes.size > 1;
}

export type NetworkCoverageProjection = {
  industries: CustomerIntelligenceCatalog["industries"];
  capabilities: CustomerIntelligenceCatalog["capabilities"];
  sources: CustomerIntelligenceCatalog["sources"];
  metrics: {
    industries: number;
    sources: number;
    capabilities: number;
  };
};

/** Available industries, sources, and capabilities only. Request-only industries are omitted. */
export function networkCoverageProjection(catalog: CustomerIntelligenceCatalog): NetworkCoverageProjection {
  const capabilities = catalog.capabilities.filter((capability) => capability.availability === "available");
  const capabilityIds = new Set(capabilities.map((capability) => capability.id));
  const industries = catalog.industries.filter((industry) =>
    capabilities.some((capability) => capability.industryIds.includes(industry.id)),
  );
  const industryIds = new Set(industries.map((industry) => industry.id));
  const sources = catalog.sources.filter(
    (source) =>
      source.availability === "available" &&
      industryIds.has(source.industryId) &&
      source.supportedCapabilityIds.some((capabilityId) => capabilityIds.has(capabilityId)),
  );
  return {
    industries,
    capabilities,
    sources,
    metrics: {
      industries: industries.length,
      sources: sources.length,
      capabilities: capabilities.length,
    },
  };
}

export const ANALYSIS_METHODS = ["automatic", "companion"] as const;

export type AnalysisMethodId = (typeof ANALYSIS_METHODS)[number];

export function analysisMethodForInteraction(id: DashboardAcquisitionId): AnalysisMethodId {
  return id === "autonomous" ? "automatic" : "companion";
}

/** Sources that can be chosen for this industry and capability. Order follows the catalog. */
export function compatibleCreationSources(
  catalog: CustomerIntelligenceCatalog,
  industryId: string,
  capabilityId: string,
): CustomerIntelligenceCatalog["sources"] {
  const projection = networkCoverageProjection(catalog);
  const capability = projection.capabilities.find(
    (item) => item.id === capabilityId && item.industryIds.includes(industryId),
  );
  if (!capability || !projection.industries.some((industry) => industry.id === industryId)) return [];
  return projection.sources.filter(
    (source) =>
      source.industryId === industryId &&
      source.supportedCapabilityIds.includes(capability.id) &&
      capability.compatibleSourceIds.includes(source.id),
  );
}

/** Methods that have at least one compatible source. Retailer ids are not assigned here. */
export function availableAnalysisMethods(
  catalog: CustomerIntelligenceCatalog,
  industryId: string,
  capabilityId: string,
): AnalysisMethodId[] {
  const present = new Set<AnalysisMethodId>();
  for (const source of compatibleCreationSources(catalog, industryId, capabilityId)) {
    present.add(analysisMethodForInteraction(source.requiredCustomerAcquisitionInteraction.id));
  }
  return ANALYSIS_METHODS.filter((method) => present.has(method));
}

export function sourcesForAnalysisMethod(
  catalog: CustomerIntelligenceCatalog,
  industryId: string,
  capabilityId: string,
  method: AnalysisMethodId,
): CustomerIntelligenceCatalog["sources"] {
  return compatibleCreationSources(catalog, industryId, capabilityId).filter(
    (source) => analysisMethodForInteraction(source.requiredCustomerAcquisitionInteraction.id) === method,
  );
}

/** One method when every named source agrees. An empty or mixed set has no method. */
export function sharedAnalysisMethod(
  catalog: CustomerIntelligenceCatalog,
  sourceIds: readonly string[],
): AnalysisMethodId | "" {
  const methods = new Set<AnalysisMethodId>();
  for (const sourceId of sourceIds) {
    const source = catalog.sources.find((item) => item.id === sourceId);
    if (!source) continue;
    methods.add(analysisMethodForInteraction(source.requiredCustomerAcquisitionInteraction.id));
  }
  if (methods.size !== 1) return "";
  return [...methods][0]!;
}

export type MethodSwitchPlan = {
  nextMethod: AnalysisMethodId;
  removedSourceIds: string[];
  retainedSourceIds: string[];
  requiresConfirmation: boolean;
};

export function planAnalysisMethodSwitch(input: {
  catalog: CustomerIntelligenceCatalog;
  industryId: string;
  capabilityId: string;
  sourceIds: readonly string[];
  nextMethod: AnalysisMethodId;
}): MethodSwitchPlan {
  const allowed = new Set(
    sourcesForAnalysisMethod(input.catalog, input.industryId, input.capabilityId, input.nextMethod).map(
      (source) => source.id,
    ),
  );
  const retainedSourceIds = input.sourceIds.filter((sourceId) => allowed.has(sourceId));
  const removedSourceIds = input.sourceIds.filter((sourceId) => !allowed.has(sourceId));
  return {
    nextMethod: input.nextMethod,
    removedSourceIds,
    retainedSourceIds,
    requiresConfirmation: removedSourceIds.length > 0,
  };
}

export type GuidedCreationSelection = {
  industryId: string;
  capabilityId: string;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: string[];
  removedSourceIds: string[];
};

/**
 * Drops choices that no longer match the industry, capability, or selected method.
 * A single available method is preselected. Mixed sources stay until a method is chosen.
 */
export function applyGuidedChoice(input: {
  catalog: CustomerIntelligenceCatalog;
  industryId: string;
  capabilityId: string;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: readonly string[];
  preselectSingleMethod: boolean;
}): GuidedCreationSelection {
  const industryId = networkCoverageProjection(input.catalog).industries.some(
    (industry) => industry.id === input.industryId,
  )
    ? input.industryId
    : "";
  const capabilityId = industryId
    ? (networkCoverageProjection(input.catalog).capabilities.find(
        (capability) => capability.id === input.capabilityId && capability.industryIds.includes(industryId),
      )?.id ?? "")
    : "";
  const methods = capabilityId ? availableAnalysisMethods(input.catalog, industryId, capabilityId) : [];
  let analysisMethod: AnalysisMethodId | "" =
    input.analysisMethod !== "" && methods.includes(input.analysisMethod) ? input.analysisMethod : "";
  if (analysisMethod === "" && input.preselectSingleMethod && methods.length === 1) {
    analysisMethod = methods[0]!;
  }
  const compatible = new Set(
    compatibleCreationSources(input.catalog, industryId, capabilityId).map((source) => source.id),
  );
  const allowed = analysisMethod
    ? new Set(
        sourcesForAnalysisMethod(input.catalog, industryId, capabilityId, analysisMethod).map((source) => source.id),
      )
    : compatible;
  const sourceIds = input.sourceIds.filter((sourceId) => allowed.has(sourceId));
  const removedSourceIds = input.sourceIds.filter((sourceId) => !sourceIds.includes(sourceId));
  return { industryId, capabilityId, analysisMethod, sourceIds, removedSourceIds };
}

/**
 * Reads a saved monitor without dropping sources.
 * A mixed-acquisition configuration stays intact and has no single method.
 */
export function existingMonitorCreationSelection(input: {
  catalog: CustomerIntelligenceCatalog;
  sourceIds: readonly string[];
  capabilityId: string | null;
  compatible: boolean;
}): {
  industryId: string;
  capabilityId: string;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: string[];
  classified: boolean;
} {
  const first = input.catalog.sources.find((source) => source.id === input.sourceIds[0]);
  return {
    industryId: first?.industryId ?? input.catalog.industries[0]?.id ?? "",
    capabilityId: input.compatible ? (input.capabilityId ?? "") : "",
    analysisMethod: sharedAnalysisMethod(input.catalog, input.sourceIds),
    sourceIds: [...input.sourceIds],
    classified: input.compatible,
  };
}

export type CreationStepState = "completed" | "current" | "upcoming";

export function creationStepState(current: CreationStep, step: CreationStep): CreationStepState {
  const currentIndex = CREATION_STEPS.indexOf(current);
  const index = CREATION_STEPS.indexOf(step);
  if (index < currentIndex) return "completed";
  if (index === currentIndex) return "current";
  return "upcoming";
}

export function previousCreationStep(step: CreationStep): CreationStep | null {
  const index = CREATION_STEPS.indexOf(step);
  if (index <= 0) return null;
  return CREATION_STEPS[index - 1] ?? null;
}

export function creationContinueEnabled(input: {
  catalog: CustomerIntelligenceCatalog;
  step: CreationStep;
  industryId: string;
  capabilityId: string;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: readonly string[];
  scopes: readonly {
    sourceId: string;
    mode: "whole_catalog" | "categories";
    selectedCount: number;
    wholeCatalogSupported: boolean;
  }[];
}): boolean {
  const projection = networkCoverageProjection(input.catalog);
  if (input.step === "industry") {
    return projection.industries.some((industry) => industry.id === input.industryId);
  }
  if (input.step === "capability") {
    return projection.capabilities.some(
      (capability) => capability.id === input.capabilityId && capability.industryIds.includes(input.industryId),
    );
  }
  if (input.analysisMethod === "") return false;
  const allowed = new Set(
    sourcesForAnalysisMethod(input.catalog, input.industryId, input.capabilityId, input.analysisMethod).map(
      (source) => source.id,
    ),
  );
  if (input.sourceIds.length === 0 || input.sourceIds.some((sourceId) => !allowed.has(sourceId))) return false;
  if (input.step === "sources") return true;
  if (input.step !== "scope") return false;
  return input.sourceIds.every((sourceId) => {
    const scope = input.scopes.find((item) => item.sourceId === sourceId);
    if (!scope) return false;
    return explicitScopeReady({
      mode: scope.mode,
      selectedCount: scope.selectedCount,
      wholeCatalogSupported: scope.wholeCatalogSupported,
    });
  });
}

export type ContextualCreation = {
  industryId: string;
  capabilityId: string;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: string[];
  step: CreationStep;
};

/**
 * Prefills guided creation and skips a step only when that choice is already determined.
 * Market scope stays explicit: a preselected source opens on scope, never on review.
 */
export function resolveContextualCreation(
  catalog: CustomerIntelligenceCatalog,
  input: {
    industryId?: string | null;
    capabilityId?: string | null;
    sourceId?: string | null;
  } = {},
): ContextualCreation {
  const projection = networkCoverageProjection(catalog);
  const requestedSource = input.sourceId
    ? (projection.sources.find((source) => source.id === input.sourceId) ?? null)
    : null;
  let industryId = "";
  if (requestedSource) industryId = requestedSource.industryId;
  else if (input.industryId && projection.industries.some((industry) => industry.id === input.industryId)) {
    industryId = input.industryId;
  } else if (projection.industries.length === 1) industryId = projection.industries[0]!.id;

  const industryCapabilities = industryId
    ? projection.capabilities.filter((capability) => capability.industryIds.includes(industryId))
    : projection.capabilities;
  let capabilityId = "";
  const requestedCapability = input.capabilityId
    ? (industryCapabilities.find((capability) => capability.id === input.capabilityId) ?? null)
    : null;
  if (requestedCapability) {
    capabilityId = requestedCapability.id;
    if (!industryId && requestedCapability.industryIds.length === 1) {
      const onlyIndustry = requestedCapability.industryIds[0]!;
      if (projection.industries.some((industry) => industry.id === onlyIndustry)) industryId = onlyIndustry;
    }
  } else if (requestedSource) {
    const supported = industryCapabilities.filter(
      (capability) =>
        capability.compatibleSourceIds.includes(requestedSource.id) &&
        requestedSource.supportedCapabilityIds.includes(capability.id),
    );
    if (supported.length === 1) capabilityId = supported[0]!.id;
  } else if (industryId && industryCapabilities.length === 1) {
    capabilityId = industryCapabilities[0]!.id;
  }

  const sourceCompatible =
    requestedSource != null &&
    capabilityId !== "" &&
    requestedSource.industryId === industryId &&
    requestedSource.supportedCapabilityIds.includes(capabilityId) &&
    projection.capabilities.some(
      (capability) =>
        capability.id === capabilityId && capability.compatibleSourceIds.includes(requestedSource.id),
    );
  const sourceIds = sourceCompatible && requestedSource ? [requestedSource.id] : [];
  const methods =
    industryId && capabilityId ? availableAnalysisMethods(catalog, industryId, capabilityId) : [];
  const shared = sourceIds.length > 0 ? sharedAnalysisMethod(catalog, sourceIds) : "";
  const analysisMethod: AnalysisMethodId | "" = shared !== "" ? shared : methods.length === 1 ? methods[0]! : "";
  const step: CreationStep = !industryId ? "industry" : !capabilityId ? "capability" : sourceIds.length === 0 ? "sources" : "scope";
  return { industryId, capabilityId, analysisMethod, sourceIds, step };
}

export function monitorScopeLabels(input: {
  sources: readonly DashboardMonitorSource[];
  wholeCatalog: string;
  names?: ReadonlyMap<string, string>;
}): string[] {
  const labels: string[] = [];
  for (const source of input.sources) {
    if (source.selection.mode === "whole_catalog") {
      labels.push(input.wholeCatalog);
      continue;
    }
    const urls = source.selection.categoryUrls ?? [];
    const keys = source.selection.categoryIds ?? [];
    const count = Math.max(urls.length, keys.length);
    for (let index = 0; index < count; index += 1) {
      const key = keys[index];
      const url = urls[index];
      const named = (key && input.names?.get(key)) || (url && input.names?.get(url));
      labels.push(named || humanCategoryLabel(url || key || ""));
    }
  }
  return labels.filter(Boolean);
}

export function monitorScopeText(input: {
  sources: readonly DashboardMonitorSource[];
  wholeCatalog: string;
  names?: ReadonlyMap<string, string>;
}): string {
  return monitorScopeLabels(input).join(", ");
}

export function capabilityPresentation(input: {
  compatible: boolean;
  capabilityId: string | null;
  labels: Readonly<Record<string, string>>;
  unclassified: string;
}): string {
  if (!input.compatible || !input.capabilityId) return input.unclassified;
  return input.labels[input.capabilityId] ?? input.unclassified;
}
