"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { HistoryAnalysisCard } from "@/components/monitor/HistoryAnalysisCard";
import { IntelligenceNetworkPanel } from "@/components/monitor/IntelligenceNetworkPanel";
import { IntelligenceResults } from "@/components/monitor/IntelligenceResults";
import { MarketEvolution, type CustomerMarketEvolution } from "@/components/monitor/MarketEvolution";
import { MonitorCreation, type CreationDraft, type CreationScope } from "@/components/monitor/MonitorCreation";
import { MonitorDashboard } from "@/components/monitor/MonitorDashboard";
import type { CustomerEvolutionSummary } from "@/lib/monitor/historicalIntelligence";
import {
  EMPTY_SCORE_DISTRIBUTION,
  type CustomerIntelligenceResult,
  type ExactScoreTier,
  type IntelligenceLevel,
  type IntelligenceResultCategory,
  type IntelligenceResultSort,
  type IntelligenceResultSource,
  type IntelligenceScoreDistribution,
} from "@/lib/monitor/intelligenceResult";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import {
  capabilityPresentation,
  describeResultsScope,
  explicitScopeReady,
  humanCategoryLabel,
  latestMonitorJob,
  monitorScopeText,
  scopeTextsDiffer,
  selectionMixesAcquisition,
  summarizeMarketIntelligence,
  type CreationStep,
  type CustomerIntelligenceCatalog,
} from "@/lib/monitor/monitorDashboard";
import {
  monitorResultsSearchParams,
  presentElapsed,
  retailerName,
  selectResultsExecution,
} from "@/lib/monitor/monitorWorkspaceModel";
import type { MonitorCustomerCategory, MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import type { MonitorConfiguration, MonitorJobStatus } from "@/services/monitor/monitorTypes";

type Section = "monitors" | "results" | "history" | "active";
type Panel = "dashboard" | "create" | "network" | "request";

type CustomerMonitorConfiguration = Omit<MonitorConfiguration, "criterion">;

type MonitorSummary = {
  id: string;
  name: string;
  configuration: CustomerMonitorConfiguration;
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  lastSuccessfulJobId: string | null;
  updatedAt: string;
  detectedOpportunities?: number | null;
};

type JobSummary = {
  id: string;
  monitorId: string;
  status: MonitorJobStatus;
  configurationSnapshot: CustomerMonitorConfiguration;
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  progress: MonitorProgressView;
  createdAt: string;
  completedAt: string | null;
  detectedOpportunities?: number | null;
};

const primaryClass =
  "inline-flex h-11 items-center justify-center rounded-full bg-[var(--athena-orange)] px-5 text-sm font-semibold text-white disabled:opacity-40";
const secondaryClass =
  "inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-white/80 disabled:opacity-40";

function emptyScope(mode: CreationScope["mode"] = "categories"): CreationScope {
  return { mode, categories: [], selectedKeys: [], status: "idle" };
}

function emptyDraft(): CreationDraft {
  return {
    id: null,
    name: "",
    industryId: "",
    capabilityId: "",
    classified: true,
    sourceIds: [],
    scopes: {},
  };
}

function statusLabel(copy: TenantMessages["monitor"], status: string): string {
  return copy.jobStatus[status as keyof typeof copy.jobStatus] ?? status;
}

function sourceStatusLabel(copy: TenantMessages["monitor"], status: string): string {
  return copy.sourceStatus[status as keyof typeof copy.sourceStatus] ?? status;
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
        return [{ id: row.id, name: row.name }];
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
}: {
  messages: TenantMessages;
  locale: string;
}) {
  const copy = messages.monitor;
  const [section, setSection] = useState<Section>("monitors");
  const [panel, setPanel] = useState<Panel>("dashboard");
  const [step, setStep] = useState<CreationStep>("industry");
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [catalog, setCatalog] = useState<CustomerIntelligenceCatalog | null>(null);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [draft, setDraft] = useState<CreationDraft>(emptyDraft);
  const [selectedMonitorId, setSelectedMonitorId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [comparisonSelection, setComparisonSelection] = useState<string[]>([]);
  const [categoryQuery, setCategoryQuery] = useState("");
  const [results, setResults] = useState<CustomerIntelligenceResult[]>([]);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [evolutionSummary, setEvolutionSummary] = useState<CustomerEvolutionSummary | null>(null);
  const [marketEvolution, setMarketEvolution] = useState<CustomerMarketEvolution | null>(null);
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
  const [filterSources, setFilterSources] = useState<IntelligenceResultSource[]>([]);
  const [filterCategories, setFilterCategories] = useState<IntelligenceResultCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [companionConnected, setCompanionConnected] = useState(false);
  const [pairingCredentialId, setPairingCredentialId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const resultsRequest = useRef(0);

  const activeJobs = useMemo(
    () => jobs.filter((job) => job.status === "queued" || job.status === "processing"),
    [jobs],
  );
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const resultsScope = useMemo(
    () =>
      describeResultsScope({
        selectedJob: selectedJob
          ? {
              id: selectedJob.id,
              monitorId: selectedJob.monitorId,
              createdAt: selectedJob.createdAt,
              configurationSnapshot: { name: selectedJob.configurationSnapshot.name },
              progress: {
                wholeCatalog: selectedJob.progress.wholeCatalog,
                categories: selectedJob.progress.categories,
                sources: selectedJob.progress.sources,
              },
            }
          : null,
        jobs,
      }),
    [selectedJob, jobs],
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
        setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
        return;
      }
      setMonitors((payload.monitors as MonitorSummary[]) ?? []);
    } finally {
      setLoaded(true);
    }
  }

  async function loadJobs(monitorId: string | null) {
    const path = monitorId ? `/api/monitor/${monitorId}/jobs` : "/api/monitor/jobs";
    const response = await fetch(path, { cache: "no-store" });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true) return;
    setJobs((payload.jobs as JobSummary[]) ?? []);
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
    void loadMonitors();
    void loadJobs(null);
    void loadCatalog();
    // Initial workspace load. Later actions refresh explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onCompanion(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; type?: string; connected?: boolean } | null;
      if (!data || data.source !== "athena-monitor-companion") return;
      if (data.type === "status" || data.type === "paired") setCompanionConnected(data.connected !== false);
    }
    window.addEventListener("message", onCompanion);
    window.postMessage({ source: "athena-monitor-companion", type: "status", language: locale }, window.location.origin);
    return () => window.removeEventListener("message", onCompanion);
  }, []);

  useEffect(() => {
    if (activeJobs.length === 0) return;
    let stopped = false;
    const poll = async () => {
      const response = await fetch("/api/monitor/jobs", { cache: "no-store" });
      const payload = await readPayload(response);
      if (stopped || !response.ok || payload.ok !== true) return;
      const next = (payload.jobs as JobSummary[]) ?? [];
      setJobs(next);
      if (next.every((job) => job.status !== "queued" && job.status !== "processing")) {
        stopped = true;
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
    if (!catalog || panel !== "create" || draft.id) return;
    const industryId = draft.industryId || (catalog.industries.length === 1 ? catalog.industries[0]!.id : "");
    const capabilities = catalog.capabilities.filter(
      (capability) =>
        capability.availability === "available" &&
        (industryId === "" || capability.industryIds.includes(industryId)),
    );
    const capabilityId = draft.capabilityId || (capabilities.length === 1 ? capabilities[0]!.id : "");
    if (industryId === draft.industryId && capabilityId === draft.capabilityId) return;
    setDraft((current) =>
      current.id ? current : { ...current, industryId, capabilityId, classified: true },
    );
  }, [catalog, panel, draft.id, draft.industryId, draft.capabilityId]);

  function updateScope(sourceId: string, patch: Partial<CreationScope>) {
    setDraft((current) => ({
      ...current,
      scopes: {
        ...current.scopes,
        [sourceId]: { ...(current.scopes[sourceId] ?? emptyScope()), ...patch },
      },
    }));
  }

  async function discoverCategories(sourceId: string) {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    if (!source) return;
    updateScope(sourceId, { status: "loading" });
    const browser = source.requiredCustomerAcquisitionInteraction.id === "browser_companion";
    const response = browser
      ? await fetch(`/api/monitor/companion/categories?sourceId=${encodeURIComponent(sourceId)}`, {
          cache: "no-store",
        })
      : await fetch("/api/monitor/websites", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ websiteUrl: source.canonicalWebsite, refresh: true }),
        });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true) {
      updateScope(sourceId, { status: "unavailable" });
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    if (!browser) {
      const website = payload.website as { state?: string; categories?: MonitorCustomerCategory[] };
      if (website.state === "temporary_error" || website.state === "unsupported") {
        updateScope(sourceId, { status: "unavailable", categories: website.categories ?? [] });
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
            },
          },
        };
      });
      return;
    }
    const categories = (payload.categories as MonitorCustomerCategory[]) ?? [];
    setDraft((current) => {
      const previous = current.scopes[sourceId] ?? emptyScope("categories");
      const keys = new Set(categories.map((category) => category.categoryKey));
      return {
        ...current,
        scopes: {
          ...current.scopes,
          [sourceId]: {
            ...previous,
            mode: "categories",
            categories,
            selectedKeys: previous.selectedKeys.filter((key) => keys.has(key)),
            status: "ready",
          },
        },
      };
    });
  }

  async function connectCompanion() {
    const response = await fetch("/api/monitor/companion/credentials", { method: "POST" });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true || typeof payload.token !== "string") {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    setPairingCredentialId(typeof payload.credentialId === "string" ? payload.credentialId : null);
    window.postMessage(
      {
        source: "athena-monitor-companion",
        type: "pair",
        token: payload.token,
        athenaOrigin: window.location.origin,
        language: locale,
      },
      window.location.origin,
    );
  }

  function disconnectCompanion() {
    if (pairingCredentialId) {
      void fetch("/api/monitor/companion/credentials/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credentialId: pairingCredentialId }),
      });
    }
    setPairingCredentialId(null);
    setCompanionConnected(false);
    window.postMessage({ source: "athena-monitor-companion", type: "revoke" }, window.location.origin);
  }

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
    const configuration = guidedConfiguration();
    if (!configuration) {
      setError(mixed ? copy.intelligence.errors.mixed : copy.errors.emptyCategories);
      return;
    }
    setSaving(true);
    setError(null);
    const response = await fetch(draft.id ? `/api/monitor/${draft.id}` : "/api/monitor", {
      method: draft.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ configuration }),
    });
    const payload = await readPayload(response);
    setSaving(false);
    if (!response.ok || payload.ok !== true) {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    const monitor = payload.monitor as MonitorSummary;
    setSelectedMonitorId(monitor.id);
    setPanel("dashboard");
    setDraft(emptyDraft());
    await loadMonitors();
  }

  async function runMonitor(monitorId: string) {
    const monitor = monitors.find((item) => item.id === monitorId);
    const browser = monitor?.configuration.sources.some((source) => {
      const listed = catalog?.sources.find((item) => item.id === source.sourceId);
      return listed?.requiredCustomerAcquisitionInteraction.id === "browser_companion";
    });
    const response = await fetch(`/api/monitor/${monitorId}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceFresh: false }),
    });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true) {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    setError(null);
    setNotice(browser && !companionConnected ? copy.intelligence.errors.companionRequired : null);
    setSelectedMonitorId(monitorId);
    setSection("active");
    setPanel("dashboard");
    await loadJobs(null);
    await loadMonitors();
  }

  function rememberJob(job: JobSummary) {
    setJobs((current) => {
      const index = current.findIndex((item) => item.id === job.id);
      if (index === -1) return [job, ...current];
      const next = current.slice();
      next[index] = job;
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
    setSection("history");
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
    const applied = {
      sort,
      level,
      website: websiteFilter,
      category: categoryFilter,
      maxPrice,
      change: changeFilter,
      score: exactScore,
      ...overrides,
    };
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
        return;
      }
      if (typeof payload.networkRequests === "number" && payload.networkRequests !== 0) {
        setError(copy.errors.generic);
        return;
      }
      const job = payload.job as JobSummary | undefined;
      if (job?.id) rememberJob(job);
      setError(null);
      setSelectedJobId(jobId);
      setResults((payload.results as CustomerIntelligenceResult[]) ?? []);
      setEvolutionSummary((payload.evolution as CustomerEvolutionSummary | null) ?? null);
      setPage(Number(payload.page ?? 1));
      setPageCount(Number(payload.pageCount ?? 1));
      setResultTotal(Number(payload.total ?? 0));
      setDistribution(readDistribution(payload.distribution));
      const facets = readFacets(payload.facets);
      setFilterSources(facets.sources);
      setFilterCategories(facets.categories);
      setSection("results");
    } finally {
      if (requestId === resultsRequest.current) setResultsLoading(false);
    }
  }

  async function openExecutionResults(jobId: string) {
    const requestId = ++resultsRequest.current;
    const known = jobs.find((job) => job.id === jobId) ?? (await fetchJobSummary(jobId, requestId));
    if (requestId !== resultsRequest.current || !known) return;
    await loadResults(known.id, 1, requestId);
  }

  async function openResultsIntent(
    intent: "selected" | "latest" | "historical",
    historicalJobId?: string,
  ) {
    const anchorId = intent === "historical" ? historicalJobId ?? null : selectedJobId;
    const anchor = anchorId ? jobs.find((job) => job.id === anchorId) ?? null : null;
    const monitorId = anchor?.monitorId ?? selectedMonitorId;
    const monitor = monitorId ? monitors.find((item) => item.id === monitorId) ?? null : null;
    const jobId = selectResultsExecution({
      intent,
      selectedJobId,
      historicalJobId: historicalJobId ?? null,
      lastSuccessfulJobId: monitor?.lastSuccessfulJobId ?? null,
    });
    if (!jobId) {
      setSection("results");
      return;
    }
    await openExecutionResults(jobId);
  }

  async function viewMonitor(monitorId: string) {
    setSelectedMonitorId(monitorId);
    const latest = latestMonitorJob(jobs, monitorId);
    if (!latest) {
      setSelectedJobId(null);
      setResults([]);
      setSection("results");
      return;
    }
    await openExecutionResults(latest.id);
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
    const response = await fetch(`/api/monitor/jobs/${jobId}/cancel`, { method: "POST" });
    const payload = await readPayload(response);
    if (!response.ok || payload.ok !== true) {
      setError(errorLabel(copy, String((payload.error as { code?: string } | undefined)?.code ?? "")));
      return;
    }
    await loadJobs(null);
  }

  function beginCreate() {
    setError(null);
    setNotice(null);
    setDraft(emptyDraft());
    setStep("industry");
    setPanel("create");
    setSection("monitors");
  }

  function editMonitor(monitorId: string) {
    const monitor = monitors.find((item) => item.id === monitorId);
    if (!monitor || !catalog) return;
    const compatible = monitor.intelligence?.compatible === true;
    const industryId =
      catalog.sources.find((source) => source.id === monitor.configuration.sources[0]?.sourceId)?.industryId ??
      catalog.industries[0]?.id ??
      "";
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
      industryId,
      capabilityId: compatible ? (monitor.intelligence?.capabilityId ?? "") : "",
      classified: compatible,
      sourceIds: monitor.configuration.sources.map((source) => source.sourceId),
      scopes,
    });
    setStep("review");
    setPanel("create");
    setSection("monitors");
    setError(null);
  }

  function toggleSource(sourceId: string) {
    const source = catalog?.sources.find((item) => item.id === sourceId);
    if (!source || !catalog) return;
    if (draft.sourceIds.includes(sourceId)) {
      setNotice(null);
      setDraft((current) => ({
        ...current,
        sourceIds: current.sourceIds.filter((id) => id !== sourceId),
      }));
      return;
    }
    const selected = catalog.sources.filter((item) => draft.sourceIds.includes(item.id));
    if (
      selectionMixesAcquisition([
        ...selected.map((item) => ({ interactionId: item.requiredCustomerAcquisitionInteraction.id })),
        { interactionId: source.requiredCustomerAcquisitionInteraction.id },
      ])
    ) {
      setNotice(copy.intelligence.mixed);
      return;
    }
    setNotice(null);
    setDraft((current) => ({
      ...current,
      sourceIds: [...current.sourceIds, sourceId],
      scopes: {
        ...current.scopes,
        [sourceId]:
          current.scopes[sourceId] ??
          emptyScope("categories"),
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
      if (!available) {
        setError(copy.intelligence.errors.unavailableCapability);
        return;
      }
      setStep("sources");
      return;
    }
    if (step === "sources") {
      if (draft.sourceIds.length === 0) {
        setError(copy.intelligence.errors.unsupportedSource);
        return;
      }
      if (mixed) {
        setNotice(copy.intelligence.mixed);
        return;
      }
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
    const latest = latestMonitorJob(jobs, monitor.id);
    const configuredScope = monitorScopeText({
      sources: monitor.configuration.sources,
      wholeCatalog: copy.fields.wholeCatalog,
    });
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
      lastAnalysis: latest ? new Date(latest.completedAt ?? latest.createdAt).toLocaleString(locale) : null,
      modelsAnalyzed: latest ? latest.progress.familiesAnalyzed : null,
      detectedOpportunities: monitor.detectedOpportunities ?? null,
    };
  });
  const partial = selectedJob != null && !selectedJob.progress.catalogComplete && selectedJob.progress.terminal;

  return (
    <div data-monitor-workspace data-monitor-layout="responsive" className="min-w-0">
      <div role="tablist" aria-label={copy.title} className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ["monitors", copy.tabs.monitors],
            ["results", copy.tabs.results],
            ["history", copy.tabs.history],
            ["active", copy.tabs.active],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            className={section === key ? primaryClass : secondaryClass}
            onClick={() => {
              if (key === "results") {
                void openResultsIntent("selected");
                return;
              }
              setSection(key);
            }}
          >
            {label}
          </button>
        ))}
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

      {section === "monitors" && panel === "dashboard" ? (
        <MonitorDashboard
          copy={copy}
          loaded={loaded}
          metrics={metrics}
          cards={cards}
          onCreate={beginCreate}
          onOpenNetwork={() => {
            setPanel("network");
            setSection("monitors");
          }}
          onRequestSource={() => {
            setPanel("request");
            setSection("monitors");
          }}
          onView={(monitorId) => void viewMonitor(monitorId)}
          onRun={(monitorId) => void runMonitor(monitorId)}
          onEdit={editMonitor}
        />
      ) : null}

      {section === "monitors" && panel === "create" && catalog ? (
        <MonitorCreation
          copy={copy}
          locale={locale}
          catalog={catalog}
          step={step}
          draft={draft}
          mixed={mixed}
          saving={saving}
          companionConnected={companionConnected}
          categoryQuery={categoryQuery}
          onCategoryQuery={setCategoryQuery}
          onIndustry={(industryId) => setDraft((current) => ({ ...current, industryId }))}
          onCapability={(capabilityId) =>
            setDraft((current) => ({ ...current, capabilityId, classified: current.id ? current.classified : true }))
          }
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
            const order: CreationStep[] = ["industry", "capability", "sources", "scope", "review"];
            const index = order.indexOf(step);
            if (index > 0) setStep(order[index - 1]!);
          }}
          onActivate={() => void save()}
          onCancel={() => {
            setPanel("dashboard");
            setDraft(emptyDraft());
          }}
          onConnectCompanion={() => void connectCompanion()}
          onDisconnectCompanion={disconnectCompanion}
          onDiscoverCategories={(sourceId) => void discoverCategories(sourceId)}
        />
      ) : null}
      {section === "monitors" && panel === "create" && !catalog ? (
        <div className="space-y-3">
          <p className="text-sm text-white/55">
            {catalogLoaded ? copy.errors.generic : copy.intelligence.loading}
          </p>
          {catalogLoaded ? (
            <button type="button" className={secondaryClass} onClick={() => setPanel("dashboard")}>
              {copy.intelligence.close}
            </button>
          ) : null}
        </div>
      ) : null}
      {section === "monitors" && (panel === "network" || panel === "request") && catalog ? (
        <IntelligenceNetworkPanel
          copy={copy}
          catalog={catalog}
          showRequest={panel === "request"}
          onRequestSource={() => setPanel("request")}
          onClose={() => setPanel("dashboard")}
          onBackToNetwork={() => setPanel("network")}
        />
      ) : null}

      {section === "active" ? (
        <section className="space-y-4">
          <p className="text-sm text-white/55">
            {activeJobs.some((job) => job.progress.acquisitionMode === "BROWSER_COMPANION")
              ? copy.states.companionKeepOpen
              : copy.states.continuesInBackground}
          </p>
          {activeJobs.length === 0 ? (
            <div className="rounded-[24px] border border-white/10 p-6">
              <h2 className="text-lg font-semibold">{copy.states.emptyActiveTitle}</h2>
              <p className="mt-2 text-sm text-white/55">{copy.states.emptyActiveBody}</p>
            </div>
          ) : (
            activeJobs.map((job) => <ProgressCard key={job.id} copy={copy} progress={job.progress} onCancel={() => void cancelActive(job.id)} />)
          )}
        </section>
      ) : null}

      {section === "history" ? (
        <section>
          {marketEvolution ? (
            <MarketEvolution
              copy={copy}
              locale={locale}
              evolution={marketEvolution}
              event={evolutionEvent}
              score={evolutionScore}
              page={evolutionPage}
              pageCount={evolutionPageCount}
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
          {jobs.length === 0 ? (
            <div className="rounded-[24px] border border-white/10 p-6">
              <h2 className="text-lg font-semibold">{copy.states.emptyHistoryTitle}</h2>
              <p className="mt-2 text-sm text-white/55">{copy.states.emptyHistoryBody}</p>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={secondaryClass}
                  disabled={comparisonSelection.length !== 2}
                  onClick={() => void loadEvolution(1)}
                >
                  {copy.history.viewEvolution}
                </button>
                <button
                  type="button"
                  className={secondaryClass}
                  disabled={comparisonSelection.length === 0 && !marketEvolution}
                  onClick={() => {
                    setComparisonSelection([]);
                    setMarketEvolution(null);
                    setEvolutionEvent("");
                    setEvolutionScore("");
                    setChangeFilter("");
                  }}
                >
                  {copy.history.clearComparison}
                </button>
              </div>
              <ul className="space-y-3">
                {jobs.map((job) => {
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
                      latest={monitors.find((monitor) => monitor.id === job.monitorId)?.lastSuccessfulJobId === job.id}
                      selected={comparisonSelection.includes(job.id)}
                      designation={designation}
                      onOpen={() => void openResultsIntent("historical", job.id)}
                      onSelect={() => toggleComparison(job.id)}
                    />
                  );
                })}
              </ul>
            </>
          )}
        </section>
      ) : null}

      {section === "results" ? (
        <section>
          {partial ? <p className="mb-4 text-sm text-amber-100">{copy.states.partialBanner} {copy.states.notCompleteCatalog}</p> : null}
          {selectedJob?.progress.sources.some((source) => source.status === "blocked" || source.status === "failed") ? (
            <p className="mb-4 text-sm text-white/70">{copy.states.blockedBanner}</p>
          ) : null}
          {evolutionSummary && !evolutionSummary.comprehensive ? (
            <p className="mb-4 text-sm text-amber-100" data-results-evolution-limit>
              {copy.evolution.notComprehensive} {copy.evolution.coverageLimitation}
            </p>
          ) : null}
          {comparisonSelection.length === 2 ? (
            <div className="mb-4">
              <button type="button" className={secondaryClass} onClick={() => void loadEvolution(1)}>
                {copy.history.viewEvolution}
              </button>
            </div>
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
          />
        </section>
      ) : null}
    </div>
  );
}

function ProgressCard({
  copy,
  progress,
  onCancel,
}: {
  copy: TenantMessages["monitor"];
  progress: MonitorProgressView;
  onCancel: () => void;
}) {
  const elapsed = presentElapsed(progress.elapsedSeconds);
  return (
    <article className="rounded-[24px] border border-white/10 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{statusLabel(copy, progress.status)}</h2>
        {!progress.terminal ? (
          <button type="button" className={secondaryClass} onClick={onCancel}>
            {copy.actions.cancel}
          </button>
        ) : null}
      </div>
      {!progress.catalogComplete && progress.terminal ? (
        <p className="mt-2 text-sm text-amber-100">
          {progress.coverageClass === "interrupted"
            ? copy.states.interruptedCollection
            : progress.coverageClass === "partial_sample"
              ? copy.states.partialSample
              : copy.states.notCompleteCatalog}
        </p>
      ) : null}
      <p className="mt-3 text-sm leading-6 text-white/80">
        {progress.acquisitionMode === "BROWSER_COMPANION"
          ? progress.companionPhase === "collecting"
            ? copy.states.companionCollecting
            : progress.status === "completed"
              ? copy.states.companionReady
              : progress.coverageClass === "partial_sample" || progress.status === "partial"
                ? copy.states.companionPartialReady
                : progress.coverageClass === "interrupted" || progress.status === "failed" || progress.status === "blocked"
                  ? copy.states.companionInterruptedGuide
                  : copy.states.companionHowTo
          : copy.states.continuesInBackground}
      </p>
      <p className="mt-2 text-sm text-white/70">
        {copy.progress.acquisition}: {progress.acquisitionMode === "BROWSER_COMPANION" ? copy.intelligence.browserAssisted : copy.intelligence.automatic}
        {progress.companionPhase === "awaiting" ? ` · ${copy.states.companionAwaiting}` : ""}
        {progress.companionPhase === "collecting" ? ` · ${copy.states.companionCollecting}` : ""}
        {progress.coverageClass === "completed_category" ? ` · ${copy.states.completedCategory}` : ""}
      </p>
      <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-white/45">{copy.progress.currentSource}</dt><dd>{progress.currentRetailer ?? "—"}</dd></div>
        <div><dt className="text-white/45">{copy.progress.phase}</dt><dd>{progress.phase === "discover" ? copy.progress.discover : progress.phase === "extract" ? copy.progress.extract : copy.progress.waiting}</dd></div>
        <div><dt className="text-white/45">{copy.progress.categories}</dt><dd>{progress.wholeCatalog ? copy.progress.wholeCatalog : progress.categories.join(", ") || "—"}</dd></div>
        <div><dt className="text-white/45">{copy.progress.familiesDiscovered}</dt><dd>{progress.familiesDiscovered}</dd></div>
        <div><dt className="text-white/45">{copy.progress.familiesAnalyzed}</dt><dd>{progress.familiesAnalyzed}</dd></div>
        <div><dt className="text-white/45">{copy.progress.failed}</dt><dd>{progress.familiesFailed}</dd></div>
        <div>
          <dt className="text-white/45">{copy.progress.elapsed}</dt>
          <dd>{elapsed ? interpolateTenantMessage(copy.progress.elapsedValue, { minutes: String(elapsed.minutes), seconds: String(elapsed.remainder) }) : "—"}</dd>
        </div>
      </dl>
      <h3 className="mt-4 text-sm font-medium">{copy.progress.sourceStatus}</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {progress.sources.map((source) => (
          <li key={source.sourceId}>
            {source.retailer}: {sourceStatusLabel(copy, source.status)}
          </li>
        ))}
      </ul>
    </article>
  );
}
