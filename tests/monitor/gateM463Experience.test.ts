import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { MonitorDashboard, type MonitorCardView } from "../../components/monitor/MonitorDashboard";
import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { browserAssistantBridgePresent, markBrowserAssistantPresence } from "../../lib/monitor/browserAssistantPresence";
import {
  mergeCreatedMonitor,
  overviewInventoryPhase,
  reconcileMonitorInventory,
  terminalWorkspaceRefresh,
  workspaceMonitorResolution,
} from "../../lib/monitor/monitorInventory";
import {
  classifyTerminalRetailer,
  retailerChecklist,
  retailerProgressSummary,
  selectLatestIntelligence,
} from "../../lib/monitor/monitorNavigation";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { en } from "../../lib/tenantI18n/messages/en";
import { obsoleteCollectionRelease, planServerContinuation, type CollectionOwnership } from "../../prototype/monitor/chrome-companion/src/collectionAdmission";
import { companionCopy, COMPANION_LANGUAGES } from "../../prototype/monitor/chrome-companion/src/copy";
import {
  commitTerminalSettlement,
  planCollectionSupervision,
  sessionFromResponse,
  type SupervisionRecord,
} from "../../prototype/monitor/chrome-companion/src/supervision";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";

const ROOT = join(import.meta.dirname, "../..");

function supervision(patch: Partial<SupervisionRecord> = {}): SupervisionRecord {
  return {
    jobId: "job-1",
    sourceId: "bonobo",
    monitorId: "monitor-1",
    monitorName: "Spring",
    tabId: 7,
    generation: 4,
    contract: null,
    startedAt: "2026-12-08T12:00:00.000Z",
    absoluteCapAt: null,
    lastProgressAt: "2026-12-08T12:05:00.000Z",
    phase: "collecting",
    finishAttempts: 0,
    ...patch,
  };
}

function ownership(patch: Partial<CollectionOwnership> = {}): CollectionOwnership {
  return {
    version: 1,
    requestId: "request-1",
    jobId: "job-1",
    sourceId: "bonobo",
    generation: 4,
    owner: "athena",
    phase: "running",
    tabId: 7,
    admittedAt: "2026-12-08T12:00:00.000Z",
    continuationAllowed: true,
    ...patch,
  };
}

function draft(scopes: CreationDraft["scopes"]): CreationDraft {
  return {
    id: null,
    name: "Spring intelligence",
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "companion",
    sourceIds: ["bonobo"],
    scopes,
  };
}

function creation(value: CreationDraft) {
  return renderToStaticMarkup(
    createElement(MonitorCreation, {
      copy: en.monitor,
      locale: "en",
      catalog: customerIntelligenceCatalog(),
      step: "scope",
      draft: value,
      mixed: false,
      saving: false,
      companionConnected: true,
      onIndustry: () => undefined,
      onCapability: () => undefined,
      onAnalysisMethod: () => undefined,
      onToggleSource: () => undefined,
      onScopeMode: () => undefined,
      onToggleCategory: () => undefined,
      onName: () => undefined,
      onContinue: () => undefined,
      onBack: () => undefined,
      onReviewStep: () => undefined,
      onActivate: () => undefined,
      onCancel: () => undefined,
      onConnectCompanion: () => undefined,
      onDisconnectCompanion: () => undefined,
      onDiscoverCategories: () => undefined,
    }),
  );
}

function progress(patch: Partial<MonitorProgressView>): MonitorProgressView {
  return {
    jobId: "job-1",
    monitorId: "monitor-1",
    status: "processing",
    terminal: false,
    catalogComplete: false,
    elapsedSeconds: 30,
    currentSourceId: "bonobo",
    currentRetailer: "Bonobo",
    phase: null,
    categories: ["Robes"],
    wholeCatalog: false,
    familiesDiscovered: 10,
    familiesAnalyzed: 4,
    familiesMatching: 1,
    familiesExtracted: 4,
    familiesReused: 0,
    familiesFailed: 0,
    acquisitionMode: "BROWSER_COMPANION",
    coverageClass: null,
    companionPhase: "collecting",
    sources: [
      {
        sourceId: "bonobo",
        retailer: "Bonobo",
        status: "extracting",
        familiesDiscovered: 10,
        familiesAnalyzed: 4,
        familiesMatching: 1,
        familiesExtracted: 4,
        familiesReused: 0,
        familiesFailed: 0,
      },
    ],
    ...patch,
  };
}

function renderTask(value: MonitorProgressView) {
  return renderToStaticMarkup(
    createElement(FloatingIntelligenceTasks, {
      copy: en.monitor,
      tasks: [
        {
          id: value.jobId,
          monitorId: value.monitorId,
          monitorName: "Spring",
          capability: "Bestseller Intelligence",
          retailer: value.currentRetailer ?? "Bonobo",
          active: !value.terminal,
          cancellationRequested: false,
          progress: value,
          sources: [
            {
              sourceId: "bonobo",
              websiteUrl: "https://www.bonoboplanet.com/",
              selection: { mode: "categories", categoryUrls: ["https://www.bonoboplanet.com/robes"] },
            },
          ],
        },
      ],
      companionConnected: true,
      companionLink: "connected",
      onCancel: () => undefined,
      onConnect: () => undefined,
      onView: () => undefined,
      onDismiss: () => undefined,
    }),
  );
}

const card: MonitorCardView = {
  id: "monitor-1",
  name: "Spring",
  capability: "Bestseller Intelligence",
  retailers: "Bonobo",
  scope: "Robes",
  status: "Ready",
  lastAnalysis: "Today",
  modelsAnalyzed: 12,
};

function dashboard(options: { loaded: boolean; cards: MonitorCardView[]; retrievalFailed?: boolean }) {
  return renderToStaticMarkup(
    createElement(MonitorDashboard, {
      copy: en.monitor,
      loaded: options.loaded,
      metrics: options.loaded ? { configuredMonitors: 1, modelsAnalyzed: 12, distinctSources: 1 } : null,
      cards: options.cards,
      retrievalFailed: options.retrievalFailed,
      onCreate: () => undefined,
      onOpenNetwork: () => undefined,
      onRequestSource: () => undefined,
      onView: () => undefined,
      onRun: () => undefined,
      onEdit: () => undefined,
    }),
  );
}

describe("gate M4.6.3 consolidated experience", () => {
  it("removes the legacy connection panel and uses the product name", () => {
    const html = creation(draft({ bonobo: { mode: "categories", categories: [], selectedKeys: [], status: "idle" } }));
    assert.doesNotMatch(html, /data-companion-scope-guide/);
    assert.doesNotMatch(html, /Disconnect/);
    assert.match(html, /data-scope-source="bonobo"/);
    assert.match(html, /data-discover-categories/);
    assert.equal(en.monitor.intelligence.companionName, "Athena Browser Assistant");
    assert.equal(en.monitor.intelligence.methods.companion.name, "Browser-assisted intelligence");
    assert.equal(en.monitor.assistant.title, "Athena Browser Assistant");
  });

  it("shows discovery guidance only while browser discovery is active and only claims an opened tab after confirmation", () => {
    const exploring = creation(
      draft({ bonobo: { mode: "categories", categories: [], selectedKeys: ["robes"], status: "loading", notice: "discovering" } }),
    );
    assert.match(exploring, /data-discovery-guidance/);
    assert.match(exploring, /Athena is exploring Bonobo for you/);
    assert.match(exploring, /Keep the retailer tab open until discovery is complete/);
    assert.doesNotMatch(exploring, /data-discovery-tab-opened/);
    assert.doesNotMatch(exploring, /opened the retailer tab/);
    const confirmed = creation(
      draft({
        bonobo: {
          mode: "categories",
          categories: [],
          selectedKeys: ["robes"],
          status: "loading",
          notice: "discovering",
          retailerTabOpened: true,
        },
      }),
    );
    assert.match(confirmed, /data-discovery-tab-opened/);
    assert.match(confirmed, /Athena opened the retailer tab automatically/);
    const finished = creation(
      draft({
        bonobo: {
          mode: "categories",
          categories: [{ categoryKey: "robes", displayName: "Robes", canonicalUrl: "https://www.bonoboplanet.com/robes", parentCategoryKey: null, productFamilyCount: null }],
          selectedKeys: ["robes"],
          status: "ready",
          notice: "synchronized",
        },
      }),
    );
    assert.doesNotMatch(finished, /data-discovery-guidance/);
    assert.match(finished, /data-discovery-success="true"/);
    assert.match(finished, /Categories synchronized/);
    assert.match(finished, /<svg/);
    const interrupted = creation(
      draft({ bonobo: { mode: "categories", categories: [], selectedKeys: ["robes"], status: "unavailable", notice: "interrupted" } }),
    );
    assert.doesNotMatch(interrupted, /data-discovery-guidance/);
    assert.doesNotMatch(interrupted, /data-discovery-success/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const discover = workspace.slice(workspace.indexOf("async function discoverCategories"), workspace.indexOf("async function save"));
    assert.ok(discover.indexOf("command.opened") < discover.indexOf("retailerTabOpened: true"));
    assert.match(discover, /notice: "retry"/);
  });

  it("keeps analysis guidance inside the floating task for an active browser execution only", () => {
    const active = renderTask(progress({}));
    assert.match(active, /data-analysis-guidance/);
    assert.match(active, /Keep Chrome and the retailer tab open/);
    assert.match(active, /Athena is managing your analysis automatically/);
    assert.match(active, /Cancel analysis/);
    assert.doesNotMatch(active, /Companion popup/);
    const server = renderTask(progress({ acquisitionMode: "SERVER", companionPhase: null, status: "processing" }));
    assert.doesNotMatch(server, /data-analysis-guidance/);
    const terminal = renderTask(
      progress({ status: "partial", terminal: true, catalogComplete: false, coverageClass: "partial_sample", companionPhase: null }),
    );
    assert.doesNotMatch(terminal, /data-analysis-guidance/);
  });

  it("places a created monitor in the local inventory before treating a missing id as not found", () => {
    const created = { id: "monitor-new", name: "Spring" };
    const next = mergeCreatedMonitor([{ id: "monitor-old", name: "Earlier" }], created);
    assert.deepEqual(next.map((item) => item.id), ["monitor-new", "monitor-old"]);
    assert.equal(
      workspaceMonitorResolution({ requested: true, present: true, inventoryReady: true, inventoryFailed: false }),
      "ready",
    );
    assert.equal(
      workspaceMonitorResolution({ requested: true, present: false, inventoryReady: false, inventoryFailed: false }),
      "preparing",
    );
    assert.equal(
      workspaceMonitorResolution({ requested: true, present: false, inventoryReady: true, inventoryFailed: true }),
      "preparing",
    );
    assert.equal(
      workspaceMonitorResolution({ requested: true, present: false, inventoryReady: true, inventoryFailed: false }),
      "missing",
    );
    assert.equal(en.monitor.errors.preparingMonitor, "Preparing your Monitor...");
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const save = workspace.slice(workspace.indexOf("async function save"), workspace.indexOf("async function runMonitor"));
    assert.ok(save.indexOf("mergeCreatedMonitor") < save.indexOf("go(workspaceLocation"));
  });

  it("settles only a confirmed terminal assignment and fences a late response", () => {
    const record = supervision();
    assert.equal(
      planCollectionSupervision({ record, event: "wake", pingAlive: true, session: "none" }).action,
      "settle-terminal",
    );
    assert.equal(
      planCollectionSupervision({ record, event: "wake", pingAlive: true, session: { jobId: "job-1", sourceId: "bonobo" } }).action,
      "ignore",
    );
    assert.deepEqual(
      planCollectionSupervision({ record, event: "wake", pingAlive: false, session: "unavailable" }),
      { action: "retain", reason: "athena-unavailable" },
    );
    assert.equal(sessionFromResponse({ ok: false, error: { code: "UNAUTHORIZED" } }), "unavailable");
    assert.equal(sessionFromResponse(null), "unavailable");
    assert.equal(
      planCollectionSupervision({
        record,
        event: "wake",
        pingAlive: false,
        session: { jobId: "job-1", sourceId: "breal" },
      }).action,
      "ignore",
    );
    const ended = planCollectionSupervision({ record, event: "wake", pingAlive: false, session: "none" });
    assert.equal(ended.action, "settle-terminal");
    assert.equal(commitTerminalSettlement({
      latest: record,
      expectedJobId: "job-1",
      expectedSourceId: "bonobo",
      expectedGeneration: 4,
      collectorAlive: true,
    }), null);
    assert.equal(commitTerminalSettlement({
      latest: supervision({ generation: 5 }),
      expectedJobId: "job-1",
      expectedSourceId: "bonobo",
      expectedGeneration: 4,
      collectorAlive: false,
    }), null);
    assert.equal(
      commitTerminalSettlement({
        latest: record,
        expectedJobId: "job-1",
        expectedSourceId: "bonobo",
        expectedGeneration: 4,
        collectorAlive: false,
      })?.phase,
      "settled",
    );
    assert.equal(obsoleteCollectionRelease({ ownership: ownership(), jobId: "job-1", sourceId: "bonobo", generation: 4, collectorAlive: true }), "keep");
    assert.equal(obsoleteCollectionRelease({ ownership: ownership({ generation: 9 }), jobId: "job-1", sourceId: "bonobo", generation: 4, collectorAlive: false }), "keep");
    assert.equal(obsoleteCollectionRelease({ ownership: ownership({ sourceId: "breal" }), jobId: "job-1", sourceId: "bonobo", generation: 4, collectorAlive: false }), "keep");
    assert.equal(obsoleteCollectionRelease({ ownership: ownership(), jobId: "job-1", sourceId: "bonobo", generation: 4, collectorAlive: false }), "release");
    assert.equal(
      planServerContinuation({
        continuationAllowed: true,
        supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 4 },
        collectorAlive: false,
        server: { jobId: "job-1", sourceId: "breal", cancelled: false },
        bindingOk: true,
      }),
      "continue",
    );
    const background = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/background.ts"), "utf8");
    const settlement = background.slice(background.indexOf("async function applyTerminalSettlement"), background.indexOf("async function reconcileConfirmedSession"));
    assert.match(settlement, /COLLECTION_OWNERSHIP_KEY/);
    assert.doesNotMatch(settlement, /storage\.local\.clear|chromeApi\(\)\.storage\.local\.clear/);
    assert.doesNotMatch(settlement, /confirmCompanionFinish/);
    const dispatch = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/commandDispatch.ts"), "utf8");
    const status = dispatch.slice(dispatch.indexOf("async function statusCommand"), dispatch.indexOf("async function pairCommand"));
    assert.ok(status.indexOf("reconcileTerminalSession") < status.indexOf("activeCollectionFromSupervision"));
  });

  it("selects a terminal partial without replacing a completed baseline or an explicit historical result", () => {
    const partial = selectLatestIntelligence({
      lastSuccessfulJobId: null,
      jobs: [
        { id: "job-partial", status: "partial", createdAt: "2026-12-08T12:00:00.000Z", familiesAnalyzed: 28 },
        { id: "job-empty", status: "failed", createdAt: "2026-12-08T13:00:00.000Z", familiesAnalyzed: 0 },
      ],
    });
    assert.deepEqual(partial, { jobId: "job-partial", authority: "partial", newerPartialJobId: null });
    const baseline = selectLatestIntelligence({
      lastSuccessfulJobId: "job-complete",
      jobs: [
        { id: "job-complete", status: "completed", createdAt: "2026-12-08T10:00:00.000Z", familiesAnalyzed: 40 },
        { id: "job-partial", status: "partial", createdAt: "2026-12-08T12:00:00.000Z", familiesAnalyzed: 28 },
      ],
    });
    assert.equal(baseline.jobId, "job-complete");
    assert.equal(baseline.authority, "baseline");
    assert.equal(baseline.newerPartialJobId, "job-partial");
    const location = { surface: "workspace", monitorId: "monitor-1", section: "latest", jobId: null as string | null };
    assert.equal(terminalWorkspaceRefresh({ location, job: { monitorId: "monitor-1", status: "partial" } }), "refresh-latest");
    assert.equal(
      terminalWorkspaceRefresh({ location: { ...location, jobId: "job-historical" }, job: { monitorId: "monitor-1", status: "partial" } }),
      "keep",
    );
    assert.equal(
      terminalWorkspaceRefresh({ location: { ...location, surface: "overview" }, job: { monitorId: "monitor-1", status: "completed" } }),
      "keep",
    );
    assert.equal(
      terminalWorkspaceRefresh({ location, job: { monitorId: "monitor-1", status: "processing" } }),
      "keep",
    );
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /showLatestRef\.current\(job\.monitorId, null\)/);
    assert.match(workspace, /monitorIntelligenceSelection/);
  });

  it("shows a dedicated overview loading surface and keeps resolved cards on a later failure", () => {
    const initial = dashboard({ loaded: false, cards: [] });
    assert.match(initial, /data-monitor-loading/);
    assert.match(initial, /Loading your monitors\.\.\./);
    assert.match(initial, /Retrieving your latest market intelligence/);
    assert.match(initial, /data-monitor-loading-indicator/);
    assert.match(initial, /motion-reduce:animate-none/);
    assert.match(initial, /data-monitor-skeleton/);
    assert.doesNotMatch(initial, /data-monitor-card/);
    assert.match(initial, /data-metric="monitors"[\s\S]*—/);
    const failed = dashboard({ loaded: false, cards: [], retrievalFailed: true });
    assert.match(failed, /data-monitor-retrieval-failed/);
    assert.doesNotMatch(failed, /data-monitor-loading/);
    assert.doesNotMatch(failed, /data-monitor-empty/);
    const ready = dashboard({ loaded: true, cards: [card] });
    assert.doesNotMatch(ready, /data-monitor-loading/);
    assert.match(ready, /data-monitor-card="monitor-1"/);
    const empty = dashboard({ loaded: true, cards: [] });
    assert.match(empty, /data-monitor-empty/);
    assert.doesNotMatch(empty, /data-monitor-loading/);
    assert.equal(overviewInventoryPhase({ inventoryReady: false, failed: false, count: 0 }), "initial");
    assert.equal(overviewInventoryPhase({ inventoryReady: true, failed: true, count: 2 }), "refresh");
    assert.equal(overviewInventoryPhase({ inventoryReady: true, failed: false, count: 0 }), "empty");
    assert.equal(overviewInventoryPhase({ inventoryReady: false, failed: true, count: 0 }), "failed");
    const kept = reconcileMonitorInventory({
      previous: [{ id: "monitor-1" }],
      incoming: [],
      previousAccount: "org-a",
      account: "org-a",
      failed: true,
      unauthorized: false,
    });
    assert.deepEqual(kept, [{ id: "monitor-1" }]);
    const switched = reconcileMonitorInventory({
      previous: [{ id: "monitor-1" }],
      incoming: [{ id: "monitor-2" }],
      previousAccount: "org-a",
      account: "org-b",
      failed: false,
      unauthorized: false,
    });
    assert.deepEqual(switched, [{ id: "monitor-2" }]);
    assert.deepEqual(
      reconcileMonitorInventory({
        previous: [{ id: "monitor-1" }],
        incoming: [{ id: "monitor-2" }],
        previousAccount: "org-a",
        account: "org-b",
        failed: false,
        unauthorized: true,
      }),
      [],
    );
  });

  it("names blocked retailer access without calling it a collection failure", () => {
    const source = { sourceId: "cache-cache", retailer: "Cache Cache", status: "blocked", errorCode: "ACCESS_DENIED", familiesAnalyzed: 0 };
    assert.equal(classifyTerminalRetailer({ source, index: 0, sources: [source], currentSourceId: null }), "access_unavailable");
    const failed = { ...source, status: "failed", errorCode: "COLLECTION_FAILED" };
    assert.equal(classifyTerminalRetailer({ source: failed, index: 0, sources: [failed], currentSourceId: null }), "failed");
    const terminal = retailerChecklist({
      status: "partial",
      acquisitionMode: "BROWSER_COMPANION",
      companionPhase: null,
      currentSourceId: null,
      terminal: true,
      sources: [source],
    });
    assert.equal(terminal[0]?.state, "access_unavailable");
    assert.equal(retailerProgressSummary(terminal).failed, 0);
    assert.equal(retailerProgressSummary(terminal).accessUnavailable, 1);
    const active = retailerChecklist({
      status: "processing",
      acquisitionMode: "BROWSER_COMPANION",
      companionPhase: "collecting",
      currentSourceId: "cache-cache",
      sources: [source],
    });
    assert.equal(active[0]?.state, "access_unavailable");
    const html = renderTask(
      progress({
        status: "partial",
        terminal: true,
        currentSourceId: null,
        currentRetailer: "Cache Cache",
        companionPhase: null,
        sources: [
          {
            sourceId: "cache-cache",
            retailer: "Cache Cache",
            status: "blocked",
            familiesDiscovered: 0,
            familiesAnalyzed: 0,
            familiesMatching: 0,
            familiesExtracted: 0,
            familiesReused: 0,
            familiesFailed: 0,
            errorCode: "ACCESS_DENIED",
          },
        ],
      }),
    );
    assert.match(html, /Retailer access unavailable/);
    assert.doesNotMatch(html, /Collection failed/);
    assert.equal(en.monitor.tasks.retailerAttention, "Retailer needs your attention.");
  });

  it("detects the assistant without mutating the document element and keeps logout on that signal", () => {
    const page = {} as Record<string, unknown>;
    assert.equal(browserAssistantBridgePresent(page), false);
    markBrowserAssistantPresence(page);
    assert.equal(browserAssistantBridgePresent(page), true);
    assert.equal(browserAssistantBridgePresent({}), false);
    const presence = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/presence.ts"), "utf8");
    assert.match(presence, /markBrowserAssistantPresence/);
    assert.doesNotMatch(presence, /setAttribute|dataset|documentElement|appendChild/);
    const bridge = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/bridge.ts"), "utf8");
    assert.doesNotMatch(bridge, /dataset\.athenaBrowserAssistant|setAttribute|appendChild/);
    assert.match(bridge, /bridge-ready/);
    const logout = readFileSync(join(ROOT, "components/auth/LogoutCta.tsx"), "utf8");
    assert.match(logout, /browserAssistantBridgePresent/);
    assert.doesNotMatch(logout, /dataset\.athenaBrowserAssistant/);
    assert.match(logout, /releaseCompanionBeforeLogout/);
  });

  it("keeps the revised customer language in every supported locale", () => {
    const products = {
      en: "Athena Browser Assistant",
      fr: "Assistant navigateur Athena",
      es: "Asistente de navegador Athena",
      it: "Assistente browser Athena",
      de: "Athena Browser-Assistent",
      pt: "Assistente de navegador Athena",
    } as const;
    const methods = {
      en: "Browser-assisted intelligence",
      fr: "Intelligence assistée par le navigateur",
      es: "Inteligencia asistida por el navegador",
      it: "Intelligence assistita dal browser",
      de: "Browsergestützte Intelligence",
      pt: "Inteligência assistida pelo navegador",
    } as const;
    for (const language of ORGANIZATION_LANGUAGES) {
      const monitor = getTenantMessages(language).monitor;
      assert.equal(monitor.intelligence.companionName, products[language]);
      assert.equal(monitor.intelligence.methods.companion.name, methods[language]);
      assert.equal(monitor.assistant.title, products[language]);
      assert.equal(companionCopy(language).name, products[language]);
      for (const value of [
        monitor.tasks.keepChromeOpen,
        monitor.tasks.analysisManaged,
        monitor.tasks.retailerAccessUnavailable,
        monitor.tasks.retailerAttention,
        monitor.intelligence.discovery.keepTab,
        monitor.intelligence.discovery.opened,
        monitor.intelligence.loadingHeading,
        monitor.intelligence.loadingSupport,
        monitor.errors.preparingMonitor,
      ]) {
        assert.equal(value.trim().length > 0, true, language);
      }
      assert.match(monitor.intelligence.discovery.exploring, /\{retailer\}/);
      const serialized = JSON.stringify(monitor);
      assert.equal(serialized.includes("Athena Intelligence Companion"), false, language);
      assert.equal(serialized.toLowerCase().includes("companion popup"), false, language);
    }
    assert.deepEqual([...COMPANION_LANGUAGES], [...ORGANIZATION_LANGUAGES]);
  });
});
