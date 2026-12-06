/**
 * Customer metrics and labels for the Market Intelligence dashboard.
 * Counts the latest execution of each monitor. Historical runs are not added together.
 */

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
};

export type DashboardJob = {
  id: string;
  monitorId: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  progress: { familiesAnalyzed: number };
};

export type DashboardMetrics = {
  configuredMonitors: number;
  modelsAnalyzed: number;
  distinctSources: number;
};

export function humanCategoryLabel(value: string): string {
  const leaf = value.split("/").filter(Boolean).pop() ?? value;
  const cleaned = leaf
    .replace(/\.html?$/i, "")
    .replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!cleaned) return value;
  return cleaned.replace(/\p{L}+/gu, (word) => word.charAt(0).toLocaleUpperCase() + word.slice(1));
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
  if (named) return named;
  const readable = humanCategoryLabel(key).trim();
  return readable || key;
}

export type ResultsScopeDescription = {
  monitorName: string | null;
  execution: "latest" | "historical" | "unavailable";
  retailers: string[];
  categories: string[];
  wholeCatalog: boolean;
  executedAt: string | null;
};

/**
 * Describes the one execution currently open in Results.
 * Other monitors are not added together.
 */
export function describeResultsScope(input: {
  selectedJob: {
    id: string;
    monitorId: string;
    createdAt: string;
    configurationSnapshot: { name: string };
    progress: {
      wholeCatalog: boolean;
      categories: readonly string[];
      sources: readonly { retailer: string }[];
    };
  } | null;
  jobs: readonly { id: string; monitorId: string; createdAt: string }[];
}): ResultsScopeDescription {
  if (!input.selectedJob) {
    return {
      monitorName: null,
      execution: "unavailable",
      retailers: [],
      categories: [],
      wholeCatalog: false,
      executedAt: null,
    };
  }
  const latest = latestMonitorJob(input.jobs, input.selectedJob.monitorId);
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
    execution: latest?.id === input.selectedJob.id ? "latest" : "historical",
    retailers,
    categories,
    wholeCatalog: input.selectedJob.progress.wholeCatalog,
    executedAt: input.selectedJob.createdAt,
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
    const latest = latestMonitorJob(input.jobs, monitor.id);
    modelsAnalyzed += latest?.progress.familiesAnalyzed ?? 0;
  }
  return {
    configuredMonitors: input.monitors.length,
    modelsAnalyzed,
    distinctSources: sourceIds.size,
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

export function monitorScopeText(input: {
  sources: readonly DashboardMonitorSource[];
  wholeCatalog: string;
  names?: ReadonlyMap<string, string>;
}): string {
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
  return labels.filter(Boolean).join(", ");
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
