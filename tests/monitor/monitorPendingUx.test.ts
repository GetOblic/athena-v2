import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MonitorContextHeader } from "../../components/monitor/MonitorContextHeader";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { IntelligenceLoadingPanel } from "../../components/monitor/MonitorPendingNotice";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import {
  analysisStartingVisible,
  cancellationPendingVisible,
  claimExclusiveAction,
  intelligenceFrame,
  releaseExclusiveAction,
} from "../../lib/monitor/monitorPendingUx";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";

const ROOT = process.cwd();

const COPY_KEYS = [
  "startingAnalysis",
  "startingAnalysisSupport",
  "cancellingAnalysis",
  "cancellingAnalysisSupport",
  "loadingIntelligenceHeading",
  "loadingIntelligenceSupport",
] as const;

const EN_COPY = {
  startingAnalysis: "Starting analysis...",
  startingAnalysisSupport: "Athena is preparing your analysis. The progress window will open shortly.",
  cancellingAnalysis: "Cancelling analysis...",
  cancellingAnalysisSupport: "Athena is safely stopping the current collection. Your previous intelligence remains available.",
  loadingIntelligenceHeading: "Loading your intelligence...",
  loadingIntelligenceSupport: "Retrieving your market intelligence and detected opportunities.",
} as const;

function progress(patch: Partial<MonitorProgressView> = {}): MonitorProgressView {
  return {
    jobId: "job-1",
    monitorId: "monitor-1",
    status: "processing",
    terminal: false,
    catalogComplete: false,
    elapsedSeconds: 12,
    currentSourceId: "cache",
    currentRetailer: "Cache Cache",
    phase: "extract",
    categories: ["Robes"],
    wholeCatalog: false,
    familiesDiscovered: 0,
    familiesAnalyzed: 48,
    familiesMatching: 0,
    familiesExtracted: 48,
    familiesReused: 0,
    familiesFailed: 0,
    acquisitionMode: "BROWSER_COMPANION",
    coverageClass: null,
    companionPhase: "collecting",
    sources: [
      {
        sourceId: "cache",
        retailer: "Cache Cache",
        status: "extracting",
        familiesDiscovered: 48,
        familiesAnalyzed: 48,
        familiesMatching: 0,
        familiesExtracted: 48,
        familiesReused: 0,
        familiesFailed: 0,
      },
      {
        sourceId: "unreached",
        retailer: "Unreached",
        status: "pending",
        familiesDiscovered: 0,
        familiesAnalyzed: 0,
        familiesMatching: 0,
        familiesExtracted: 0,
        familiesReused: 0,
        familiesFailed: 0,
      },
    ],
    ...patch,
  };
}

function taskElement(pending: boolean, patch: Partial<MonitorProgressView> = {}) {
  return createElement(FloatingIntelligenceTasks, {
    copy: en.monitor,
    companionConnected: true,
    cancellationPendingIds: pending ? ["job-1"] : [],
    onCancel: () => undefined,
    onConnect: () => undefined,
    onView: () => undefined,
    onDismiss: () => undefined,
    tasks: [
      {
        id: "job-1",
        monitorId: "monitor-1",
        monitorName: "Cache Cache",
        capability: "Bestseller Intelligence",
        retailer: "Cache Cache",
        active: patch.terminal !== true,
        cancellationRequested: false,
        progress: progress(patch),
        sources: [
          { sourceId: "cache", websiteUrl: "https://cache.example", selection: { mode: "categories", categoryUrls: ["https://cache.example/robes"] } },
          { sourceId: "unreached", websiteUrl: "https://other.example", selection: { mode: "categories", categoryUrls: ["https://other.example/jeans"] } },
        ],
      },
    ],
  });
}

const resultsBase = {
  copy: en.monitor,
  locale: "en",
  loading: false,
  results: [] as CustomerIntelligenceResult[],
  total: 0,
  page: 1,
  pageCount: 1,
  level: "all" as const,
  sort: "score" as const,
  website: "",
  category: "",
  maxPrice: "",
  change: "",
  exactScore: null,
  distribution: { exceptional: 1, strong: 2, emerging: 1 },
  filterSources: [],
  filterCategories: [],
  scope: {
    monitorName: "Cache Cache",
    execution: "latest" as const,
    retailers: ["Cache Cache"],
    categories: ["Robes"],
    wholeCatalog: false,
    executedAt: "2026-12-06T10:00:00.000Z",
  },
  onLevel: () => undefined,
  onSort: () => undefined,
  onWebsite: () => undefined,
  onCategory: () => undefined,
  onMaxPrice: () => undefined,
  onChange: () => undefined,
  onExactScore: () => undefined,
  onApply: () => undefined,
  onReset: () => undefined,
  onPage: () => undefined,
};

const preservedResult: CustomerIntelligenceResult = {
  observationId: "obs-1",
  sourceId: "cache",
  retailer: "Cache Cache",
  productName: "Preserved dress",
  category: "Robes",
  priceAmount: "40.00",
  currency: "EUR",
  observedAt: "2026-12-06T10:00:00.000Z",
  productUrl: null,
  imageUrl: null,
  score: {
    scoreType: "BESTSELLER_SCORE",
    methodologyVersion: 1,
    score: 4,
    maximumScore: 5,
    classificationKey: "strong",
    derivation: "read_time_current_methodology",
  },
  changes: [],
};

describe("analysis starting feedback", () => {
  it("shows an immediate orange pending state and keeps the previous intelligence", () => {
    assert.equal(analysisStartingVisible({ launching: true, activeTaskVisible: false }), true);
    assert.equal(analysisStartingVisible({ launching: true, activeTaskVisible: true }), false);
    assert.equal(analysisStartingVisible({ launching: false, activeTaskVisible: false }), false);
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 1, modelsAnalyzed: 48, distinctSources: 2 },
        detectedOpportunities: 4,
        distribution: { exceptional: 1, strong: 2, emerging: 1 },
        cards: [
          {
            id: "cache",
            name: "Cache Cache",
            capability: "Bestseller Intelligence",
            retailers: "Cache Cache",
            scope: "Robes",
            status: "Completed",
            statusCode: "completed",
            lastAnalysis: "6 Dec 2026",
            modelsAnalyzed: 48,
            detectedOpportunities: 4,
            scoreDistribution: { exceptional: 1, strong: 2, emerging: 1 },
          },
        ],
        launchingMonitorId: "cache",
        startingMonitorId: "cache",
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /data-analysis-starting/);
    assert.match(html, /data-analysis-starting-indicator/);
    assert.match(html, /animate-spin/);
    assert.match(html, /motion-reduce:animate-none/);
    assert.match(html, /#ff6600/);
    assert.match(html, /role="status"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /Starting analysis\.\.\./);
    assert.match(html, /The progress window will open shortly/);
    assert.match(html, /data-run-state="starting"/);
    assert.match(html, /disabled=""/);
    assert.match(html, /data-detected-opportunities="4"/);
    assert.match(html, />48</);
    assert.match(html, />4</);
    assert.doesNotMatch(html, /data-detected-opportunities=""/);
    const header = renderToStaticMarkup(
      createElement(MonitorContextHeader, {
        copy: en.monitor,
        section: "latest",
        name: "Cache Cache",
        retailers: "Cache Cache",
        capability: "Bestseller Intelligence",
        configuredScope: "Robes",
        analyzedScope: null,
        lastAnalysis: "6 Dec 2026",
        status: "Completed",
        launching: true,
        starting: true,
        onBack: () => undefined,
        onSection: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(header, /data-analysis-starting/);
    assert.match(header, /Starting analysis\.\.\./);
    assert.match(header, /The progress window will open shortly/);
    assert.match(header, /data-run-state="starting"/);
    assert.match(header, /disabled=""/);
    assert.match(header, /6 Dec 2026/);
    assert.match(header, /Completed/);
    const idle = renderToStaticMarkup(
      createElement(MonitorContextHeader, {
        copy: en.monitor,
        section: "latest",
        name: "Cache Cache",
        retailers: "Cache Cache",
        capability: "Bestseller Intelligence",
        configuredScope: "Robes",
        analyzedScope: null,
        lastAnalysis: "6 Dec 2026",
        status: "Completed",
        onBack: () => undefined,
        onSection: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.doesNotMatch(idle, /data-analysis-starting/);
    assert.match(idle, /Run intelligence analysis/);
  });

  it("rejects a second launch or cancellation until the first is released", () => {
    const launches = new Set<string>();
    const cancellations = new Set<string>();
    assert.equal(claimExclusiveAction(launches, "monitor-1"), true);
    assert.equal(claimExclusiveAction(launches, "monitor-1"), false);
    assert.equal(claimExclusiveAction(launches, "monitor-2"), true);
    releaseExclusiveAction(launches, "monitor-1");
    assert.equal(claimExclusiveAction(launches, "monitor-1"), true);
    assert.equal(claimExclusiveAction(cancellations, "job-1"), true);
    assert.equal(claimExclusiveAction(cancellations, "job-1"), false);
    releaseExclusiveAction(cancellations, "job-1");
    assert.equal(claimExclusiveAction(cancellations, "job-1"), true);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /claimExclusiveAction\(launchInFlight\.current, monitorId\)/);
    assert.match(workspace, /releaseExclusiveAction\(launchInFlight\.current, monitorId\)/);
    assert.match(workspace, /claimExclusiveAction\(cancelInFlight\.current, jobId\)/);
    assert.match(workspace, /releaseExclusiveAction\(cancelInFlight\.current, jobId\)/);
  });
});

describe("cancellation pending feedback", () => {
  it("shows immediate cancellation feedback without changing retailer outcomes", () => {
    const html = renderToStaticMarkup(taskElement(true));
    assert.equal(cancellationPendingVisible({ pending: true, phase: "browser_collecting" }), true);
    assert.match(html, /data-cancellation-pending="true"/);
    assert.match(html, /data-task-phase="browser_collecting"/);
    assert.match(html, /data-cancellation-indicator/);
    assert.match(html, /animate-spin/);
    assert.match(html, /motion-reduce:animate-none/);
    assert.match(html, /Cancelling analysis\.\.\./);
    assert.match(html, /safely stopping the current collection/);
    assert.match(html, /data-cancel-state="pending"/);
    assert.match(html, /disabled=""/);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /role="status"/);
    assert.match(html, /data-retailer-state="collecting"/);
    assert.doesNotMatch(html, /data-retailer-state="cancelled"/);
    assert.doesNotMatch(html, /Collection cancelled/);
    assert.doesNotMatch(html, /Analysis cancelled/);
  });

  it("restores the cancel action when the pending flag is cleared", () => {
    const html = renderToStaticMarkup(taskElement(false));
    assert.match(html, /data-cancellation-pending="false"/);
    assert.match(html, /data-cancel-state="ready"/);
    assert.match(html, /Cancel analysis/);
    assert.doesNotMatch(html, /Cancelling analysis/);
    assert.doesNotMatch(html, /disabled=""/);
    assert.match(html, /data-retailer-state="collecting"/);
  });

  it("keeps the authoritative terminal outcome when cancellation and completion overlap", () => {
    assert.equal(cancellationPendingVisible({ pending: true, phase: "cancelled" }), false);
    assert.equal(cancellationPendingVisible({ pending: true, phase: "completed" }), false);
    const cancelled = renderToStaticMarkup(
      taskElement(true, {
        status: "cancelled",
        terminal: true,
        coverageClass: "interrupted",
        companionPhase: null,
        currentSourceId: null,
        currentRetailer: null,
        sources: [
          {
            sourceId: "cache",
            retailer: "Cache Cache",
            status: "cancelled",
            familiesDiscovered: 48,
            familiesAnalyzed: 48,
            familiesMatching: 0,
            familiesExtracted: 48,
            familiesReused: 0,
            familiesFailed: 0,
          },
          {
            sourceId: "unreached",
            retailer: "Unreached",
            status: "cancelled",
            familiesDiscovered: 0,
            familiesAnalyzed: 0,
            familiesMatching: 0,
            familiesExtracted: 0,
            familiesReused: 0,
            familiesFailed: 0,
          },
        ],
      }),
    );
    assert.match(cancelled, /data-task-phase="cancelled"/);
    assert.match(cancelled, /data-cancellation-pending="false"/);
    assert.match(cancelled, /Analysis cancelled/);
    assert.match(cancelled, /data-retailer-state="cancelled"/);
    assert.match(cancelled, /Collection cancelled/);
    assert.match(cancelled, /data-retailer-state="not_reached"/);
    assert.match(cancelled, /Not reached/);
    assert.doesNotMatch(cancelled, /Cancelling analysis/);
    const completed = renderToStaticMarkup(
      taskElement(true, {
        status: "completed",
        terminal: true,
        catalogComplete: true,
        companionPhase: null,
        sources: [],
      }),
    );
    assert.match(completed, /data-task-phase="completed"/);
    assert.match(completed, /Completed analysis/);
    assert.doesNotMatch(completed, /Cancelling analysis/);
    assert.doesNotMatch(completed, /Analysis cancelled/);
  });
});

describe("intelligence loading feedback", () => {
  it("uses a prominent loading panel and does not invent an empty analysis", () => {
    assert.equal(
      intelligenceFrame({ requestedJobId: "historical-job", boundJobId: "latest-job", loading: false, failed: false }),
      "loading",
    );
    assert.equal(
      intelligenceFrame({ requestedJobId: "historical-job", boundJobId: "latest-job", loading: true, failed: false }),
      "loading",
    );
    assert.equal(
      intelligenceFrame({ requestedJobId: "historical-job", boundJobId: "historical-job", loading: true, failed: false }),
      "ready",
    );
    assert.equal(
      intelligenceFrame({ requestedJobId: null, boundJobId: null, loading: false, failed: false }),
      "unavailable",
    );
    assert.equal(
      intelligenceFrame({ requestedJobId: "historical-job", boundJobId: "latest-job", loading: false, failed: true }),
      "failed",
    );
    const loading = renderToStaticMarkup(createElement(IntelligenceResults, { ...resultsBase, loading: true, total: 0 }));
    assert.match(loading, /data-intelligence-loading/);
    assert.match(loading, /data-intelligence-loading-indicator/);
    assert.match(loading, /data-results-selection="loading"/);
    assert.match(loading, /animate-spin/);
    assert.match(loading, /motion-reduce:animate-none/);
    assert.match(loading, /#ff6600/);
    assert.match(loading, /Loading your intelligence\.\.\./);
    assert.match(loading, /Retrieving your market intelligence and detected opportunities/);
    assert.equal(loading.match(/data-intelligence-skeleton="distribution"/g)?.length, 3);
    assert.equal(loading.match(/data-intelligence-skeleton="opportunity"/g)?.length, 3);
    assert.match(loading, /sm:grid-cols-3/);
    assert.match(loading, /xl:grid-cols-3/);
    assert.doesNotMatch(loading, /Not analyzed yet/);
    assert.doesNotMatch(loading, /No qualifying opportunities/);
    assert.doesNotMatch(loading, /0 opportunities/);
    assert.doesNotMatch(loading, /data-intelligence-empty/);
    const unsettledSelection = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...resultsBase, loading: true, selection: "unanalyzed", total: 0 }),
    );
    assert.match(unsettledSelection, /data-intelligence-loading/);
    assert.doesNotMatch(unsettledSelection, /Not analyzed yet/);
    const panel = renderToStaticMarkup(createElement(IntelligenceLoadingPanel, { copy: en.monitor }));
    assert.match(panel, /data-monitor-loading|data-intelligence-loading/);
    assert.match(panel, /aria-busy="true"/);
    assert.match(panel, /role="status"/);
  });

  it("keeps valid intelligence visible and still shows a genuine empty or unanalyzed result", () => {
    const refreshing = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...resultsBase,
        loading: true,
        results: [preservedResult],
        total: 4,
        distribution: { exceptional: 1, strong: 2, emerging: 1 },
      }),
    );
    assert.match(refreshing, /Preserved dress/);
    assert.match(refreshing, /4 opportunities/);
    assert.doesNotMatch(refreshing, /data-intelligence-loading/);
    assert.doesNotMatch(refreshing, /0 opportunities/);
    assert.doesNotMatch(refreshing, /Not analyzed yet/);
    const empty = renderToStaticMarkup(createElement(IntelligenceResults, { ...resultsBase, loading: false, total: 0 }));
    assert.match(empty, /data-intelligence-empty/);
    assert.match(empty, /No qualifying opportunities/);
    assert.doesNotMatch(empty, /Insufficient acquisition evidence/);
    assert.doesNotMatch(empty, /data-intelligence-loading/);
    const unanalyzed = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...resultsBase, loading: false, selection: "unanalyzed" }),
    );
    assert.match(unanalyzed, /Not analyzed yet/);
    assert.match(unanalyzed, /data-results-selection="unanalyzed"/);
    assert.doesNotMatch(unanalyzed, /data-intelligence-loading/);
    assert.doesNotMatch(unanalyzed, /No qualifying opportunities/);
  });
});

describe("pending copy in six languages", () => {
  it("keeps the new customer copy in EN, FR, ES, IT, DE and PT", () => {
    const catalogs = [en, fr, es, itMessages, de, pt];
    assert.deepEqual(
      catalogs.map((messages) => messages.monitor.tasks.startingAnalysis),
      [
        EN_COPY.startingAnalysis,
        "Lancement de l'analyse...",
        "Iniciando el análisis...",
        "Avvio dell'analisi...",
        "Analyse wird gestartet...",
        "A iniciar a análise...",
      ],
    );
    for (const messages of catalogs) {
      for (const key of COPY_KEYS) {
        const value = messages.monitor.tasks[key];
        assert.equal(typeof value, "string");
        assert.ok(value.trim().length > 0, key);
        assert.equal(value.includes("{"), false, value);
      }
    }
    for (const messages of [fr, es, itMessages, de, pt]) {
      for (const key of COPY_KEYS) {
        assert.notEqual(messages.monitor.tasks[key], en.monitor.tasks[key], key);
      }
    }
    assert.equal(en.monitor.tasks.startingAnalysisSupport, EN_COPY.startingAnalysisSupport);
    assert.equal(en.monitor.tasks.cancellingAnalysis, EN_COPY.cancellingAnalysis);
    assert.equal(en.monitor.tasks.cancellingAnalysisSupport, EN_COPY.cancellingAnalysisSupport);
    assert.equal(en.monitor.tasks.loadingIntelligenceHeading, EN_COPY.loadingIntelligenceHeading);
    assert.equal(en.monitor.tasks.loadingIntelligenceSupport, EN_COPY.loadingIntelligenceSupport);
  });
});
