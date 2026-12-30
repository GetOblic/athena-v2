"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { BrowserAssistant } from "@/components/monitor/BrowserAssistant";
import { FloatingIntelligenceTasks, type FloatingIntelligenceTask } from "@/components/monitor/FloatingIntelligenceTasks";
import { HistoryAnalysisCard } from "@/components/monitor/HistoryAnalysisCard";
import { historyActionBarVisible, HistorySelectionBar } from "@/components/monitor/HistorySelectionBar";
import { IntelligenceNetworkPanel } from "@/components/monitor/IntelligenceNetworkPanel";
import { IntelligenceResults } from "@/components/monitor/IntelligenceResults";
import { MonitorAnalysisFeedback } from "@/components/monitor/MonitorAnalysisFeedback";
import { IntelligenceLoadingPanel } from "@/components/monitor/MonitorPendingNotice";
import { MarketEvolution, type CustomerMarketEvolution } from "@/components/monitor/MarketEvolution";
import { MonitorContextHeader } from "@/components/monitor/MonitorContextHeader";
import { MonitorCreation, type CreationDraft, type CreationScope } from "@/components/monitor/MonitorCreation";
import { MonitorDashboard } from "@/components/monitor/MonitorDashboard";
import {
  monitorNavActiveClass,
  monitorNavIdleClass,
  monitorPrimaryClass as primaryClass,
  monitorSecondaryClass as secondaryClass,
} from "@/components/monitor/monitorInteraction";
import { useBrowserAssistant } from "@/components/monitor/useBrowserAssistant";
import { monitorRequiresBrowserAssistant } from "@/lib/monitor/browserAssistantRelevance";
import { commercialModelsAnalyzed } from "@/lib/monitor/familyCounts";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { applyCategoryDiscoveryResult } from "@/lib/monitor/categoryDiscoveryUx";
import {
  mergeCreatedMonitor,
  reconcileMonitorInventory,
  terminalWorkspaceRefresh,
  workspaceMonitorResolution,
} from "@/lib/monitor/monitorInventory";
import {
  assistedAnalysisState,
  assistantCollectionMode,
  browserJobStartPlan,
  collectionCommandFailure,
  companionCollectionReadiness,
  type CollectionReadinessReason,
} from "@/lib/monitor/companionCollection";
import { assessMonitorName } from "@/lib/monitor/monitorNameGuidance";
import type { PickEntry } from "@/lib/monitor/athenaPicks";
import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { CustomerEvolutionSummary } from "@/lib/monitor/historicalIntelligence";
import {
  EMPTY_SCORE_DISTRIBUTION,
  type ConsolidatedIntelligenceOverview,
  type CustomerIntelligenceResult,
  type ExactScoreTier,
  type IntelligenceLevel,
  type IntelligenceResultCategory,
  type IntelligenceResultSort,
  type IntelligenceResultSource,
  type IntelligenceScoreDistribution,
} from "@/lib/monitor/intelligenceResult";
import {
  analysisMethodForInteraction,
  applyGuidedChoice,
  capabilityPresentation,
  creationStepState,
  describeResultsScope,
  existingMonitorCreationSelection,
  explicitScopeReady,
  humanCategoryLabel,
  mergeDiscoveredCategories,
  latestMonitorJob,
  monitorCardFigures,
  monitorScopeLabels,
  monitorScopeText,
  previousCreationStep,
  resolveContextualCreation,
  scopeTextsDiffer,
  selectionMixesAcquisition,
  summarizeMarketIntelligence,
  type AnalysisMethodId,
  type CreationStep,
  type CustomerIntelligenceCatalog,
  type GuidedCreationSelection,
} from "@/lib/monitor/monitorDashboard";
import { selectableCategoryName } from "@/lib/monitor/categoryLabel";
import {
  createLocation,
  creationReturnLocation,
  defaultEvolutionSelection,
  executionEligibleForComparison,
  historicalResultsTarget,
  jobsForMonitor,
  latestIntelligencePresentation,
  monitorIntelligenceSelection,
  monitorHasActiveExecution,
  monitorSwitchClearsScopedState,
  networkLocation,
  overviewLocation,
  parseMonitorLocation,
  preserveWorkspaceCommercialQa,
  serializeMonitorLocation,
  workspaceLocation,
  workspaceMonitorId,
  type MonitorLocation,
  type MonitorWorkspaceSection,
} from "@/lib/monitor/monitorNavigation";
import { DEFAULT_MONITOR_COLLECTION } from "@/lib/monitor/monitorCollection";
import {
  analysisStartingVisible,
  claimExclusiveAction,
  intelligenceFrame,
  releaseExclusiveAction,
} from "@/lib/monitor/monitorPendingUx";
import {
  clearedResultsFilters,
  monitorAcquisitionKind,
  monitorResultsSearchParams,
  resultsFiltersForLoad,
  retailerName,
} from "@/lib/monitor/monitorWorkspaceModel";
import type { MonitorCustomerCategory, MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import type { MonitorConfiguration, MonitorJobStatus } from "@/services/monitor/monitorTypes";

type CustomerMonitorConfiguration = Omit<MonitorConfiguration, "criterion">;

type MonitorSummary = {
  id: string;
  name: string;
  configuration: CustomerMonitorConfiguration;
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  lastSuccessfulJobId: string | null;
  lastSuccessfulAt?: string | null;
  createdAt?: string;
  updatedAt: string;
  detectedOpportunities?: number | null;
  scoreDistribution?: IntelligenceScoreDistribution | null;
};

type JobSummary = {
  id: string;
  monitorId: string;
  status: MonitorJobStatus;
  configurationSnapshot: CustomerMonitorConfiguration;
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  progress: MonitorProgressView;
  cancellationRequestedAt?: string | null;
  createdAt: string;
  completedAt: string | null;
  detectedOpportunities?: number | null;
};

function emptyScope(mode: CreationScope["mode"] = "categories"): CreationScope {
  return { mode, categories: [], selectedKeys: [], status: "idle", catalogLoad: "pending" };
}

function presentSelectableCategories(categories: readonly MonitorCustomerCategory[]): MonitorCustomerCategory[] {
  return categories.flatMap((category) => {
    const displayName = selectableCategoryName(category.displayName, category.canonicalUrl);
    if (!displayName) return [];
    return [{ ...category, displayName }];
  });
}

function emptyDraft(): CreationDraft {
  return {
    id: null,
    name: "",
    industryId: "",
    capabilityId: "",
    classified: true,
    analysisMethod: "",
    sourceIds: [],
    scopes: {},
  };
}

function withGuidedSelection(current: CreationDraft, next: GuidedCreationSelection): CreationDraft {
  const scopes = { ...current.scopes };
  for (const sourceId of next.removedSourceIds) delete scopes[sourceId];
  for (const sourceId of next.sourceIds) scopes[sourceId] ??= emptyScope("categories");
  return {
    ...current,
    industryId: next.industryId,
    capabilityId: next.capabilityId,
    classified: current.id ? current.classified : next.capabilityId !== "",
    analysisMethod: next.analysisMethod,
    sourceIds: next.sourceIds,
    scopes,
  };
}

function developmentCommercialQa(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("commercialQa") === "1") {
      sessionStorage.setItem("athena-monitor-commercial-qa", "1");
      return true;
    }
    return sessionStorage.getItem("athena-monitor-commercial-qa") === "1";
  } catch {
    return false;
  }
}

function creationContextKey(location: MonitorLocation): string | null {
  if (location.surface !== "create" || location.editId) return null;
  return `${location.origin}|${location.industryId ?? ""}|${location.capabilityId ?? ""}|${location.sourceId ?? ""}`;
}

function draftFromCreation(
  catalog: CustomerIntelligenceCatalog,
  location: Extract<MonitorLocation, { surface: "create" }>,
): { draft: CreationDraft; step: CreationStep } {
  const resolved = resolveContextualCreation(catalog, location);
  return {
    step: resolved.step,
    draft: {
      ...emptyDraft(),
      industryId: resolved.industryId,
      capabilityId: resolved.capabilityId,
      classified: resolved.capabilityId !== "",
      analysisMethod: resolved.analysisMethod,
      sourceIds: resolved.sourceIds,
      scopes: Object.fromEntries(resolved.sourceIds.map((sourceId) => [sourceId, emptyScope("categories")])),
    },
  };
}

function industryLabels(
  sources: readonly { sourceId: string }[],
  catalog: CustomerIntelligenceCatalog | null,
  industries: Readonly<Record<string, string>>,
): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const listed = catalog?.sources.find((item) => item.id === source.sourceId);
    const label = (listed?.industryId ? industries[listed.industryId] : "") || listed?.industryName || "";
    const trimmed = label.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    labels.push(trimmed);
  }
  return labels;
}

function statusLabel(copy: TenantMessages["monitor"], status: string): string {
  return copy.jobStatus[status as keyof typeof copy.jobStatus] ?? status;
}

function errorLabel(copy: TenantMessages["monitor"], code: string): string {
  if (code === "ENTITLEMENT_REQUIRED") return copy.errors.entitlement;
  if (code === "ACTIVE_JOB_EXISTS") return copy.errors.activeJob;
  if (code === "UNSUPPORTED_SOURCE") return copy.intelligence.errors.unsupportedSource;
  if (code === "UNAVAILABLE_CAPABILITY") return copy.intelligence.errors.unavailableCapability;
  if (code === "MIXED_ACQUISITION") return copy.intelligence.errors.mixed;
  if (code === "BROWSER_SCOPE_REQUIRED") return copy.intelligence.errors.browserCategories;
  if (code === "NOT_FOUND") return copy.errors.notFound;
  if (code === "INVALID_CONFIGURATION") return copy.errors.emptyCategories;
  return copy.errors.generic;
}

async function readPayload(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

function readOverview(value: unknown): ConsolidatedIntelligenceOverview | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const overlap = Number(record.overlappingFamilies);
  const count = record.detectedOpportunities;
  return {
    complete: record.complete === true,
    detectedOpportunities: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
    distribution: record.distribution == null ? null : readDistribution(record.distribution),
    overlappingFamilies: Number.isInteger(overlap) && overlap >= 0 ? overlap : 0,
  };
}

function readDistribution(value: unknown): IntelligenceScoreDistribution {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const count = (key: string) => {
    const parsed = Number(record[key]);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
  };
  return { exceptional: count("exceptional"), strong: count("strong"), emerging: count("emerging") };
}

function readFacets(value: unknown): { sources: IntelligenceResultSource[]; categories: IntelligenceResultCategory[] } {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const sources = Array.isArray(record.sources)
    ? record.sources.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        if (typeof row.id !== "string" || typeof row.name !== "string") return [];
        return [{ id: row.id, name: row.name, analyzed: row.analyzed !== false }];
      })
    : [];
  const categories = Array.isArray(record.categories)
    ? record.categories.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        if (typeof row.sourceId !== "string" || typeof row.value !== "string") return [];
        return [{ sourceId: row.sourceId, value: row.value }];
      })
    : [];
  return { sources, categories };
}

function categoriesFromSelection(source: MonitorConfiguration["sources"][number]): MonitorCustomerCategory[] {
  const selection = source.selection;
  if (selection.mode !== "categories") return [];
  const categoryIds = selection.categoryIds ?? [];
  return selection.categoryUrls.map((url, index) => ({
    categoryKey: categoryIds[index] ?? url,
    displayName: humanCategoryLabel(url),
    canonicalUrl: url,
    parentCategoryKey: null,
    productFamilyCount: null,
  }));
}

export function MonitorWorkspace({
  messages,
  locale,
  initialLocation = overviewLocation(),
}: {
  messages: TenantMessages;
  locale: string;
  initialLocation?: MonitorLocation;
}) {
  const copy = messages.monitor;
  const [location, setLocation] = useState<MonitorLocation>(initialLocation);
  const [collection, setCollection] = useState(DEFAULT_MONITOR_COLLECTION);
  const [step, setStep] = useState<CreationStep>("industry");
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [inventoryFailed, setInventoryFailed] = useState(false);
  const inventoryReadyRef = useRef(false);
  const accountRef = useRef<string | null>(null);
  const [jobsLoaded, setJobsLoaded] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [catalog, setCatalog] = useState<CustomerIntelligenceCatalog | null>(null);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [draft, setDraft] = useState<CreationDraft>(emptyDraft);
  const [appliedCreationKey, setAppliedCreationKey] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [comparisonSelection, setComparisonSelection] = useState<string[]>([]);
  const [results, setResults] = useState<CustomerIntelligenceResult[]>([]);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [boundResultsJobId, setBoundResultsJobId] = useState<string | null>(null);
  const [resultsFailureKey, setResultsFailureKey] = useState<string | null>(null);
  const [evolutionSummary, setEvolutionSummary] = useState<CustomerEvolutionSummary | null>(null);
  const [marketEvolution, setMarketEvolution] = useState<CustomerMarketEvolution | null>(null);
  const [commercialReadings, setCommercialReadings] = useState<CommercialReading[]>([]);
  const [analysisPicks, setAnalysisPicks] = useState<PickEntry[]>([]);
  const [analysisWatching, setAnalysisWatching] = useState<CommercialReading[]>([]);
  const [executionPopularityStates, setExecutionPopularityStates] = useState<string[]>([]);
  const [evolutionEvent, setEvolutionEvent] = useState("");
  const [evolutionScore, setEvolutionScore] = useState("");
  const [evolutionPage, setEvolutionPage] = useState(1);
  const [evolutionPageCount, setEvolutionPageCount] = useState(1);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [sort, setSort] = useState<IntelligenceResultSort>("score");
  const [level, setLevel] = useState<IntelligenceLevel>("all");
  const [websiteFilter, setWebsiteFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [resultTotal, setResultTotal] = useState(0);
  const [maxPrice, setMaxPrice] = useState("");
  const [changeFilter, setChangeFilter] = useState("");
  const [exactScore, setExactScore] = useState<ExactScoreTier | null>(null);
  const [distribution, setDistribution] = useState<IntelligenceScoreDistribution>(EMPTY_SCORE_DISTRIBUTION);
  const [overview, setOverview] = useState<ConsolidatedIntelligenceOverview | null>(null);
  const [filterSources, setFilterSources] = useState<IntelligenceResultSource[]>([]);
  const [filterCategories, setFilterCategories] = useState<IntelligenceResultCategory[]>([]);
  const [newerPartialJobId, setNewerPartialJobId] = useState<string | null>(null);
  const [intelligenceAuthority, setIntelligenceAuthority] = useState<"baseline" | "partial" | "none">("none");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [collectionDelivery, setCollectionDelivery] = useState<Record<string, "pending" | "failed" | "started">>({});
  const [attentionJobs, setAttentionJobs] = useState<Record<string, boolean>>({});
  const assistant = useBrowserAssistant(locale);
  const companionConnected = assistant.connected;
  const refreshAssistantRef = useRef(assistant.refresh);
  refreshAssistantRef.current = assistant.refresh;
  const companionLink = assistant.link;
  const [launchingMonitorId, setLaunchingMonitorId] = useState<string | null>(null);
  const [cancellingJobIds, setCancellingJobIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [dismissedTaskIds, setDismissedTaskIds] = useState<string[]>([]);
  const resultsRequest = useRef(0);
  const appliedFilters = useRef(clearedResultsFilters());
  const monitorsRef = useRef(monitors);
  const jobsRef = useRef(jobs);
  const seenActiveTasks = useRef(new Set<string>());
  const retainedTerminalTasks = useRef(new Set<string>());
  const storedCategoryLoads = useRef(new Set<string>());
  const launchInFlight = useRef(new Set<string>());
  const cancelInFlight = useRef(new Set<string>());
  const saveInFlight = useRef(false);
  const previousJobStatus = useRef(new Map<string, string>());
  const locationRef = useRef(location);
  const showLatestRef = useRef<(monitorId: string, jobId: string | null) => Promise<void>>(async () => undefined);
  locationRef.current = location;
  monitorsRef.current = monitors;
  jobsRef.current = jobs;
  const selectedMonitorId = workspaceMonitorId(location);
  const workspaceSection = location.surface === "workspace" ? location.section : null;
  const commercialExecutionId = useMemo(() => {
    if (location.surface !== "workspace" || location.section !== "latest" || !selectedMonitorId) return null;
    const monitor = monitors.find((item) => item.id === selectedMonitorId) ?? null;
    const owned = jobs.filter((job) => job.monitorId === selectedMonitorId);
    return monitorIntelligenceSelection({
      explicitJobId: location.jobId,
      lastSuccessfulJobId: monitor?.lastSuccessfulJobId ?? null,
      jobs: owned.map((job) => ({
        id: job.id,
        status: job.status,
        createdAt: job.createdAt,
        familiesAnalyzed: job.progress.familiesAnalyzed,
      })),
    }).displayedJobId;
  }, [location, selectedMonitorId, monitors, jobs]);

  useEffect(() => {
    if (!selectedMonitorId) {
      setCommercialReadings([]);
      return;
    }
    const latestSection = workspaceSection === "latest";
    if (latestSection && !commercialExecutionId) {
      setCommercialReadings([]);
      return;
    }
    const monitorId = selectedMonitorId;
    const executionJobId = latestSection ? commercialExecutionId : null;
    let cancelled = false;
    setCommercialReadings([]);
    void (async () => {
      try {
        const params = new URLSearchParams();
        if (developmentCommercialQa()) params.set("fixtures", "1");
        if (executionJobId) params.set("execution", executionJobId);
        const query = params.toString();
        const response = await fetch(`/api/monitor/${monitorId}/commercial${query ? `?${query}` : ""}`, { cache: "no-store" });
        const payload = await readPayload(response);
        if (cancelled) return;
        if (!response.ok || payload.ok !== true || payload.networkRequests !== 0 || !Array.isArray(payload.readings)) {
          setCommercialReadings([]);
          return;
        }
        setCommercialReadings(payload.readings as CommercialReading[]);
      } catch {
        if (!cancelled) setCommercialReadings([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedMonitorId, workspaceSection, commercialExecutionId]);

  const activeJobs = useMemo(
    () => jobs.filter((job) => job.status === "queued" || job.status === "processing"),
    [jobs],
  );
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const intelligenceFallbackJobId = useMemo(() => {
    if (!selectedMonitorId) return null;
    const monitor = monitors.find((item) => item.id === selectedMonitorId) ?? null;
    const owned = jobs.filter((job) => job.monitorId === selectedMonitorId);
    return monitorIntelligenceSelection({
      explicitJobId: null,
      lastSuccessfulJobId: monitor?.lastSuccessfulJobId ?? null,
      jobs: owned.map((job) => ({
        id: job.id,
        status: job.status,
        createdAt: job.createdAt,
        familiesAnalyzed: job.progress.familiesAnalyzed,
      })),
    }).fallbackJobId;
  }, [selectedMonitorId, monitors, jobs]);
  const resultsScope = useMemo(
    () =>
      describeResultsScope({
        selectedJob: selectedJob
          ? {
              id: selectedJob.id,
              monitorId: selectedJob.monitorId,
              createdAt: selectedJob.createdAt,
              completedAt: selectedJob.completedAt,
              status: selectedJob.status,
              configurationSnapshot: { name: selectedJob.configurationSnapshot.name },
              progress: {
                wholeCatalog: selectedJob.progress.wholeCatalog,
                categories: selectedJob.progress.categories,
                sources: selectedJob.progress.sources,
              },
            }
          : null,
        jobs,
        fallbackJobId: intelligenceFallbackJobId,
      }),
    [selectedJob, jobs, intelligenceFallbackJobId],
  );
  const selectedCatalogSources = (catalog?.sources ?? []).filter((source) => draft.sourceIds.includes(source.id));
  const mixed = selectionMixesAcquisition(
    selectedCatalogSources.map((source) => ({
      interactionId: source.requiredCustomerAcquisitionInteraction.id,
    })),
  );

  async function loadMonitors() {
    try {
      const response = await fetch("/api/monitor", { cache: "no-store" });
      const payload = await readPayload(response);
      if (!response.ok || payload.ok !== true) {
        const code = String((payload.error as { code?: string } | undefined)?.code ?? "");
        const unauthorized = response.status === 401 || response.status === 403;
        const next = reconcileMonitorInventory<MonitorSummary>({
          previous: monitorsRef.current,
          incoming: [],
          previousAccount: accountRef.current,
          account: null,
          failed: true,
          unauthorized,
        });
        monitorsRef.current = next;
        setMonitors(next);
        if (unauthorized) {
          inventoryReadyRef.current = false;
          accountRef.current = null;
          setLoaded(false);
        }
        setInventoryFailed(!inventoryReadyRef.current);
        setError(errorLabel(copy, code));
        return;
      }
      const account = typeof payload.organizationId === "string" ? payload.organizationId : null;
      const next = reconcileMonitorInventory({
        previous: monitorsRef.current,
        incoming: (payload.monitors as MonitorSummary[]) ?? [],
        previousAccount: accountRef.current,
        account,
        failed: false,
        unauthorized: false,
      });
      accountRef.current = account;
      inventoryReadyRef.current = true;
      monitorsRef.current = next;
      setMonitors(next);
      setOverview(readOverview(payload.overview));
      setInventoryFailed(false);
      setLoaded(true);
      return next;
    } catch {
      if (!inventoryReadyRef.current) setInventoryFailed(true);
      setError(copy.errors.generic);
    }
  }

  async function loadJobs(monitorId: string | null) {
    const path = monitorId ? `/api/monitor/${monitorId}/jobs` : "/api/monitor/jobs";
    const response = await fetch(path, { cache: "no-store" });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true) return jobsRef.current;
    const next = (payload.jobs as JobSummary[]) ?? [];
    jobsRef.current = next;
    setJobs(next);
    setJobsLoaded(true);
    return next;
  }

  async function loadCatalog() {
    try {
      const response = await fetch("/api/monitor/intelligence", { cache: "no-store" });
      const payload = await readPayload(response);
      if (!response.ok || payload.ok !== true) {
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        return;
      }
      setCatalog(payload.catalog as CustomerIntelligenceCatalog);
    } finally {
      setCatalogLoaded(true);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.all([loadMonitors(), loadJobs(null), loadCatalog()]);
      if (!cancelled) setDataReady(true);
    })();
    const onPop = () => setLocation(parseMonitorLocation(window.location.search));
    const initial = parseMonitorLocation(window.location.search);
    if (serializeMonitorLocation(initial)) setLocation(initial);
    window.addEventListener("popstate", onPop);
    return () => {
      cancelled = true;
      window.removeEventListener("popstate", onPop);
    };
    // Initial workspace load. Later actions refresh explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeJobs.length === 0) return;
    let stopped = false;
    const known = previousJobStatus.current;
    for (const job of jobsRef.current) {
      if (!known.has(job.id)) known.set(job.id, job.status);
    }
    const poll = async () => {
      const response = await fetch("/api/monitor/jobs", { cache: "no-store" });
      const payload = await readPayload(response);
      if (stopped || !response.ok || payload.ok !== true) return;
      const next = (payload.jobs as JobSummary[]) ?? [];
      const finished = next.filter((job) => {
        const prior = known.get(job.id);
        const terminal = job.status !== "queued" && job.status !== "processing";
        return (prior === "queued" || prior === "processing") && terminal;
      });
      for (const job of next) known.set(job.id, job.status);
      jobsRef.current = next;
      setJobs(next);
      if (finished.length > 0) {
        await loadMonitors();
        const here = locationRef.current;
        const refreshed = new Set<string>();
        for (const job of finished) {
          if (terminalWorkspaceRefresh({ location: here, job }) !== "refresh-latest" || refreshed.has(job.monitorId)) continue;
          refreshed.add(job.monitorId);
          await showLatestRef.current(job.monitorId, null);
        }
        void refreshAssistantRef.current();
      }
      if (next.every((job) => job.status !== "queued" && job.status !== "processing")) {
        stopped = true;
        if (finished.length === 0) void loadMonitors();
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 5_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [activeJobs.map((job) => job.id).join("|")]);

  useEffect(() => {
    if (!catalog || location.surface !== "create" || location.editId) return;
    const key = creationContextKey(location);
    if (!key || appliedCreationKey === key) return;
    const prepared = draftFromCreation(catalog, location);
    setDraft(prepared.draft);
    setStep(prepared.step);
    setAppliedCreationKey(key);
  }, [catalog, location, appliedCreationKey]);

  useEffect(() => {
    if (!catalog || location.surface !== "create") return;
    for (const sourceId of draft.sourceIds) {
      const scope = draft.scopes[sourceId];
      if (!scope || scope.mode === "whole_catalog" || scope.catalogLoad !== "pending") continue;
      if (storedCategoryLoads.current.has(sourceId)) continue;
      storedCategoryLoads.current.add(sourceId);
      void loadStoredCategories(sourceId);
    }
    // Stored catalogs are read once per retailer selection. Discovery stays explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, location.surface, draft.sourceIds, draft.scopes]);

  appliedFilters.current = {
    sort,
    level,
    website: websiteFilter,
    category: categoryFilter,
    maxPrice,
    change: changeFilter,
    score: exactScore,
  };

  function clearScopedState() {
    appliedFilters.current = clearedResultsFilters();
    setComparisonSelection([]);
    setMarketEvolution(null);
    setEvolutionEvent("");
    setEvolutionScore("");
    setChangeFilter("");
    setLevel("all");
    setSort("score");
    setWebsiteFilter("");
    setCategoryFilter("");
    setMaxPrice("");
    setExactScore(null);
    setResults([]);
    setAnalysisPicks([]);
    setAnalysisWatching([]);
    setExecutionPopularityStates([]);
    setResultTotal(0);
    setBoundResultsJobId(null);
    setResultsFailureKey(null);
    setDistribution(EMPTY_SCORE_DISTRIBUTION);
    setEvolutionSummary(null);
    setSelectedJobId(null);
  }

  function go(next: MonitorLocation, mode: "push" | "replace" | "none" = "push") {
    setLocation(next);
    if (typeof window === "undefined" || mode === "none") return;
    const search = preserveWorkspaceCommercialQa(
      window.location.search,
      next,
      process.env.NODE_ENV !== "production" && developmentCommercialQa(),
    );
    const url = `${window.location.pathname}${search}`;
    if (mode === "replace") window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }

  function updateScope(sourceId: string, patch: Partial<CreationScope>) {
    setDraft((current) => ({
      ...current,
      scopes: {
        ...current.scopes,
        [sourceId]: { ...(current.scopes[sourceId] ?? emptyScope()), ...patch },
      },
    }));
  }

  async function reloadSyncedCategories(sourceId: string) {
    const response = await fetch(`/api/monitor/companion/categories?sourceId=${encodeURIComponent(sourceId)}`, {
      cache: "no-store",
    });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true || !Array.isArray(payload.categories)) return;
    const categories = presentSelectableCategories(payload.categories as MonitorCustomerCategory[]);
    setDraft((current) => {
      const previous = current.scopes[sourceId] ?? emptyScope("categories");
      if (categories.length === 0 && previous.categories.length > 0) return current;
      const merged = mergeDiscoveredCategories(previous.categories, previous.selectedKeys, categories);
      const valid = new Set(merged.categories.map((category) => category.categoryKey));
      const catalogLoad = merged.categories.length > 0 ? "ready" : "empty";
      return {
        ...current,
        scopes: {
          ...current.scopes,
          [sourceId]: {
            ...previous,
            categories: merged.categories,
            selectedKeys: merged.selectedKeys.filter((key) => valid.has(key)),
            status: merged.categories.length > 0 ? "ready" : previous.status,
            catalogLoad,
          },
        },
      };
    });
  }

  async function loadStoredCategories(sourceId: string) {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    if (!source) return;
    updateScope(sourceId, { catalogLoad: "loading" });
    const browser = source.requiredCustomerAcquisitionInteraction.id === "browser_companion";
    try {
      let categories: MonitorCustomerCategory[] | null = null;
      if (browser) {
        const response = await fetch(`/api/monitor/companion/categories?sourceId=${encodeURIComponent(sourceId)}`, {
          cache: "no-store",
        });
        const payload = await readPayload(response);
        if (!response.ok || payload.ok !== true || !Array.isArray(payload.categories)) {
          updateScope(sourceId, { catalogLoad: "failed" });
          return;
        }
        categories = presentSelectableCategories(payload.categories as MonitorCustomerCategory[]);
      } else {
        const response = await fetch("/api/monitor/websites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ websiteUrl: source.canonicalWebsite }),
        });
        const payload = await readPayload(response);
        const website = payload.website as { state?: string; categories?: MonitorCustomerCategory[] } | undefined;
        if (!response.ok || payload.ok !== true || !website || website.state === "temporary_error" || website.state === "unsupported" || website.state === "access_unavailable") {
          updateScope(sourceId, { catalogLoad: "failed" });
          return;
        }
        categories = presentSelectableCategories(website.categories ?? []);
      }
      setDraft((current) => {
        const previous = current.scopes[sourceId] ?? emptyScope("categories");
        if (
          previous.notice === "synchronized" ||
          previous.notice === "discovering" ||
          previous.notice === "refreshing"
        ) {
          return current;
        }
        const merged = mergeDiscoveredCategories(previous.categories, previous.selectedKeys, categories ?? []);
        const valid = new Set(merged.categories.map((category) => category.categoryKey));
        return {
          ...current,
          scopes: {
            ...current.scopes,
            [sourceId]: {
              ...previous,
              categories: merged.categories,
              selectedKeys: merged.selectedKeys.filter((key) => valid.has(key)),
              catalogLoad: merged.categories.length > 0 ? "ready" : "empty",
              status: previous.status === "loading" ? previous.status : merged.categories.length > 0 ? "ready" : previous.status,
            },
          },
        };
      });
    } catch {
      updateScope(sourceId, { catalogLoad: "failed" });
    }
  }

  function requestStoredCategories(sourceId: string) {
    storedCategoryLoads.current.delete(sourceId);
    updateScope(sourceId, { catalogLoad: "pending" });
  }

  async function discoverCategories(sourceId: string) {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    if (!source) return;
    const browser = source.requiredCustomerAcquisitionInteraction.id === "browser_companion";
    if (!browser) {
      updateScope(sourceId, { status: "loading", notice: null });
      const response = await fetch("/api/monitor/websites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ websiteUrl: source.canonicalWebsite, refresh: true }),
      });
      const payload = await readPayload(response);
        if (!response.ok || payload.ok !== true) {
        updateScope(sourceId, { status: "unavailable", notice: "retry", retailerTabOpened: false });
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        return;
      }
      const website = payload.website as { state?: string; categories?: MonitorCustomerCategory[] };
      if (website.state === "temporary_error" || website.state === "unsupported") {
        updateScope(sourceId, { status: "unavailable", notice: "retry", retailerTabOpened: false });
        setError(copy.intelligence.errors.discoveryFailed);
        return;
      }
      const categories = website.categories ?? [];
      setDraft((current) => {
        const previous = current.scopes[sourceId] ?? emptyScope("categories");
        const keys = new Set(categories.map((category) => category.categoryKey));
        return {
          ...current,
          scopes: {
            ...current.scopes,
            [sourceId]: {
              ...previous,
              categories,
              selectedKeys: previous.selectedKeys.filter((key) => keys.has(key)),
              status: "ready",
              notice: "synchronized",
              retailerTabOpened: false,
            },
          },
        };
      });
      return;
    }
    const current = draft.scopes[sourceId];
    const refreshing = (current?.categories.length ?? 0) > 0;
    updateScope(sourceId, { status: "loading", notice: refreshing ? "refreshing" : "discovering", retailerTabOpened: false });
    const command = await assistant.discover(sourceId);
    if (command.opened) updateScope(sourceId, { retailerTabOpened: true });
    let fetched: MonitorCustomerCategory[] | null = null;
    if (command.ok && command.synchronized && command.categoryCount > 0) {
      const response = await fetch(`/api/monitor/companion/categories?sourceId=${encodeURIComponent(sourceId)}`, {
        cache: "no-store",
      });
      const payload = await readPayload(response);
      fetched = response.ok && payload.ok === true && Array.isArray(payload.categories) ? (payload.categories as MonitorCustomerCategory[]) : null;
    }
    setDraft((current) => {
      const previous = current.scopes[sourceId] ?? emptyScope("categories");
      const applied = applyCategoryDiscoveryResult({
        previous,
        command,
        fetched,
      });
      return {
        ...current,
        name: current.name,
        scopes: {
          ...current.scopes,
          [sourceId]: {
            ...previous,
            ...applied,
            catalogLoad: applied.categories.length > 0 ? "ready" : applied.notice === "empty" ? "empty" : previous.catalogLoad,
            retailerTabOpened: false,
          },
        },
      };
    });
  }

  useEffect(() => {
    if (location.surface !== "create" || step !== "scope" || !catalog) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      for (const sourceId of draft.sourceIds) {
        const source = catalog.sources.find((item) => item.id === sourceId);
        if (source?.requiredCustomerAcquisitionInteraction.id !== "browser_companion") continue;
        void reloadSyncedCategories(sourceId);
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
    // Refresh when the customer returns to Market scope. Selections are preserved by mergeDiscoveredCategories.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.surface, step, catalog, draft.sourceIds]);

  function scopeReady(sourceId: string): boolean {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    const scope = draft.scopes[sourceId];
    if (!source || !scope) return false;
    return explicitScopeReady({
      mode: scope.mode,
      selectedCount: scope.selectedKeys.length,
      wholeCatalogSupported: source.requiredCustomerAcquisitionInteraction.id === "autonomous",
    });
  }

  function guidedConfiguration(): Record<string, unknown> | null {
    if (!catalog || !draft.name.trim() || draft.sourceIds.length === 0 || mixed) return null;
    if (!draft.id && !draft.capabilityId) return null;
    if (draft.sourceIds.some((sourceId) => !scopeReady(sourceId))) return null;
    const sources = [];
    for (const sourceId of draft.sourceIds) {
      const source = catalog.sources.find((item) => item.id === sourceId);
      const scope = draft.scopes[sourceId];
      if (!source || !scope) return null;
      if (scope.mode === "whole_catalog") {
        sources.push({
          sourceId,
          websiteUrl: source.canonicalWebsite,
          selection: { mode: "whole_catalog" },
        });
        continue;
      }
      const selected = scope.categories.filter((category) => scope.selectedKeys.includes(category.categoryKey));
      if (selected.length === 0) return null;
      sources.push({
        sourceId,
        websiteUrl: source.canonicalWebsite,
        selection: {
          mode: "categories",
          categoryUrls: selected.map((category) => category.canonicalUrl),
          categoryIds: selected.map((category) => category.categoryKey),
        },
      });
    }
    return {
      version: 1,
      name: draft.name.trim(),
      ...(draft.classified && draft.capabilityId
        ? { industryId: draft.industryId, capabilityId: draft.capabilityId }
        : {}),
      sources,
    };
  }

  async function save() {
    if (saveInFlight.current || saving) return;
    const nameState = assessMonitorName(draft.name);
    if (nameState !== "ready") {
      setError(nameState === "invalid" ? copy.intelligence.nameInvalid : copy.intelligence.nameMissing);
      return;
    }
    const configuration = guidedConfiguration();
    if (!configuration) {
      setError(mixed ? copy.intelligence.errors.mixed : copy.errors.emptyCategories);
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(draft.id ? `/api/monitor/${draft.id}` : "/api/monitor", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ configuration }),
      });
      const payload = await readPayload(response);
      if (!response.ok || payload.ok !== true) {
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        return;
      }
      const monitor = payload.monitor as MonitorSummary;
      if (monitor?.id && monitor.configuration) {
        const next = mergeCreatedMonitor(monitorsRef.current, {
          ...monitor,
          detectedOpportunities: monitor.detectedOpportunities ?? null,
          scoreDistribution: monitor.scoreDistribution ?? null,
        });
        monitorsRef.current = next;
        inventoryReadyRef.current = true;
        setLoaded(true);
        setInventoryFailed(false);
        setMonitors(next);
      }
      setDraft(emptyDraft());
      go(workspaceLocation(monitor.id));
      await loadMonitors();
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  function readinessNotice(reason: CollectionReadinessReason): string {
    if (reason === "update") return copy.assistant.updateTitle;
    if (reason === "account") return copy.assistant.mismatchTitle;
    if (reason === "renewal") return copy.assistant.renewalBody;
    if (reason === "permission") return copy.assistant.retailerTitle;
    if (reason === "collection" || reason === "discovery") return copy.tasks.alreadyRunning;
    if (reason === "reconnect" || reason === "binding") return copy.assistant.expiredTitle;
    return copy.assistant.unavailableTitle;
  }

  async function deliverCollection(jobId: string, mode: "start" | "resume"): Promise<boolean> {
    setCollectionDelivery((current) => ({ ...current, [jobId]: "pending" }));
    const result = mode === "resume" ? await assistant.resumeCollection() : await assistant.startCollection();
    const failure = collectionCommandFailure(result.errorCode);
    if (result.ok || failure === "active") {
      setCollectionDelivery((current) => ({ ...current, [jobId]: "started" }));
      setAttentionJobs((current) => ({ ...current, [jobId]: false }));
      setNotice(null);
      return true;
    }
    setCollectionDelivery((current) => ({ ...current, [jobId]: "failed" }));
    if (failure === "attention") {
      setAttentionJobs((current) => ({ ...current, [jobId]: true }));
      setNotice(copy.tasks.retailerNeedsAttention);
    } else if (failure === "reconnect" || failure === "account") {
      setNotice(copy.tasks.reconnectRequired);
    } else {
      setNotice(copy.tasks.resumeAnalysis);
    }
    return false;
  }

  async function runMonitor(monitorId: string) {
    if (!claimExclusiveAction(launchInFlight.current, monitorId)) return;
    const monitor = monitors.find((item) => item.id === monitorId);
    const browser = monitor?.configuration.sources.some((source) => {
      const listed = catalog?.sources.find((item) => item.id === source.sourceId);
      return listed?.requiredCustomerAcquisitionInteraction.id === "browser_companion";
    });
    const active = jobsRef.current.find(
      (job) => job.monitorId === monitorId && (job.status === "queued" || job.status === "processing"),
    );
    if (!browser && (active || monitorHasActiveExecution(jobsRef.current, monitorId))) {
      setError(null);
      setNotice(copy.errors.activeJob);
      releaseExclusiveAction(launchInFlight.current, monitorId);
      return;
    }
    setLaunchingMonitorId(monitorId);
    try {
      if (browser) {
        const report = await assistant.prepareCollection();
        const readiness = report
          ? companionCollectionReadiness({
              version: report.version,
              protocolVersion: report.protocolVersion,
              workspaceBinding: report.workspaceBinding,
              connectionState: report.connectionState,
              retailerPermissions: report.retailerPermissions,
              requiredSourceIds: monitor?.configuration.sources.map((source) => source.sourceId) ?? [],
              activeCollection: report.activeCollection,
              activeDiscovery: report.activeDiscovery,
              connectionRecovery: report.connectionRecovery,
            })
          : { ok: false as const, reason: "unavailable" as const };
        const plan = browserJobStartPlan({
          readinessOk: readiness.ok,
          activeJob: active
            ? { id: active.id, status: active.status, cancellationRequested: Boolean(active.cancellationRequestedAt) }
            : null,
        });
        if (plan.action === "blocked") {
          setError(null);
          setNotice(readiness.ok ? copy.tasks.alreadyRunning : readinessNotice(readiness.reason));
          return;
        }
        if (plan.action === "resume") {
          setError(null);
          await deliverCollection(plan.jobId, "resume");
          await loadJobs(null);
          return;
        }
      }
      const response = await fetch(`/api/monitor/${monitorId}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceFresh: false }),
      });
      const payload = await readPayload(response);
      if (!response.ok || payload.ok !== true) {
        const code = String((payload.error as { code?: string } | undefined)?.code ?? "");
        if (code === "ACTIVE_JOB_EXISTS") {
          setError(null);
          await loadJobs(null);
          const existing = jobsRef.current.find(
            (job) => job.monitorId === monitorId && (job.status === "queued" || job.status === "processing"),
          );
          if (browser && existing) await deliverCollection(existing.id, "resume");
          else setNotice(copy.errors.activeJob);
          return;
        }
        setError(errorLabel(copy, code));
        return;
      }
      setError(null);
      const created = payload.job as JobSummary | undefined;
      if (browser && created?.id) {
        await deliverCollection(created.id, "start");
      } else {
        setNotice(null);
      }
      await loadJobs(null);
      await loadMonitors();
    } finally {
      releaseExclusiveAction(launchInFlight.current, monitorId);
      setLaunchingMonitorId((current) => (current === monitorId ? null : current));
    }
  }

  function rememberJob(job: JobSummary) {
    setJobs((current) => {
      const index = current.findIndex((item) => item.id === job.id);
      const next = current.slice();
      if (index === -1) next.unshift(job);
      else next[index] = job;
      jobsRef.current = next;
      return next;
    });
  }

  async function fetchJobSummary(jobId: string, requestId: number): Promise<JobSummary | null> {
    const response = await fetch(`/api/monitor/jobs/${jobId}`, { cache: "no-store" });
    const payload = await readPayload(response);
    if (requestId !== resultsRequest.current) return null;
    if (!response.ok || payload.ok !== true) {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return null;
    }
    const job = payload.job as JobSummary;
    rememberJob(job);
    return job;
  }

  function orderedComparison(ids = comparisonSelection) {
    return ids
      .map((id) => jobs.find((job) => job.id === id))
      .filter((job): job is JobSummary => job != null)
      .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id));
  }

  function baselineFor(jobId: string | null): string | null {
    const ordered = orderedComparison();
    if (!jobId || ordered.length !== 2 || ordered[1]?.id !== jobId) return null;
    return ordered[0]?.id ?? null;
  }

  function toggleComparison(jobId: string) {
    const job = jobs.find((item) => item.id === jobId);
    if (!job || !executionEligibleForComparison({ status: job.status, familiesAnalyzed: job.progress.familiesAnalyzed })) return;
    setComparisonSelection((current) => {
      if (current.includes(jobId)) return current.filter((id) => id !== jobId);
      const sameMonitor = current.filter((id) => jobs.find((item) => item.id === id)?.monitorId === job?.monitorId);
      return [...sameMonitor, jobId].slice(-2);
    });
    setChangeFilter("");
    setMarketEvolution(null);
  }

  async function loadEvolution(
    nextPage: number,
    overrides?: { event?: string; score?: string; selection?: string[] },
  ) {
    const ordered = orderedComparison(overrides?.selection ?? comparisonSelection);
    if (ordered.length < 2) return;
    const event = overrides?.event ?? evolutionEvent;
    const score = overrides?.score ?? evolutionScore;
    const response = await fetch("/api/monitor/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baselineJobId: ordered[0]?.id,
        currentJobId: ordered[1]?.id,
        event,
        score,
        page: nextPage,
        scoreType: "BESTSELLER_SCORE",
      }),
    });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true || !payload.evolution) {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    setError(null);
    setMarketEvolution(payload.evolution as CustomerMarketEvolution);
    setEvolutionPage(Number(payload.page ?? 1));
    setEvolutionPageCount(Number(payload.pageCount ?? 1));
  }

  async function loadResults(
    jobId: string,
    nextPage: number,
    requestId: number,
    overrides?: {
      sort?: IntelligenceResultSort;
      level?: IntelligenceLevel;
      website?: string;
      category?: string;
      maxPrice?: string;
      change?: string;
      score?: ExactScoreTier | null;
    },
  ) {
    setResultsLoading(true);
    setResultsFailureKey((current) => (current === jobId ? null : current));
    const applied = resultsFiltersForLoad({
      switchingMonitor: false,
      current: appliedFilters.current,
      overrides,
    });
    appliedFilters.current = applied;
    const params = monitorResultsSearchParams({
      page: nextPage,
      sort: applied.sort,
      level: applied.level,
      website: applied.website,
      category: applied.category,
      maxPrice: applied.maxPrice,
      change: baselineFor(jobId) ? applied.change : "",
      score: applied.score,
      baselineJobId: baselineFor(jobId),
    });
    try {
      const response = await fetch(`/api/monitor/jobs/${jobId}/results?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = await readPayload(response);
      if (requestId !== resultsRequest.current) return;
      if (!response.ok || payload.ok !== true) {
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        setResultsFailureKey(jobId);
        return;
      }
      if (typeof payload.networkRequests === "number" && payload.networkRequests !== 0) {
        setError(copy.errors.generic);
        setResultsFailureKey(jobId);
        return;
      }
      const job = payload.job as JobSummary | undefined;
      if (job?.id) rememberJob(job);
      setError(null);
      setSelectedJobId(jobId);
      setResults((payload.results as CustomerIntelligenceResult[]) ?? []);
      setAnalysisPicks(Array.isArray(payload.picks) ? (payload.picks as PickEntry[]) : []);
      setAnalysisWatching(Array.isArray(payload.watching) ? (payload.watching as CommercialReading[]) : []);
      setExecutionPopularityStates(
        Array.isArray(payload.popularityStates)
          ? payload.popularityStates.filter((state): state is string => typeof state === "string")
          : [],
      );
      setEvolutionSummary((payload.evolution as CustomerEvolutionSummary | null) ?? null);
      setPage(Number(payload.page ?? 1));
      setPageCount(Number(payload.pageCount ?? 1));
      setResultTotal(Number(payload.total ?? 0));
      setBoundResultsJobId(jobId);
      setResultsFailureKey((current) => (current === jobId ? null : current));
      setDistribution(readDistribution(payload.distribution));
      const facets = readFacets(payload.facets);
      setFilterSources(facets.sources);
      setFilterCategories(facets.categories);
    } finally {
      if (requestId === resultsRequest.current) setResultsLoading(false);
    }
  }

  async function openExecutionResults(jobId: string) {
    const requestId = ++resultsRequest.current;
    const known = jobs.find((job) => job.id === jobId) ?? (await fetchJobSummary(jobId, requestId));
    if (requestId !== resultsRequest.current) return;
    if (!known) {
      setResultsLoading(false);
      return;
    }
    await loadResults(known.id, 1, requestId);
  }

  async function showLatest(monitorId: string, jobId: string | null) {
    const monitor = monitorsRef.current.find((item) => item.id === monitorId) ?? null;
    const owned = jobsForMonitor(jobsRef.current, monitorId);
    const selection = monitorIntelligenceSelection({
      explicitJobId: jobId,
      lastSuccessfulJobId: monitor?.lastSuccessfulJobId ?? null,
      jobs: owned.map((job) => ({
        id: job.id,
        status: job.status,
        createdAt: job.createdAt,
        familiesAnalyzed: job.progress.familiesAnalyzed,
      })),
    });
    const executionId = selection.displayedJobId;
    setIntelligenceAuthority(selection.authority);
    setNewerPartialJobId(selection.authority === "baseline" ? selection.newerPartialJobId : null);
    if (!executionId) {
      resultsRequest.current += 1;
      setSelectedJobId(null);
      setResults([]);
      setAnalysisPicks([]);
      setAnalysisWatching([]);
      setExecutionPopularityStates([]);
      setResultTotal(0);
      setBoundResultsJobId(null);
      setDistribution(EMPTY_SCORE_DISTRIBUTION);
      setResultsLoading(false);
      return;
    }
    await openExecutionResults(executionId);
  }

  showLatestRef.current = showLatest;

  async function showEvolution(monitorId: string) {
    const scoped = jobsForMonitor(jobsRef.current, monitorId);
    const current = comparisonSelection.filter((id) => scoped.some((job) => job.id === id));
    const pair =
      current.length === 2
        ? ([current[0]!, current[1]!] as [string, string])
        : defaultEvolutionSelection(
            scoped.map((job) => ({
              id: job.id,
              monitorId: job.monitorId,
              status: job.status,
              catalogComplete: job.progress.catalogComplete,
              createdAt: job.createdAt,
              coverageClass: job.progress.coverageClass,
            })),
            monitorId,
          );
    if (!pair) {
      setMarketEvolution(null);
      return;
    }
    setComparisonSelection(pair);
    await loadEvolution(1, { selection: pair });
  }

  function viewMonitor(monitorId: string) {
    go(workspaceLocation(monitorId, "latest", null));
  }

  function openWorkspaceSection(section: MonitorWorkspaceSection) {
    if (location.surface !== "workspace") return;
    go(workspaceLocation(location.monitorId, section, section === "latest" ? null : null));
  }

  function openHistoricalIntelligence(jobId: string) {
    if (location.surface !== "workspace") return;
    go(workspaceLocation(location.monitorId, "latest", jobId));
  }

  async function openAppliedPage(nextPage: number) {
    if (!selectedJobId) return;
    const requestId = ++resultsRequest.current;
    await loadResults(selectedJobId, nextPage, requestId);
  }

  async function applyResultsFilter(overrides?: {
    sort?: IntelligenceResultSort;
    level?: IntelligenceLevel;
    website?: string;
    category?: string;
    maxPrice?: string;
    change?: string;
    score?: ExactScoreTier | null;
  }) {
    if (!selectedJobId) return;
    const requestId = ++resultsRequest.current;
    await loadResults(selectedJobId, 1, requestId, overrides);
  }

  function chooseSource(sourceId: string) {
    setWebsiteFilter(sourceId);
    if (!sourceId || !categoryFilter) return;
    const stillVisible = filterCategories.some((item) => item.sourceId === sourceId && item.value === categoryFilter);
    if (!stillVisible) setCategoryFilter("");
  }

  function chooseLevel(next: IntelligenceLevel) {
    setLevel(next);
    setExactScore(null);
    void applyResultsFilter({ level: next, score: null });
  }

  function chooseExactScore(score: ExactScoreTier | null) {
    setExactScore(score);
    if (score == null) {
      setLevel("all");
      void applyResultsFilter({ score: null, level: "all" });
      return;
    }
    void applyResultsFilter({ score });
  }

  function resetResultFilters() {
    setLevel("all");
    setSort("score");
    setWebsiteFilter("");
    setCategoryFilter("");
    setMaxPrice("");
    setChangeFilter("");
    setExactScore(null);
    void applyResultsFilter({
      level: "all",
      sort: "score",
      website: "",
      category: "",
      maxPrice: "",
      change: "",
      score: null,
    });
  }

  async function cancelActive(jobId: string) {
    if (!claimExclusiveAction(cancelInFlight.current, jobId)) return;
    setCancellingJobIds((current) => (current.includes(jobId) ? current : [...current, jobId]));
    try {
      const response = await fetch(`/api/monitor/jobs/${jobId}/cancel`, { method: "POST" });
      const payload = await readPayload(response);
      if (!response.ok || payload.ok !== true) {
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        return;
      }
      await assistant.cancelCollection();
      await loadJobs(null);
    } finally {
      releaseExclusiveAction(cancelInFlight.current, jobId);
      setCancellingJobIds((current) => current.filter((id) => id !== jobId));
    }
  }

  function openCreation(next: Extract<MonitorLocation, { surface: "create" }>) {
    setError(null);
    setNotice(null);
    if (!next.editId && catalog) {
      const prepared = draftFromCreation(catalog, next);
      setDraft(prepared.draft);
      setStep(prepared.step);
      setAppliedCreationKey(creationContextKey(next));
    } else if (!next.editId) {
      setDraft(emptyDraft());
      setStep("industry");
      setAppliedCreationKey(null);
    }
    go(next);
  }

  function beginCreate() {
    openCreation(createLocation(null));
  }

  function beginCapabilityMonitor(capabilityId: string) {
    if (!catalog) return;
    const capability = catalog.capabilities.find(
      (item) => item.id === capabilityId && item.availability === "available",
    );
    if (!capability) return;
    const industries = capability.industryIds.filter((industryId) =>
      catalog.industries.some((industry) => industry.id === industryId),
    );
    openCreation(
      createLocation(null, {
        origin: "network",
        industryId: industries.length === 1 ? industries[0]! : null,
        capabilityId: capability.id,
      }),
    );
  }

  function beginSourceMonitor(sourceId: string) {
    if (!catalog) return;
    const source = catalog.sources.find((item) => item.id === sourceId && item.availability === "available");
    if (!source) return;
    const capabilities = catalog.capabilities.filter(
      (capability) =>
        capability.availability === "available" &&
        capability.industryIds.includes(source.industryId) &&
        capability.compatibleSourceIds.includes(source.id) &&
        source.supportedCapabilityIds.includes(capability.id),
    );
    openCreation(
      createLocation(null, {
        origin: "network",
        industryId: source.industryId,
        capabilityId: capabilities.length === 1 ? capabilities[0]!.id : null,
        sourceId: source.id,
      }),
    );
  }

  function editMonitor(monitorId: string) {
    const monitor = monitors.find((item) => item.id === monitorId);
    if (!monitor || !catalog) return;
    const selection = existingMonitorCreationSelection({
      catalog,
      sourceIds: monitor.configuration.sources.map((source) => source.sourceId),
      capabilityId: monitor.intelligence?.capabilityId ?? null,
      compatible: monitor.intelligence?.compatible === true,
    });
    const scopes: CreationDraft["scopes"] = {};
    for (const source of monitor.configuration.sources) {
      const categories = categoriesFromSelection(source);
      scopes[source.sourceId] = {
        mode: source.selection.mode,
        categories,
        selectedKeys: source.selection.mode === "categories" ? categories.map((category) => category.categoryKey) : [],
        status: "ready",
      };
    }
    setDraft({
      id: monitor.id,
      name: monitor.configuration.name,
      industryId: selection.industryId,
      capabilityId: selection.capabilityId,
      classified: selection.classified,
      analysisMethod: selection.analysisMethod,
      sourceIds: selection.sourceIds,
      scopes,
    });
    setStep("review");
    setError(null);
    if (!(location.surface === "create" && location.editId === monitor.id)) {
      go(createLocation(monitor.id));
    }
  }

  const workspaceMonitorKey = workspaceMonitorId(location);
  const previousWorkspaceMonitor = useRef<string | null>(null);
  useEffect(() => {
    const previous = previousWorkspaceMonitor.current;
    if (monitorSwitchClearsScopedState(previous, workspaceMonitorKey)) {
      appliedFilters.current = clearedResultsFilters();
      clearScopedState();
    }
    if (workspaceMonitorKey) previousWorkspaceMonitor.current = workspaceMonitorKey;
  }, [workspaceMonitorKey]);

  useEffect(() => {
    if (!dataReady || location.surface !== "workspace") return;
    if (location.section === "latest") void showLatest(location.monitorId, location.jobId);
    if (location.section === "evolution") void showEvolution(location.monitorId);
    // Loads the selected Monitor section after navigation. Polling stays on the existing job interval.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataReady, location]);

  useEffect(() => {
    if (!catalog || !dataReady || location.surface !== "create" || !location.editId) return;
    if (draft.id === location.editId) return;
    editMonitor(location.editId);
    // Restores an edit link after refresh without creating a second acquisition path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, dataReady, location, draft.id]);

  function chooseIndustry(industryId: string) {
    if (!catalog) return;
    setDraft((current) =>
      withGuidedSelection(
        current,
        applyGuidedChoice({
          catalog,
          industryId,
          capabilityId: current.capabilityId,
          analysisMethod: current.analysisMethod,
          sourceIds: current.sourceIds,
          preselectSingleMethod: true,
        }),
      ),
    );
  }

  function chooseCapability(capabilityId: string) {
    if (!catalog) return;
    setDraft((current) =>
      withGuidedSelection(
        current,
        applyGuidedChoice({
          catalog,
          industryId: current.industryId,
          capabilityId,
          analysisMethod: current.analysisMethod,
          sourceIds: current.sourceIds,
          preselectSingleMethod: true,
        }),
      ),
    );
  }

  function chooseAnalysisMethod(method: AnalysisMethodId) {
    if (!catalog) return;
    setNotice(null);
    setDraft((current) =>
      withGuidedSelection(
        current,
        applyGuidedChoice({
          catalog,
          industryId: current.industryId,
          capabilityId: current.capabilityId,
          analysisMethod: method,
          sourceIds: current.sourceIds,
          preselectSingleMethod: false,
        }),
      ),
    );
  }

  function toggleSource(sourceId: string) {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    if (!source || !catalog || !draft.analysisMethod) return;
    if (analysisMethodForInteraction(source.requiredCustomerAcquisitionInteraction.id) !== draft.analysisMethod) {
      return;
    }
    if (draft.sourceIds.includes(sourceId)) {
      setNotice(null);
      setDraft((current) => ({
        ...current,
        sourceIds: current.sourceIds.filter((id) => id !== sourceId),
      }));
      return;
    }
    setNotice(null);
    setDraft((current) => ({
      ...current,
      sourceIds: [...current.sourceIds, sourceId],
      scopes: {
        ...current.scopes,
        [sourceId]: current.scopes[sourceId] ?? emptyScope("categories"),
      },
    }));
  }

  function continueCreation() {
    setError(null);
    if (step === "industry") {
      if (!draft.industryId) return;
      setStep("capability");
      return;
    }
    if (step === "capability") {
      const available = catalog?.capabilities.some(
        (capability) => capability.id === draft.capabilityId && capability.availability === "available",
      );
      if (!available || !catalog) {
        setError(copy.intelligence.errors.unavailableCapability);
        return;
      }
      setDraft((current) =>
        withGuidedSelection(
          current,
          applyGuidedChoice({
            catalog,
            industryId: current.industryId,
            capabilityId: current.capabilityId,
            analysisMethod: current.analysisMethod,
            sourceIds: current.sourceIds,
            preselectSingleMethod: true,
          }),
        ),
      );
      setStep("sources");
      return;
    }
    if (step === "sources") {
      if (draft.sourceIds.length === 0 || !draft.analysisMethod) {
        setError(copy.intelligence.errors.unsupportedSource);
        return;
      }
      if (mixed) return;
      setStep("scope");
      return;
    }
    if (draft.sourceIds.some((sourceId) => !scopeReady(sourceId))) {
      setError(
        selectedCatalogSources.some((source) => source.requiredCustomerAcquisitionInteraction.customerActionRequired)
          ? copy.intelligence.errors.browserCategories
          : copy.errors.emptyCategories,
      );
      return;
    }
    setStep("review");
  }

  const metrics = summarizeMarketIntelligence({ monitors, jobs });
  const cards = monitors.map((monitor) => {
    const figures = monitorCardFigures({
      monitorId: monitor.id,
      lastSuccessfulJobId: monitor.lastSuccessfulJobId,
      jobs,
    });
    const latest = latestMonitorJob(jobs, monitor.id);
    const categoryLabels = monitorScopeLabels({
      sources: monitor.configuration.sources,
      wholeCatalog: copy.fields.wholeCatalog,
    });
    const configuredScope = categoryLabels.join(", ");
    const executedScope = latest
      ? monitorScopeText({
          sources: latest.configurationSnapshot.sources,
          wholeCatalog: copy.fields.wholeCatalog,
        })
      : null;
    return {
      id: monitor.id,
      name: monitor.name,
      capability: capabilityPresentation({
        compatible: monitor.intelligence?.compatible === true,
        capabilityId: monitor.intelligence?.capabilityId ?? null,
        labels: {
          BESTSELLER_INTELLIGENCE: copy.intelligence.capabilities.BESTSELLER_INTELLIGENCE.name,
        },
        unclassified: copy.intelligence.unclassified,
      }),
      retailers: monitor.configuration.sources.map((source) => retailerName(source.sourceId)).join(", "),
      scope: configuredScope,
      executionScope: scopeTextsDiffer(configuredScope, executedScope) ? executedScope : null,
      status: latest ? statusLabel(copy, latest.status) : null,
      statusCode: latest?.status ?? null,
      lastAnalysis: latest ? formatMonitorDateTime(latest.completedAt ?? latest.createdAt, locale) : null,
      modelsAnalyzed: figures.modelsAnalyzed,
      coverageLimited: figures.limited,
      collectedRetailers: figures.collectedRetailers,
      notReachedRetailers: figures.notReachedRetailers,
      detectedOpportunities: monitor.detectedOpportunities ?? null,
      scoreDistribution: monitor.scoreDistribution ?? null,
      acquisition: monitorAcquisitionKind(monitor.configuration.sources.map((source) => source.sourceId)),
      sources: monitor.configuration.sources.map((source) => ({
        id: source.sourceId,
        label: retailerName(source.sourceId),
      })),
      categories: categoryLabels,
      industries: industryLabels(
        monitor.configuration.sources,
        catalog,
        copy.intelligence.industries as Readonly<Record<string, string>>,
      ),
      createdAt: monitor.createdAt ?? null,
      analyzedAt: latest ? (latest.completedAt ?? latest.createdAt) : null,
    };
  });
  const workspaceMonitor = selectedMonitorId ? monitors.find((monitor) => monitor.id === selectedMonitorId) ?? null : null;
  const workspaceCard = selectedMonitorId ? cards.find((card) => card.id === selectedMonitorId) ?? null : null;
  const monitorJobs = selectedMonitorId ? jobsForMonitor(jobs, selectedMonitorId) : [];
  const activeForMonitor = monitorJobs.some((job) => job.status === "queued" || job.status === "processing");
  const requestedIntelligenceJobId =
    location.surface === "workspace" && location.section === "latest"
      ? monitorIntelligenceSelection({
          explicitJobId: location.jobId,
          lastSuccessfulJobId: workspaceMonitor?.lastSuccessfulJobId ?? null,
          jobs: monitorJobs.map((job) => ({
            id: job.id,
            status: job.status,
            createdAt: job.createdAt,
            familiesAnalyzed: job.progress.familiesAnalyzed,
          })),
        }).displayedJobId
      : null;
  const intelligenceView = intelligenceFrame({
    requestedJobId: requestedIntelligenceJobId,
    boundJobId: boundResultsJobId,
    loading: resultsLoading,
    failed: resultsFailureKey === requestedIntelligenceJobId,
  });
  const presentation = latestIntelligencePresentation({
    selectedJob: selectedJob
      ? {
          status: selectedJob.status,
          terminal: selectedJob.progress.terminal,
          catalogComplete: selectedJob.progress.catalogComplete,
        }
      : null,
    activeExecution: activeForMonitor,
    resultCount: resultsLoading ? null : resultTotal,
    loading: resultsLoading,
  });
  const showLatestResults = presentation === "results" || presentation === "empty" || presentation === "partial";
  const partial = presentation === "partial";
  const viewingHistorical =
    location.surface === "workspace" &&
    location.jobId != null &&
    location.jobId !== workspaceMonitor?.lastSuccessfulJobId;
  for (const job of jobs) {
    const active = job.status === "queued" || job.status === "processing";
    if (active) seenActiveTasks.current.add(job.id);
    else if (seenActiveTasks.current.has(job.id)) retainedTerminalTasks.current.add(job.id);
  }
  const floatingTasks: FloatingIntelligenceTask[] = jobs.flatMap((job) => {
    const active = job.status === "queued" || job.status === "processing";
    const visible = active || (retainedTerminalTasks.current.has(job.id) && !dismissedTaskIds.includes(job.id));
    if (!visible) return [];
    const monitor = monitors.find((item) => item.id === job.monitorId);
    const intelligence = monitor?.intelligence ?? job.intelligence;
    const currentRetailer = job.progress.terminal ? null : job.progress.currentRetailer;
    const configuredRetailers = job.configurationSnapshot.sources.map((source) => retailerName(source.sourceId));
    const retailer = job.progress.terminal
      ? null
      : currentRetailer
        ? currentRetailer
        : job.progress.acquisitionMode === "BROWSER_COMPANION"
          ? (configuredRetailers[0] ?? null)
          : configuredRetailers.filter(Boolean).join(", ") || null;
    return [
      {
        id: job.id,
        monitorId: job.monitorId,
        monitorName: monitor?.name ?? job.configurationSnapshot.name,
        capability: capabilityPresentation({
          compatible: intelligence?.compatible === true,
          capabilityId: intelligence?.capabilityId ?? null,
          labels: {
            BESTSELLER_INTELLIGENCE: copy.intelligence.capabilities.BESTSELLER_INTELLIGENCE.name,
          },
          unclassified: copy.intelligence.unclassified,
        }),
        retailer,
        active,
        cancellationRequested: Boolean(job.cancellationRequestedAt),
        progress: job.progress,
        sources: job.configurationSnapshot.sources,
        analysisState:
          job.progress.acquisitionMode === "BROWSER_COMPANION"
            ? assistedAnalysisState({
                acquisitionMode: "BROWSER_COMPANION",
                status: job.progress.status,
                terminal: job.progress.terminal,
                companionPhase: job.progress.companionPhase,
                cancellationRequested: Boolean(job.cancellationRequestedAt),
                coverageClass: job.progress.coverageClass,
                sources: job.progress.sources,
                delivery: collectionDelivery[job.id] ?? "none",
                assistant: assistantCollectionMode(assistant.state),
                attention: attentionJobs[job.id] === true,
              })
            : null,
      },
    ];
  });
  const startingMonitorId = analysisStartingVisible({
    launching: launchingMonitorId != null,
    activeTaskVisible:
      launchingMonitorId != null &&
      floatingTasks.some((task) => task.monitorId === launchingMonitorId && task.active),
  })
    ? launchingMonitorId
    : null;
  const evolutionChoices = monitorJobs.filter((job) =>
    executionEligibleForComparison({ status: job.status, familiesAnalyzed: job.progress.familiesAnalyzed }),
  );
  const historySelection = comparisonSelection.filter((id) => monitorJobs.some((job) => job.id === id));
  const historyOpenTarget = historicalResultsTarget(
    monitorJobs.map((job) => ({
      id: job.id,
      monitorId: job.monitorId,
      createdAt: job.createdAt,
      status: job.status,
      familiesAnalyzed: job.progress.familiesAnalyzed,
    })),
    historySelection,
  );
  const defaultPair = selectedMonitorId
    ? defaultEvolutionSelection(
        evolutionChoices.map((job) => ({
          id: job.id,
          monitorId: job.monitorId,
          status: job.status,
          catalogComplete: job.progress.catalogComplete,
          createdAt: job.createdAt,
          coverageClass: job.progress.coverageClass,
        })),
        selectedMonitorId,
      )
    : null;

  return (
    <div data-monitor-workspace data-monitor-layout="responsive" className={floatingTasks.length > 0 ? "min-w-0 pb-36 sm:pb-28" : "min-w-0"}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label={copy.title} data-main-nav className="flex gap-2 overflow-x-auto">
          <button
            type="button"
            role="tab"
            aria-selected={location.surface === "overview" || (location.surface === "create" && location.origin !== "network")}
            className={`shrink-0 ${location.surface === "overview" || (location.surface === "create" && location.origin !== "network") ? monitorNavActiveClass : monitorNavIdleClass}`}
            onClick={() => go(overviewLocation())}
          >
            {copy.navigation.overview}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={location.surface === "network" || (location.surface === "create" && location.origin === "network")}
            className={`shrink-0 ${location.surface === "network" || (location.surface === "create" && location.origin === "network") ? monitorNavActiveClass : monitorNavIdleClass}`}
            onClick={() => go(networkLocation(false))}
          >
            {copy.navigation.network}
          </button>
        </div>
        {location.surface === "create" ? null : (
          <button type="button" className={`${primaryClass} shrink-0`} data-new-monitor onClick={beginCreate}>
            {copy.intelligence.newMonitor}
          </button>
        )}
      </div>
      {error ? (
        <p className="mb-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mb-4 rounded-2xl border border-amber-200/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-50">
          {notice}
        </p>
      ) : null}
      <BrowserAssistant
        copy={copy.assistant}
        state={assistant.state}
        collectionProtected={assistant.collectionProtected}
        onActivate={() => void assistant.activate()}
        onDisconnect={() => void assistant.disconnect()}
        onReload={assistant.reload}
        required={monitorRequiresBrowserAssistant(
          location.surface === "create"
            ? draft.sourceIds
            : selectedMonitorId
              ? (monitors.find((item) => item.id === selectedMonitorId)?.configuration.sources.map((source) => source.sourceId) ?? [])
              : monitors.flatMap((monitor) => monitor.configuration.sources.map((source) => source.sourceId)),
        )}
      />

      {location.surface === "overview" ? (
        <MonitorDashboard
          copy={copy}
          loaded={loaded}
          retrievalFailed={inventoryFailed && !loaded}
          modelsReady={jobsLoaded}
          metrics={metrics}
          detectedOpportunities={overview?.complete ? overview.detectedOpportunities : null}
          distribution={overview?.complete ? overview.distribution : null}
          overlappingFamilies={overview?.overlappingFamilies ?? 0}
          cards={cards}
          onCreate={beginCreate}
          onOpenNetwork={() => go(networkLocation(false))}
          onRequestSource={() => go(networkLocation(true))}
          onView={viewMonitor}
          onRun={(monitorId) => void runMonitor(monitorId)}
          onEdit={editMonitor}
          launchingMonitorId={launchingMonitorId}
          startingMonitorId={startingMonitorId}
          locale={locale}
          collection={collection}
          onCollectionChange={setCollection}
        />
      ) : null}

      {location.surface === "create" && catalog && (location.editId != null || appliedCreationKey === creationContextKey(location)) ? (
        <MonitorCreation
          copy={copy}
          locale={locale}
          catalog={catalog}
          step={step}
          draft={draft}
          mixed={mixed}
          saving={saving}
          companionConnected={companionConnected}
          companionLink={companionLink}
          onIndustry={chooseIndustry}
          onCapability={chooseCapability}
          onAnalysisMethod={chooseAnalysisMethod}
          onToggleSource={toggleSource}
          onScopeMode={(sourceId, mode) => updateScope(sourceId, { mode, selectedKeys: mode === "whole_catalog" ? [] : draft.scopes[sourceId]?.selectedKeys ?? [] })}
          onToggleCategory={(sourceId, categoryKey) => {
            const selected = draft.scopes[sourceId]?.selectedKeys ?? [];
            updateScope(sourceId, {
              mode: "categories",
              selectedKeys: selected.includes(categoryKey)
                ? selected.filter((key) => key !== categoryKey)
                : [...selected, categoryKey],
            });
          }}
          onName={(name) => setDraft((current) => ({ ...current, name }))}
          onContinue={continueCreation}
          onBack={() => {
            const previous = previousCreationStep(step);
            if (previous) setStep(previous);
          }}
          onReviewStep={(next) => {
            if (creationStepState(step, next) === "completed") setStep(next);
          }}
          onActivate={() => void save()}
          activationError={step === "review" ? error : null}
          onCancel={() => {
            setDraft(emptyDraft());
            setAppliedCreationKey(null);
            go(creationReturnLocation(location));
          }}
          onConnectCompanion={() => void assistant.activate()}
          onDisconnectCompanion={() => void assistant.disconnect()}
          onDiscoverCategories={(sourceId) => void discoverCategories(sourceId)}
          onReloadStoredCategories={(sourceId) => requestStoredCategories(sourceId)}
          onFocusRetailer={() => void assistant.focusRetailer()}
        />
      ) : null}
      {location.surface === "create" && (!catalog || (location.editId == null && appliedCreationKey !== creationContextKey(location))) ? (
        <div className="space-y-3">
          <p className="text-sm text-white/55">
            {catalogLoaded ? copy.errors.generic : copy.intelligence.loading}
          </p>
          {catalogLoaded ? (
            <button type="button" className={secondaryClass} onClick={() => go(creationReturnLocation(location))}>
              {location.origin === "network" ? copy.intelligence.coverageRequest.backToNetwork : copy.intelligence.cancel}
            </button>
          ) : null}
        </div>
      ) : null}
      {location.surface === "network" && catalog ? (
        <IntelligenceNetworkPanel
          copy={copy}
          catalog={catalog}
          showRequest={location.request}
          onRequestSource={() => go(networkLocation(true))}
          onClose={() => go(overviewLocation())}
          onBackToNetwork={() => go(networkLocation(false))}
          onCreateCapability={beginCapabilityMonitor}
          onCreateSource={beginSourceMonitor}
        />
      ) : null}
      {location.surface === "network" && !catalog ? (
        <p className="text-sm text-white/55">{catalogLoaded ? copy.errors.generic : copy.intelligence.loading}</p>
      ) : null}

      {location.surface === "workspace" && workspaceCard ? (
        <div data-monitor-context>
          <MonitorContextHeader
            copy={copy}
            section={location.section}
            name={workspaceCard.name}
            retailers={workspaceCard.retailers}
            capability={workspaceCard.capability}
            configuredScope={workspaceCard.scope}
            analyzedScope={workspaceCard.executionScope ?? null}
            lastAnalysis={workspaceCard.lastAnalysis}
            status={workspaceCard.status ?? copy.intelligence.notAnalyzed}
            onBack={() => go(overviewLocation())}
            onSection={openWorkspaceSection}
            analysisActive={activeForMonitor}
            launching={launchingMonitorId === workspaceCard.id}
            starting={startingMonitorId === workspaceCard.id}
            onRun={() => void runMonitor(workspaceCard.id)}
            onEdit={() => editMonitor(workspaceCard.id)}
          />
          {location.section === "latest" ? (
            <section data-latest-intelligence>
              {viewingHistorical ? (
                <button type="button" className={`${secondaryClass} mb-4`} data-return-latest onClick={() => openWorkspaceSection("latest")}>
                  {copy.navigation.returnToLatest}
                </button>
              ) : null}
              {intelligenceView === "loading" ? <IntelligenceLoadingPanel copy={copy} /> : null}
              {intelligenceView !== "loading" && intelligenceView !== "failed" && presentation === "in_progress" ? (
                <section data-intelligence-pending className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-6">
                  <h3 className="text-lg font-semibold text-white">{copy.navigation.inProgress}</h3>
                  <p className="mt-2 max-w-xl text-sm leading-6 text-white/60">{copy.navigation.inProgressBody}</p>
                </section>
              ) : null}
              {intelligenceView !== "loading" && intelligenceView !== "failed" && presentation === "not_analyzed" ? (
                <IntelligenceResults
                  copy={copy}
                  locale={locale}
                  loading={false}
                  results={[]}
                  total={0}
                  page={1}
                  pageCount={1}
                  level={level}
                  sort={sort}
                  website={websiteFilter}
                  category={categoryFilter}
                  maxPrice={maxPrice}
                  change={changeFilter}
                  exactScore={exactScore}
                  distribution={distribution}
                  filterSources={filterSources}
                  filterCategories={filterCategories}
                  scope={resultsScope}
                  onLevel={chooseLevel}
                  onSort={setSort}
                  onWebsite={chooseSource}
                  onCategory={setCategoryFilter}
                  onMaxPrice={setMaxPrice}
                  onChange={setChangeFilter}
                  onExactScore={chooseExactScore}
                  onApply={() => void applyResultsFilter()}
                  onReset={resetResultFilters}
                  onPage={(nextPage) => void openAppliedPage(nextPage)}
                  selection="unanalyzed"
                  commercialReadings={commercialReadings}
                />
              ) : null}
              {intelligenceView !== "loading" && intelligenceView !== "failed" && showLatestResults ? (
                <>
                  {newerPartialJobId && intelligenceAuthority === "baseline" ? (
                    <div className="mb-4 flex flex-wrap items-center gap-3" data-newer-partial-intelligence>
                      <p className="text-sm text-white/70">{copy.intelligence.newerPartialAvailable}</p>
                      <button
                        type="button"
                        className={secondaryClass}
                        data-view-latest-available={newerPartialJobId}
                        onClick={() => openHistoricalIntelligence(newerPartialJobId)}
                      >
                        {copy.intelligence.viewLatestAvailable}
                      </button>
                    </div>
                  ) : null}
                  {partial && (intelligenceAuthority === "partial" || selectedJob?.status === "partial") ? (
                    <p className="mb-4 text-sm text-amber-100" data-limited-coverage>
                      {copy.intelligence.limitedCoverage}. {copy.intelligence.notComprehensiveAnalysis}
                    </p>
                  ) : partial ? (
                    <p className="mb-4 text-sm text-amber-100">{copy.states.partialBanner} {copy.states.notCompleteCatalog}</p>
                  ) : null}
                  {selectedJob?.progress.sources.some((source) => source.status === "blocked" || source.status === "failed") ? (
                    <div className="mb-4">
                      <p className="text-sm text-white/70">{copy.states.blockedBanner}</p>
                      {selectedJob.status !== "queued" && selectedJob.status !== "processing" ? (
                        <p className="mt-2 text-sm text-white/70" data-retailer-attention="finished">
                          {copy.tasks.runNewAnalysis}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {evolutionSummary && !evolutionSummary.comprehensive ? (
                    <p className="mb-4 text-sm text-amber-100" data-results-evolution-limit>
                      {copy.evolution.notComprehensive} {copy.evolution.coverageLimitation}
                    </p>
                  ) : null}
                  <IntelligenceResults
                    copy={copy}
                    locale={locale}
                    loading={resultsLoading}
                    results={results}
                    total={resultTotal}
                    page={page}
                    pageCount={pageCount}
                    level={level}
                    sort={sort}
                    website={websiteFilter}
                    category={categoryFilter}
                    maxPrice={maxPrice}
                    change={changeFilter}
                    exactScore={exactScore}
                    distribution={distribution}
                    filterSources={filterSources}
                    filterCategories={filterCategories}
                    scope={resultsScope}
                    onLevel={chooseLevel}
                    onSort={setSort}
                    onWebsite={chooseSource}
                    onCategory={setCategoryFilter}
                    onMaxPrice={setMaxPrice}
                    onChange={setChangeFilter}
                    onExactScore={chooseExactScore}
                    onApply={() => void applyResultsFilter()}
                    onReset={resetResultFilters}
                    onPage={(nextPage) => void openAppliedPage(nextPage)}
                    historicalComparisonAvailable={evolutionSummary?.historicalComparisonAvailable === true}
                    selection="ready"
                    commercialReadings={commercialReadings}
                    analysisPicks={analysisPicks}
                    analysisWatching={analysisWatching}
                    executionSourceIds={selectedJob?.progress.sources.map((source) => source.sourceId)}
                    popularityStates={executionPopularityStates}
                    modelsAnalyzed={
                      selectedJob
                        ? commercialModelsAnalyzed({
                            status: selectedJob.status,
                            processed: selectedJob.progress.familiesAnalyzed,
                            familiesSuccessful: selectedJob.progress.familiesSuccessful,
                            successfulCounted: Object.prototype.hasOwnProperty.call(
                              selectedJob.progress,
                              "familiesSuccessful",
                            ),
                          })
                        : null
                    }
                    detectedOpportunities={selectedJob?.detectedOpportunities ?? null}
                  />
                  {selectedJob &&
                  (selectedJob.status === "completed" || selectedJob.status === "partial") &&
                  !developmentCommercialQa() ? (
                    <MonitorAnalysisFeedback
                      key={selectedJob.id}
                      jobId={selectedJob.id}
                      copy={copy}
                      reserveFloatingTasks={floatingTasks.length > 0}
                    />
                  ) : null}
                </>
              ) : null}
            </section>
          ) : null}
          {location.section === "evolution" ? (
            <section data-market-evolution className="space-y-4">
              <p className="text-sm text-white/65">
                {defaultPair && comparisonSelection.length === 2 && defaultPair.every((id) => comparisonSelection.includes(id))
                  ? copy.navigation.evolutionDefault
                  : copy.navigation.evolutionNeedsPair}
              </p>
              {evolutionChoices.length === 0 ? (
                <p className="text-sm text-white/55">{copy.navigation.noMonitorExecutions}</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-evolution-selection>
                  {(["earlier", "later"] as const).map((slot, index) => (
                    <label key={slot} className="text-sm text-white/70">
                      {slot === "earlier" ? copy.navigation.earlierExecution : copy.navigation.laterExecution}
                      <select
                        className="mt-1 w-full rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white"
                        value={orderedComparison()[index]?.id ?? ""}
                        onChange={(event) => {
                          const jobId = event.target.value;
                          const ordered = orderedComparison();
                          const earlier = slot === "earlier" ? jobId : ordered[0]?.id ?? "";
                          const later = slot === "later" ? jobId : ordered[1]?.id ?? "";
                          if (!earlier || !later || earlier === later) {
                            setComparisonSelection(jobId ? [jobId] : []);
                            setMarketEvolution(null);
                            return;
                          }
                          const selection = [earlier, later];
                          setComparisonSelection(selection);
                          void loadEvolution(1, { selection });
                        }}
                      >
                        <option value="">{copy.history.selectComparison}</option>
                        {evolutionChoices.map((job) => (
                          <option key={job.id} value={job.id}>
                            {formatMonitorDateTime(job.completedAt ?? job.createdAt, locale)} · {statusLabel(copy, job.status)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              {marketEvolution ? (
                <MarketEvolution
                  copy={copy}
                  locale={locale}
                  evolution={marketEvolution}
                  event={evolutionEvent}
                  score={evolutionScore}
                  page={evolutionPage}
                  pageCount={evolutionPageCount}
                  commercialReadings={commercialReadings}
                  onEvent={(value) => {
                    setEvolutionEvent(value);
                    void loadEvolution(1, { event: value });
                  }}
                  onScore={(value) => {
                    setEvolutionScore(value);
                    void loadEvolution(1, { score: value });
                  }}
                  onPage={(nextPage) => void loadEvolution(nextPage)}
                />
              ) : null}
            </section>
          ) : null}
          {location.section === "history" ? (
            <section
              data-analysis-history
              className={
                historyActionBarVisible(location.section, historySelection.length)
                  ? floatingTasks.length > 0
                    ? "lg:pb-40"
                    : "pb-40"
                  : undefined
              }
            >
              {monitorJobs.length === 0 ? (
                <div className="rounded-[24px] border border-white/10 p-6">
                  <h2 className="text-lg font-semibold">{copy.states.emptyHistoryTitle}</h2>
                  <p className="mt-2 text-sm text-white/55">{copy.history.supporting}</p>
                </div>
              ) : (
                <>
                  <p className="mb-4 max-w-3xl text-sm leading-6 text-white/60" data-history-supporting>
                    {copy.history.supporting}
                  </p>
                  {historyActionBarVisible(location.section, historySelection.length) ? (
                    <HistorySelectionBar
                      copy={copy}
                      selectedCount={historySelection.length}
                      canOpen={historyOpenTarget != null}
                      canClear={historySelection.length > 0}
                      canEvolve={historyOpenTarget != null && historySelection.length === 2}
                      reserveFloatingTasks={floatingTasks.length > 0}
                      onOpen={() => {
                        if (!historyOpenTarget) return;
                        openHistoricalIntelligence(historyOpenTarget);
                      }}
                      onClear={() => {
                        setComparisonSelection([]);
                        setMarketEvolution(null);
                        setEvolutionEvent("");
                        setEvolutionScore("");
                        setChangeFilter("");
                      }}
                      onEvolve={() => openWorkspaceSection("evolution")}
                    />
                  ) : null}
                  <ul className="space-y-3">
                    {monitorJobs.map((job) => {
                      const ordered = orderedComparison();
                      const designation = !comparisonSelection.includes(job.id)
                        ? null
                        : ordered.length === 2 && ordered[0]?.id === job.id
                          ? copy.history.earlierDesignation
                          : ordered.length === 2 && ordered[1]?.id === job.id
                            ? copy.history.laterDesignation
                            : copy.history.selectedComparison;
                      return (
                        <HistoryAnalysisCard
                          key={job.id}
                          copy={copy}
                          locale={locale}
                          job={job}
                          latest={workspaceMonitor?.lastSuccessfulJobId === job.id}
                          selected={comparisonSelection.includes(job.id)}
                          designation={designation}
                          comparable={executionEligibleForComparison({ status: job.status, familiesAnalyzed: job.progress.familiesAnalyzed })}
                          onOpen={() => openHistoricalIntelligence(job.id)}
                          onSelect={() => toggleComparison(job.id)}
                        />
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
      {workspaceMonitorResolution({
        requested: location.surface === "workspace",
        present: Boolean(workspaceCard),
        inventoryReady: loaded,
        inventoryFailed,
      }) === "preparing" ? (
        <p className="text-sm text-white/70" data-monitor-preparing>
          {copy.errors.preparingMonitor}
        </p>
      ) : null}
      {workspaceMonitorResolution({
        requested: location.surface === "workspace",
        present: Boolean(workspaceCard),
        inventoryReady: loaded,
        inventoryFailed,
      }) === "missing" ? (
        <p className="text-sm text-white/70" data-monitor-missing>
          {copy.errors.notFound}
        </p>
      ) : null}
      <FloatingIntelligenceTasks
        copy={copy}
        tasks={floatingTasks}
        companionConnected={companionConnected}
        companionLink={companionLink}
        cancellationPendingIds={cancellingJobIds}
        onCancel={(jobId) => void cancelActive(jobId)}
        onConnect={() => void assistant.activate()}
        onView={(monitorId, jobId) => {
          if (!monitorId) return false;
          go(workspaceLocation(monitorId, "latest", jobId));
          return true;
        }}
        onDismiss={(jobId) => setDismissedTaskIds((current) => (current.includes(jobId) ? current : [...current, jobId]))}
        onResume={(jobId) => void deliverCollection(jobId, "resume")}
        onFocusRetailer={() => void assistant.focusRetailer()}
      />
    </div>
  );
}
