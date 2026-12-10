/**
 * Contextual Market Intelligence navigation.
 * Query state stays on the existing /monitor route. This module does not fetch or score.
 */

export type MonitorWorkspaceSection = "latest" | "evolution" | "history";

export type CreationOrigin = "overview" | "network";

export type MonitorLocation =
  | { surface: "overview" }
  | { surface: "network"; request: boolean }
  | {
      surface: "create";
      editId: string | null;
      origin: CreationOrigin;
      industryId: string | null;
      capabilityId: string | null;
      sourceId: string | null;
    }
  | {
      surface: "workspace";
      monitorId: string;
      section: MonitorWorkspaceSection;
      jobId: string | null;
    };

export type FloatingTaskPhase =
  | "queued"
  | "automatic"
  | "companion_required"
  | "browser_collecting"
  | "finalizing"
  | "cancellation_requested"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled";

export type LatestIntelligencePresentation =
  | "not_analyzed"
  | "in_progress"
  | "empty"
  | "results"
  | "partial";

const WORKSPACE_SECTIONS = new Set<MonitorWorkspaceSection>(["latest", "evolution", "history"]);

export function overviewLocation(): MonitorLocation {
  return { surface: "overview" };
}

export function networkLocation(request = false): MonitorLocation {
  return { surface: "network", request };
}

export function createLocation(
  editId: string | null = null,
  context: {
    origin?: CreationOrigin;
    industryId?: string | null;
    capabilityId?: string | null;
    sourceId?: string | null;
  } = {},
): Extract<MonitorLocation, { surface: "create" }> {
  return {
    surface: "create",
    editId,
    origin: context.origin ?? "overview",
    industryId: context.industryId ?? null,
    capabilityId: context.capabilityId ?? null,
    sourceId: context.sourceId ?? null,
  };
}

/** Creation opened from the Intelligence Network returns there. Every other entry returns to Overview. */
export function creationReturnLocation(location: MonitorLocation): MonitorLocation {
  if (location.surface === "create" && location.origin === "network") return networkLocation(false);
  return overviewLocation();
}

export function workspaceLocation(
  monitorId: string,
  section: MonitorWorkspaceSection = "latest",
  jobId: string | null = null,
): MonitorLocation {
  return { surface: "workspace", monitorId, section, jobId };
}

export function parseMonitorLocation(search: string): MonitorLocation {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const surface = params.get("surface");
  const monitorId = params.get("monitor");
  const sectionValue = params.get("section");
  const section = WORKSPACE_SECTIONS.has(sectionValue as MonitorWorkspaceSection)
    ? (sectionValue as MonitorWorkspaceSection)
    : "latest";
  const jobId = params.get("job");
  if (surface === "network") return networkLocation(params.get("request") === "1");
  if (surface === "create") {
    return createLocation(params.get("edit"), {
      origin: params.get("from") === "network" ? "network" : "overview",
      industryId: params.get("industry"),
      capabilityId: params.get("capability"),
      sourceId: params.get("source"),
    });
  }
  if (surface === "workspace" || monitorId) {
    if (!monitorId) return overviewLocation();
    return workspaceLocation(monitorId, section, jobId);
  }
  return overviewLocation();
}

export function serializeMonitorLocation(location: MonitorLocation): string {
  const params = new URLSearchParams();
  if (location.surface === "network") {
    params.set("surface", "network");
    if (location.request) params.set("request", "1");
  } else if (location.surface === "create") {
    params.set("surface", "create");
    if (location.editId) params.set("edit", location.editId);
    if (location.origin === "network") params.set("from", "network");
    if (location.industryId) params.set("industry", location.industryId);
    if (location.capabilityId) params.set("capability", location.capabilityId);
    if (location.sourceId) params.set("source", location.sourceId);
  } else if (location.surface === "workspace") {
    params.set("surface", "workspace");
    params.set("monitor", location.monitorId);
    if (location.section !== "latest") params.set("section", location.section);
    if (location.jobId) params.set("job", location.jobId);
  }
  const value = params.toString();
  return value ? `?${value}` : "";
}

export function workspaceMonitorId(location: MonitorLocation): string | null {
  return location.surface === "workspace" ? location.monitorId : null;
}

/**
 * Development visual QA only.
 * Workspace tab changes rebuild the query string, so the local fixture flag is copied forward.
 * Production navigation leaves the flag out.
 */
export function preserveWorkspaceCommercialQa(
  currentSearch: string,
  next: MonitorLocation,
  enabled: boolean,
): string {
  const serialized = serializeMonitorLocation(next);
  if (!enabled || next.surface !== "workspace") return serialized;
  const current = new URLSearchParams(currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch);
  const inWorkspace = current.get("surface") === "workspace" || current.has("monitor");
  if (!inWorkspace) return serialized;
  const params = new URLSearchParams(serialized.startsWith("?") ? serialized.slice(1) : serialized);
  params.set("commercialQa", "1");
  return `?${params.toString()}`;
}

/**
 * Comparison and result filters belong to one Monitor.
 * Opening another Monitor drops them. Leaving and returning through history does not.
 */
export function monitorSwitchClearsScopedState(fromMonitorId: string | null, toMonitorId: string | null): boolean {
  return fromMonitorId != null && toMonitorId != null && fromMonitorId !== toMonitorId;
}

export type EvolutionJob = {
  id: string;
  monitorId: string;
  status: string;
  catalogComplete: boolean;
  createdAt: string;
  coverageClass: "partial_sample" | "interrupted" | "completed_category" | null;
};

/** Two most recent completed, fully covered executions. Partial coverage is never the silent default. */
export function defaultEvolutionSelection(jobs: readonly EvolutionJob[], monitorId: string): [string, string] | null {
  const suitable = jobs
    .filter(
      (job) =>
        job.monitorId === monitorId &&
        job.status === "completed" &&
        job.catalogComplete &&
        job.coverageClass !== "partial_sample" &&
        job.coverageClass !== "interrupted",
    )
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.id.localeCompare(left.id));
  const later = suitable[0];
  const earlier = suitable[1];
  if (!later || !earlier) return null;
  return [earlier.id, later.id];
}

export function jobsForMonitor<T extends { monitorId: string }>(jobs: readonly T[], monitorId: string): T[] {
  return jobs.filter((job) => job.monitorId === monitorId);
}

export type LatestIntelligenceJob = {
  id: string;
  status: string;
  createdAt: string;
  familiesAnalyzed?: number;
};

export type LatestIntelligenceSelection = {
  jobId: string | null;
  authority: "baseline" | "partial" | "none";
  newerPartialJobId: string | null;
};

function eligiblePartial(job: LatestIntelligenceJob): boolean {
  return job.status === "partial" && (job.familiesAnalyzed ?? 0) > 0;
}

function newestIntelligenceJob<T extends { id: string; createdAt: string }>(jobs: readonly T[]): T | null {
  return [...jobs].sort(
    (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.id.localeCompare(left.id),
  )[0] ?? null;
}

/**
 * Completed baseline stays authoritative.
 * A newer partial is reported beside it and does not replace it.
 * Without a completed analysis, the latest partial with accepted products is the snapshot.
 * Running, failed, and cancelled executions are never the intelligence snapshot.
 */
export function selectLatestIntelligence(input: {
  lastSuccessfulJobId: string | null;
  jobs: readonly LatestIntelligenceJob[];
}): LatestIntelligenceSelection {
  const recorded = input.lastSuccessfulJobId
    ? input.jobs.find((job) => job.id === input.lastSuccessfulJobId)
    : undefined;
  const completed = newestIntelligenceJob(input.jobs.filter((job) => job.status === "completed"));
  const baselineId =
    completed?.id ??
    (input.lastSuccessfulJobId && (!recorded || recorded.status === "completed") ? input.lastSuccessfulJobId : null);
  const partials = input.jobs
    .filter(eligiblePartial)
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.id.localeCompare(left.id));
  const newestPartial = partials[0] ?? null;
  const baselineRecord = completed ?? recorded;
  if (baselineId) {
    const baselineAt =
      baselineRecord && baselineRecord.id === baselineId ? Date.parse(baselineRecord.createdAt) : Number.POSITIVE_INFINITY;
    const newer =
      baselineRecord && newestPartial && Date.parse(newestPartial.createdAt) > baselineAt ? newestPartial.id : null;
    return { jobId: baselineId, authority: "baseline", newerPartialJobId: newer };
  }
  if (newestPartial) return { jobId: newestPartial.id, authority: "partial", newerPartialJobId: null };
  return { jobId: null, authority: "none", newerPartialJobId: null };
}

/**
 * Latest Intelligence shows one execution.
 * With no explicit job, that is the completed-analysis fallback.
 * An explicit job is that job alone. Its commercial evidence must not come from another execution.
 */
export function monitorIntelligenceSelection(input: {
  explicitJobId: string | null;
  lastSuccessfulJobId: string | null;
  jobs: readonly LatestIntelligenceJob[];
}): LatestIntelligenceSelection & { displayedJobId: string | null; fallbackJobId: string | null } {
  const selection = selectLatestIntelligence({
    lastSuccessfulJobId: input.lastSuccessfulJobId,
    jobs: input.jobs,
  });
  if (input.explicitJobId) {
    return {
      jobId: input.explicitJobId,
      displayedJobId: input.explicitJobId,
      fallbackJobId: selection.jobId,
      authority: "none",
      newerPartialJobId: null,
    };
  }
  return {
    ...selection,
    displayedJobId: selection.jobId,
    fallbackJobId: selection.jobId,
  };
}

/**
 * Completed and partial analyses stay comparable.
 * Overlap limits stay inside the comparison itself.
 * Running, failed, blocked, and cancelled executions are not comparison choices.
 */
export function executionEligibleForComparison(job: { status: string; familiesAnalyzed?: number }): boolean {
  return job.status === "completed" || job.status === "partial";
}

export type HistoricalResultsJob = {
  id: string;
  monitorId: string;
  createdAt: string;
  status: string;
  familiesAnalyzed?: number;
};

/**
 * One eligible analysis opens that execution.
 * Two eligible analyses on the same Monitor open the later execution, keeping the earlier one as the comparison baseline.
 * Missing, ineligible, mixed-monitor, and oversized selections do not open.
 */
export function historicalResultsTarget(
  jobs: readonly HistoricalResultsJob[],
  selection: readonly string[],
): string | null {
  if (selection.length < 1 || selection.length > 2) return null;
  const selected = selection.map((id) => jobs.find((job) => job.id === id) ?? null);
  if (selected.some((job) => job == null)) return null;
  const eligible = selected.filter(
    (job): job is HistoricalResultsJob =>
      job != null && executionEligibleForComparison({ status: job.status, familiesAnalyzed: job.familiesAnalyzed }),
  );
  if (eligible.length !== selection.length) return null;
  if (new Set(eligible.map((job) => job.monitorId)).size !== 1) return null;
  const ordered = [...eligible].sort(
    (left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id),
  );
  return ordered[ordered.length - 1]?.id ?? null;
}

/**
 * View intelligence dismisses only that terminal task, and only after navigation starts.
 * A different execution is left untouched.
 */
export function terminalTaskDismissal(input: {
  phase: FloatingTaskPhase;
  taskId: string;
  navigationStarted: boolean;
}): string | null {
  if (!input.navigationStarted) return null;
  if (
    input.phase === "completed" ||
    input.phase === "partial" ||
    input.phase === "failed" ||
    input.phase === "cancelled"
  ) {
    return input.taskId;
  }
  return null;
}

export function latestIntelligencePresentation(input: {
  selectedJob: { status: string; terminal: boolean; catalogComplete: boolean } | null;
  activeExecution: boolean;
  resultCount: number | null;
  loading?: boolean;
}): LatestIntelligencePresentation {
  if (!input.selectedJob) {
    if (input.activeExecution) return "in_progress";
    if (input.loading) return "results";
    return "not_analyzed";
  }
  if (!input.selectedJob.terminal && (input.selectedJob.status === "queued" || input.selectedJob.status === "processing")) {
    return "in_progress";
  }
  if (
    input.selectedJob.status === "partial" ||
    !input.selectedJob.catalogComplete ||
    input.selectedJob.status === "failed" ||
    input.selectedJob.status === "blocked" ||
    input.selectedJob.status === "cancelled"
  ) {
    return "partial";
  }
  if (input.resultCount == null) return input.selectedJob.terminal ? "results" : "in_progress";
  if (input.resultCount === 0) return "empty";
  return "results";
}

export type FloatingTaskInput = {
  status: string;
  terminal: boolean;
  catalogComplete: boolean;
  acquisitionMode: "SERVER" | "BROWSER_COMPANION";
  companionPhase: "awaiting" | "collecting" | null;
  phase: "discover" | "extract" | null;
  coverageClass: "partial_sample" | "interrupted" | "completed_category" | null;
  cancellationRequested: boolean;
  familiesDiscovered: number;
  familiesAnalyzed: number;
};

export function classifyFloatingTask(input: FloatingTaskInput): FloatingTaskPhase {
  const running = input.status === "queued" || input.status === "processing";
  if (input.cancellationRequested && running) return "cancellation_requested";
  if (input.status === "queued") return "queued";
  if (input.status === "processing") {
    if (input.acquisitionMode === "BROWSER_COMPANION" && input.companionPhase === "collecting") return "browser_collecting";
    if (input.acquisitionMode === "BROWSER_COMPANION" && input.companionPhase !== "collecting") {
      return input.companionPhase == null && input.familiesAnalyzed > 0 ? "finalizing" : "companion_required";
    }
    if (
      input.phase === "extract" &&
      input.familiesDiscovered > 0 &&
      input.familiesAnalyzed >= input.familiesDiscovered
    ) {
      return "finalizing";
    }
    return "automatic";
  }
  if (
    input.status === "completed" &&
    input.catalogComplete &&
    input.coverageClass !== "partial_sample" &&
    input.coverageClass !== "interrupted"
  ) {
    return "completed";
  }
  if (input.status === "cancelled") return "cancelled";
  if (input.status === "failed" || input.status === "blocked" || input.coverageClass === "interrupted") {
    return "failed";
  }
  return "partial";
}

/**
 * Companion collection may show how many products the server has accepted.
 * It must not become a percentage: accepted products are not a known total.
 */
export function collectedProductCount(input: FloatingTaskInput): number | null {
  if (input.terminal || input.status !== "processing") return null;
  if (input.acquisitionMode !== "BROWSER_COMPANION" || input.companionPhase !== "collecting") return null;
  if (!Number.isInteger(input.familiesAnalyzed) || input.familiesAnalyzed < 0) return null;
  return input.familiesAnalyzed;
}

/** Completed and partial results open that execution. A failed or cancelled run keeps the eligible intelligence snapshot. */
export function floatingTaskResultJobId(input: { phase: FloatingTaskPhase; jobId: string }): string | null {
  if (input.phase === "completed" || input.phase === "partial") return input.jobId;
  return null;
}

export function monitorHasActiveExecution(
  jobs: readonly { monitorId: string; status: string }[],
  monitorId: string,
): boolean {
  return jobs.some(
    (job) => job.monitorId === monitorId && (job.status === "queued" || job.status === "processing"),
  );
}

function analyzedFamilies(job: {
  familiesAnalyzed?: number;
  progress?: { familiesAnalyzed?: number };
}): number {
  const value = job.familiesAnalyzed ?? job.progress?.familiesAnalyzed ?? 0;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Intelligence figures follow the latest eligible snapshot.
 * That is the latest completed analysis, or the latest partial analysis with accepted products.
 * Running, failed, and cancelled executions do not replace it.
 */
export function opportunityBaselineJob<
  T extends {
    id: string;
    monitorId: string;
    status: string;
    createdAt: string;
    familiesAnalyzed?: number;
    progress?: { familiesAnalyzed?: number };
  },
>(
  jobs: readonly T[],
  monitor: { id: string; lastSuccessfulJobId: string | null },
): T | null {
  const owned = jobs.filter((job) => job.monitorId === monitor.id);
  const selection = selectLatestIntelligence({
    lastSuccessfulJobId: monitor.lastSuccessfulJobId,
    jobs: owned.map((job) => ({
      id: job.id,
      status: job.status,
      createdAt: job.createdAt,
      familiesAnalyzed: analyzedFamilies(job),
    })),
  });
  if (!selection.jobId) return null;
  return owned.find((job) => job.id === selection.jobId) ?? null;
}

/** A ratio is shown only when discovered families are a real denominator for analyzed families. */
export function determinateFamilyProgress(input: FloatingTaskInput): { analyzed: number; discovered: number } | null {
  if (input.terminal || input.status !== "processing") return null;
  if (input.phase !== "extract") return null;
  if (input.companionPhase === "awaiting" || input.companionPhase === "collecting") return null;
  if (!Number.isInteger(input.familiesDiscovered) || input.familiesDiscovered <= 0) return null;
  if (!Number.isInteger(input.familiesAnalyzed) || input.familiesAnalyzed < 0) return null;
  if (input.familiesAnalyzed > input.familiesDiscovered) return null;
  return { analyzed: input.familiesAnalyzed, discovered: input.familiesDiscovered };
}

export function floatingTaskVisible(input: {
  active: boolean;
  observedWhileActive: boolean;
  dismissed: boolean;
}): boolean {
  if (input.dismissed) return false;
  return input.active || input.observedWhileActive;
}

export function preferredExpandedTaskId(
  tasks: readonly { id: string; phase: FloatingTaskPhase }[],
): string | null {
  return tasks.find((task) => task.phase === "companion_required")?.id ?? (tasks.length === 1 ? tasks[0]!.id : null);
}

export type RetailerChecklistState =
  | "awaiting"
  | "interaction_required"
  | "collecting"
  | "completed"
  | "limited"
  | "interrupted"
  | "cancelled"
  | "failed"
  | "access_unavailable"
  | "not_reached"
  | "unknown";

export type RetailerEvidence = {
  sourceId: string;
  retailer: string;
  status: string;
  familiesAnalyzed?: number;
  familiesDiscovered?: number;
  familiesExtracted?: number;
  errorCode?: string | null;
  discoveredAt?: string | null;
};

export type RetailerChecklistItem = {
  sourceId: string;
  retailer: string;
  state: RetailerChecklistState;
  current: boolean;
  familiesAnalyzed: number;
};

function retailerFamilies(source: RetailerEvidence): number {
  return [source.familiesAnalyzed, source.familiesDiscovered, source.familiesExtracted].reduce<number>(
    (total, value) => total + (typeof value === "number" && value > 0 ? value : 0),
    0,
  );
}

/** A finish path or any saved product shows the retailer was attempted. Recovery of an unopened retailer does not. */
export function retailerWasAttempted(source: RetailerEvidence): boolean {
  if (retailerFamilies(source) > 0) return true;
  if (source.discoveredAt) return true;
  if (source.status === "completed" || source.status === "failed" || source.status === "blocked" || source.status === "cancelled") {
    return true;
  }
  if (source.status === "extracting" || source.status === "discovering") return true;
  if (source.errorCode && source.errorCode !== "COLLECTION_INTERRUPTED") return true;
  return false;
}

function lastAttemptedIndex(sources: readonly RetailerEvidence[]): number {
  let index = -1;
  sources.forEach((source, position) => {
    if (retailerWasAttempted(source)) index = position;
  });
  return index;
}

export function classifyTerminalRetailer(input: {
  source: RetailerEvidence;
  index: number;
  sources: readonly RetailerEvidence[];
  currentSourceId: string | null;
  executionStatus?: string;
}): RetailerChecklistState {
  const source = input.source;
  if (source.status === "completed") return "completed";
  if (source.status === "blocked" || source.errorCode === "ACCESS_DENIED") return "access_unavailable";
  if (source.status === "failed") return "failed";
  if (source.status === "cancelled") {
    const firstCancelled = input.sources.findIndex((item) => item.status === "cancelled");
    if (retailerFamilies(source) > 0 || input.index === firstCancelled) return "cancelled";
    return "not_reached";
  }
  if (!retailerWasAttempted(source)) {
    const currentIndex = input.currentSourceId
      ? input.sources.findIndex((item) => item.sourceId === input.currentSourceId)
      : -1;
    const boundary = currentIndex >= 0 ? currentIndex : lastAttemptedIndex(input.sources);
    if (boundary < 0) return input.executionStatus === "cancelled" ? "not_reached" : "unknown";
    if (input.index > boundary) return "not_reached";
    if (
      input.index === boundary &&
      !source.discoveredAt &&
      source.errorCode === "COLLECTION_INTERRUPTED" &&
      retailerFamilies(source) === 0
    ) {
      return "not_reached";
    }
    if (input.index < boundary) return "unknown";
    return "unknown";
  }
  if (source.status === "partial" && source.errorCode === "COLLECTION_INTERRUPTED") return "interrupted";
  if (source.status === "partial") return "limited";
  if (source.status === "pending" || source.status === "discovering" || source.status === "extracting") return "unknown";
  return "unknown";
}

/** Retailer coverage, not a percentage of products. A terminal job has no current retailer. */
export function retailerChecklist(input: {
  status: string;
  acquisitionMode: "SERVER" | "BROWSER_COMPANION";
  companionPhase: "awaiting" | "collecting" | null;
  currentSourceId: string | null;
  terminal?: boolean;
  sources: readonly RetailerEvidence[];
}): RetailerChecklistItem[] {
  if (input.acquisitionMode !== "BROWSER_COMPANION" || input.sources.length === 0) return [];
  const running = input.status === "queued" || input.status === "processing";
  const terminal = input.terminal ?? !running;
  const matched = !terminal && input.sources.some((source) => source.sourceId === input.currentSourceId);
  return input.sources.map((source, index) => {
    const familiesAnalyzed = source.familiesAnalyzed ?? 0;
    const current = matched ? source.sourceId === input.currentSourceId : !terminal && input.sources.length === 1;
    if (terminal) {
      return {
        sourceId: source.sourceId,
        retailer: source.retailer,
        state: classifyTerminalRetailer({
          source,
          index,
          sources: input.sources,
          currentSourceId: input.currentSourceId,
          executionStatus: input.status,
        }),
        current: false,
        familiesAnalyzed,
      };
    }
    let state: RetailerChecklistState = "awaiting";
    if (source.status === "completed") state = "completed";
    else if (source.status === "blocked" || source.errorCode === "ACCESS_DENIED") state = "access_unavailable";
    else if (source.status === "partial" && source.errorCode === "COLLECTION_INTERRUPTED") state = "interrupted";
    else if (source.status === "partial") state = "limited";
    else if (source.status === "cancelled") state = "cancelled";
    else if (source.status === "failed") state = "failed";
    else if (current && input.companionPhase === "collecting") state = "collecting";
    else if (current && running) state = "interaction_required";
    return { sourceId: source.sourceId, retailer: source.retailer, state, current, familiesAnalyzed };
  });
}

export function retailerCoverageCount(items: readonly { state: RetailerChecklistState }[]): {
  completed: number;
  required: number;
} {
  return {
    completed: items.filter((item) => item.state === "completed").length,
    required: items.length,
  };
}

/** A processed retailer has a persisted outcome. Complete coverage is only one of those outcomes. */
export function retailerProgressSummary(items: readonly { state: RetailerChecklistState }[]): {
  processed: number;
  completed: number;
  limited: number;
  interrupted: number;
  cancelled: number;
  failed: number;
  accessUnavailable: number;
  notReached: number;
  unknown: number;
  required: number;
} {
  let completed = 0;
  let limited = 0;
  let interrupted = 0;
  let cancelled = 0;
  let failed = 0;
  let accessUnavailable = 0;
  let notReached = 0;
  let unknown = 0;
  for (const item of items) {
    if (item.state === "completed") completed += 1;
    else if (item.state === "limited") limited += 1;
    else if (item.state === "interrupted") interrupted += 1;
    else if (item.state === "cancelled") cancelled += 1;
    else if (item.state === "failed") failed += 1;
    else if (item.state === "access_unavailable") accessUnavailable += 1;
    else if (item.state === "not_reached") notReached += 1;
    else if (item.state === "unknown") unknown += 1;
  }
  return {
    processed: completed + limited + interrupted + cancelled + failed + accessUnavailable,
    completed,
    limited,
    interrupted,
    cancelled,
    failed,
    accessUnavailable,
    notReached,
    unknown,
    required: items.length,
  };
}

export function categoryLabelFromUrl(url: string): string {
  try {
    const leaf = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? url;
    const cleaned = leaf.replace(/\.html?$/i, "").replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "").replace(/[_-]+/g, " ").trim();
    return cleaned || url;
  } catch {
    return url;
  }
}

export function previousRetailerOutcome(
  items: readonly RetailerChecklistItem[],
): { retailer: string; state: "completed" | "limited" | "failed" } | null {
  const currentIndex = items.findIndex((item) => item.current);
  const earlier = currentIndex > 0 ? items.slice(0, currentIndex) : items.filter((item) => !item.current);
  for (let index = earlier.length - 1; index >= 0; index -= 1) {
    const item = earlier[index];
    if (!item) continue;
    if (item.state === "completed" || item.state === "limited" || item.state === "interrupted" || item.state === "failed") {
      return { retailer: item.retailer, state: item.state === "interrupted" ? "limited" : item.state };
    }
  }
  return null;
}

export function companionGuidanceLinks(
  sources: readonly {
    sourceId?: string;
    websiteUrl: string;
    selection: { mode: string; categoryUrls?: readonly string[] };
  }[],
  currentSourceId?: string | null,
): Array<{ href: string; kind: "category" | "retailer" }> {
  const assigned =
    currentSourceId && sources.some((source) => source.sourceId === currentSourceId)
      ? sources.filter((source) => source.sourceId === currentSourceId)
      : sources.length > 1
        ? sources.slice(0, 1)
        : sources;
  const links: Array<{ href: string; kind: "category" | "retailer" }> = [];
  for (const source of assigned) {
    if (source.selection.mode === "categories") {
      for (const href of source.selection.categoryUrls ?? []) {
        if (href) links.push({ href, kind: "category" });
      }
      continue;
    }
    if (source.websiteUrl) links.push({ href: source.websiteUrl, kind: "retailer" });
  }
  return links;
}

/** The current retailer's first category is the only primary action. Further categories keep their own names. */
export function companionRetailerActions(
  sources: readonly {
    sourceId?: string;
    websiteUrl: string;
    selection: { mode: string; categoryUrls?: readonly string[] };
  }[],
  currentSourceId?: string | null,
): {
  primary: { href: string; kind: "category" | "retailer" } | null;
  secondary: Array<{ href: string; kind: "category"; label: string }>;
} {
  const links = companionGuidanceLinks(sources, currentSourceId);
  const [primary, ...rest] = links;
  return {
    primary: primary ?? null,
    secondary: rest
      .filter((link) => link.kind === "category")
      .map((link) => ({ href: link.href, kind: "category" as const, label: categoryLabelFromUrl(link.href) })),
  };
}
