import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { MonitorContextHeader } from "../../components/monitor/MonitorContextHeader";
import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { monitorFocus, monitorMotion, monitorPrimaryClass, monitorSecondaryClass } from "../../components/monitor/monitorInteraction";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { workflowPresentation } from "../../lib/monitor/monitorWorkflowGuide";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";

function progress(patch: Partial<MonitorProgressView> = {}): MonitorProgressView {
  return {
    jobId: "job-1",
    monitorId: "monitor-1",
    status: "processing",
    terminal: false,
    catalogComplete: false,
    elapsedSeconds: 12,
    currentSourceId: "bonobo",
    currentRetailer: "Bonobo",
    phase: null,
    categories: ["Robes"],
    wholeCatalog: false,
    familiesDiscovered: 0,
    familiesAnalyzed: 0,
    familiesMatching: 0,
    familiesExtracted: 0,
    familiesReused: 0,
    familiesFailed: 0,
    acquisitionMode: "BROWSER_COMPANION",
    coverageClass: null,
    companionPhase: "awaiting",
    sources: [
      {
        sourceId: "bonobo",
        retailer: "Bonobo",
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

function task(patch: Partial<MonitorProgressView> = {}) {
  return {
    id: "job-1",
    monitorId: "monitor-1",
    monitorName: "tyest",
    capability: "Bestseller Intelligence",
    retailer: "Bonobo",
    active: true,
    cancellationRequested: false,
    progress: progress(patch),
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories", categoryUrls: ["https://www.bonoboplanet.com/robes"] },
      },
    ],
  };
}

function renderTask(options: {
  connected?: boolean;
  link?: "unknown" | "unavailable" | "disconnected" | "connecting" | "connected";
  retailerPageOpen?: boolean;
  patch?: Partial<MonitorProgressView>;
  sources?: ReturnType<typeof task>["sources"];
}) {
  const item = task(options.patch);
  if (options.sources) item.sources = options.sources;
  return renderToStaticMarkup(
    createElement(FloatingIntelligenceTasks, {
      copy: en.monitor,
      tasks: [item],
      companionConnected: options.connected === true,
      companionLink: options.link,
      retailerPageOpen: options.retailerPageOpen,
      onCancel: () => undefined,
      onConnect: () => undefined,
      onView: () => undefined,
      onDismiss: () => undefined,
    }),
  );
}

describe("gate M3.9A interaction guidance", () => {
  it("keeps one shared control language for hover, press, focus and reduced motion", () => {
    for (const value of [monitorPrimaryClass, monitorSecondaryClass]) {
      assert.match(value, /hover:/);
      assert.match(value, /active:scale-/);
      assert.match(value, /motion-reduce:transition-none/);
    }
    assert.match(monitorMotion, /active:scale-/);
    assert.match(monitorMotion, /motion-reduce:transition-none/);
    assert.match(monitorPrimaryClass, /bg-\[#ff6600\]/);
    assert.match(monitorFocus, /focus-visible:outline/);
    assert.match(monitorSecondaryClass, /border-white\/25/);
  });

  it("puts Connect to Athena ahead of opening the retailer", () => {
    assert.deepEqual(
      workflowPresentation({ phase: "companion_required", companion: "disconnected", retailerPageOpen: false, previous: null }),
      { cue: "disconnected", primary: "connect" },
    );
    const html = renderTask({ link: "disconnected" });
    assert.match(html, /data-workflow-cue="disconnected"/);
    assert.match(html, /data-primary-action="connect"/);
    assert.match(html, /Connect Athena Browser Assistant to continue/);
    assert.match(html, /Connect to Athena/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /data-secondary-retailer-action/);
    assert.match(html, /data-retailer-action="unavailable"/);
    assert.match(html, /data-retailer-prerequisite/);
    assert.match(html, /data-next-action/);
    const connectAt = html.indexOf('data-primary-action="connect"');
    const blockedAt = html.indexOf('data-retailer-action="unavailable"');
    assert.ok(connectAt > 0 && connectAt < blockedAt);
  });

  it("locks the connect control while pairing and does not claim success", () => {
    const html = renderTask({ link: "connecting" });
    assert.match(html, /data-workflow-cue="connecting"/);
    assert.match(html, /disabled=""/);
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /Connecting…/);
    assert.doesNotMatch(html, /data-companion-connected/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
  });

  it("promotes the named retailer only after connection is confirmed", () => {
    const html = renderTask({ link: "connected", connected: true });
    assert.match(html, /data-workflow-cue="awaiting_open"/);
    assert.match(html, /data-companion-connected/);
    assert.match(html, /Athena is connected/);
    assert.match(html, /data-analysis-guidance/);
    assert.match(html, /The assigned category is ready/);
    assert.doesNotMatch(html, /Open Bonobo/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /data-primary-action="connect"/);
    assert.match(html, /The assigned category is ready/);
  });

  it("guides collection in Chrome only when the retailer page is actually open", () => {
    const html = renderTask({ link: "connected", connected: true, retailerPageOpen: true });
    assert.match(html, /data-workflow-cue="retailer_open"/);
    assert.match(html, /Athena is using the retailer tab/);
    assert.match(html, /data-analysis-guidance/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /data-primary-action="connect"/);
  });

  it("shows collected products without a primary action while collection is running", () => {
    const html = renderTask({
      link: "connected",
      connected: true,
      patch: { companionPhase: "collecting", familiesAnalyzed: 12, currentRetailer: "Bonobo" },
    });
    assert.match(html, /data-workflow-cue="collecting"/);
    assert.match(html, /data-task-phase="browser_collecting"/);
    assert.match(html, /12 products collected/);
    assert.match(html, /Keep the retailer tab open/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /data-primary-action="connect"/);
    assert.doesNotMatch(html, /data-task-bar="determinate"/);
  });

  it("names the next retailer after a limited or complete handoff", () => {
    const html = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        companionLink: "connected",
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            ...task({
              currentSourceId: "breal",
              currentRetailer: "Bréal",
              sources: [
                {
                  sourceId: "bonobo",
                  retailer: "Bonobo",
                  status: "partial",
                  familiesDiscovered: 29,
                  familiesAnalyzed: 29,
                  familiesMatching: 1,
                  familiesExtracted: 29,
                  familiesReused: 0,
                  familiesFailed: 0,
                },
                {
                  sourceId: "breal",
                  retailer: "Bréal",
                  status: "pending",
                  familiesDiscovered: 0,
                  familiesAnalyzed: 0,
                  familiesMatching: 0,
                  familiesExtracted: 0,
                  familiesReused: 0,
                  familiesFailed: 0,
                },
              ],
            }),
            sources: [
              {
                sourceId: "breal",
                websiteUrl: "https://www.breal.net/",
                selection: { mode: "categories", categoryUrls: ["https://www.breal.net/bijoux"] },
              },
            ],
          },
        ],
      }),
    );
    assert.match(html, /data-workflow-cue="handoff_limited"/);
    assert.match(html, /data-retailer-state="limited"/);
    assert.match(html, /data-retailer-state="interaction_required"/);
    assert.match(html, /data-retailer-marker="limited"/);
    assert.match(html, /Bonobo ended with limited coverage\. Athena is continuing with Bréal\./);
    assert.match(html, /data-analysis-guidance/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /data-retailer-current="true"[\s\S]*data-task-phase="completed"/);
  });

  it("uses truthful terminal actions and keeps a failed run from looking current", () => {
    const ready = renderTask({
      patch: { status: "completed", terminal: true, catalogComplete: true, companionPhase: null, acquisitionMode: "SERVER" },
    });
    assert.match(ready, /data-workflow-cue="completed"/);
    assert.match(ready, /data-primary-action="view"/);
    assert.match(ready, /View intelligence/);
    assert.match(ready, /This analysis is ready/);
    assert.doesNotMatch(ready, /data-retailer-current="true"/);
    const partial = renderTask({
      patch: { status: "partial", terminal: true, catalogComplete: false, coverageClass: "partial_sample", companionPhase: null },
    });
    assert.match(partial, /data-workflow-cue="partial"/);
    assert.match(partial, /View available intelligence/);
    const failed = renderTask({
      patch: { status: "failed", terminal: true, coverageClass: "interrupted", companionPhase: null },
    });
    assert.match(failed, /data-workflow-cue="failed"/);
    assert.match(failed, /This analysis did not finish/);
    assert.doesNotMatch(failed, /data-retailer-current="true"/);
  });

  it("explains an unavailable companion without a connected confirmation", () => {
    const html = renderTask({ link: "unavailable" });
    assert.match(html, /data-workflow-cue="unavailable"/);
    assert.match(html, /Install or reload it, then refresh this page/);
    assert.doesNotMatch(html, /Athena is connected/);
    assert.match(html, /data-primary-action="connect"/);
  });

  it("makes Run the dominant card action only before intelligence exists", () => {
    const catalogCard = {
      id: "m1",
      name: "tyest",
      capability: "Bestseller Intelligence",
      retailers: "Bonobo, Bréal",
      scope: "Bijoux",
      status: "Completed",
      statusCode: "completed",
      lastAnalysis: "6 Dec 2026",
      modelsAnalyzed: 29,
      detectedOpportunities: 1,
    };
    const ready = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 1, modelsAnalyzed: 29, distinctSources: 2 },
        cards: [catalogCard],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(ready, /data-primary-action="view"/);
    assert.match(ready, /Run intelligence analysis/);
    assert.match(ready, /Edit configuration/);
    const fresh = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 1, modelsAnalyzed: 0, distinctSources: 1 },
        cards: [{ ...catalogCard, id: "new", status: null, statusCode: null, lastAnalysis: null, modelsAnalyzed: null, detectedOpportunities: null }],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(fresh, /data-primary-action="run"/);
    assert.doesNotMatch(fresh, /data-primary-action="view"/);
  });

  it("disables creation progress until a required choice exists and marks the selected choice", () => {
    const catalog = customerIntelligenceCatalog();
    const draft: CreationDraft = {
      id: null,
      name: "",
      industryId: "",
      capabilityId: "",
      classified: true,
      analysisMethod: "",
      sourceIds: [],
      scopes: {},
    };
    const blocked = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: "industry",
        draft,
        mixed: false,
        saving: false,
        companionConnected: false,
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
    assert.match(blocked, /disabled=""/);
    assert.match(blocked, />Continue</);
    const selected = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: "industry",
        draft: { ...draft, industryId: "fashion-apparel" },
        mixed: false,
        saving: false,
        companionConnected: false,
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
    assert.match(selected, /aria-pressed="true"/);
    assert.match(selected, /data-selection-indicator="selected"/);
    assert.match(selected, /border-2 border-\[#ff6600\]/);
    assert.match(selected, /active:scale-/);
  });

  it("keeps historical workspace navigation interactive and visibly selected", () => {
    const html = renderToStaticMarkup(
      createElement(MonitorContextHeader, {
        copy: en.monitor,
        section: "history",
        name: "tyest",
        retailers: "Bonobo, Bréal",
        capability: "Bestseller Intelligence",
        configuredScope: "Bijoux",
        analyzedScope: "Bijoux",
        lastAnalysis: "6 Dec 2026",
        status: "Completed",
        onBack: () => undefined,
        onSection: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /Latest Intelligence/);
    assert.match(html, /Market Evolution/);
    assert.match(html, /Analysis History/);
    assert.match(html, /aria-selected="true"[^>]*data-context-section="history"/);
    assert.match(html, /Back to overview/);
    assert.match(html, /border-\[#ff6600\]/);
  });

  it("translates the guided workflow in six languages", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const keys = Object.keys(en.monitor.tasks);
    for (const messages of dictionaries) {
      assert.deepEqual(Object.keys(messages.monitor.tasks), keys);
      assert.match(messages.monitor.tasks.guideConnect, /Athena/);
      assert.match(messages.monitor.tasks.guideOpenRetailer, /\{retailer\}/);
      assert.match(messages.monitor.tasks.continueNamedRetailer, /\{retailer\}/);
      assert.match(messages.monitor.tasks.openNamedRetailer, /\{retailer\}/);
      assert.equal(messages.monitor.tasks.connecting.includes("…"), true);
      assert.equal(messages.monitor.tasks.viewAvailableIntelligence.trim().length > 0, true);
      assert.doesNotMatch(
        [messages.monitor.tasks.guideConnect, messages.monitor.tasks.guideRetailerOpen, messages.monitor.tasks.guideUnavailable].join(" "),
        /claim|lease|adapter|scrap/i,
      );
    }
    assert.notEqual(fr.monitor.tasks.guideConnect, en.monitor.tasks.guideConnect);
    assert.notEqual(es.monitor.tasks.nextActionLabel, en.monitor.tasks.nextActionLabel);
    assert.notEqual(itMessages.monitor.tasks.connecting, en.monitor.tasks.connecting);
    assert.notEqual(de.monitor.tasks.viewAvailableIntelligence, en.monitor.tasks.viewAvailableIntelligence);
    assert.notEqual(pt.monitor.tasks.guideUnavailable, en.monitor.tasks.guideUnavailable);
  });
});
