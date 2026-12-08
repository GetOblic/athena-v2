import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { IntelligenceCoverageRequest } from "../../components/monitor/IntelligenceCoverageRequest";
import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { MonitorWorkflowPreview } from "../../components/monitor/MonitorWorkflowPreview";
import { monitorNameFieldClass } from "../../components/monitor/monitorInteraction";
import { assessMonitorName, MONITOR_NAME_MAX } from "../../lib/monitor/monitorNameGuidance";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { workflowJourney, workflowPresentation } from "../../lib/monitor/monitorWorkflowGuide";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";

const ROOT = process.cwd();

function draft(name: string, id: string | null = null): CreationDraft {
  return {
    id,
    name,
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "companion",
    sourceIds: ["bonobo"],
    scopes: {
      bonobo: {
        mode: "categories",
        categories: [
          {
            categoryKey: "robes",
            displayName: "Robes",
            canonicalUrl: "https://www.bonoboplanet.com/robes",
            parentCategoryKey: null,
            productFamilyCount: null,
          },
        ],
        selectedKeys: ["robes"],
        status: "ready",
      },
    },
  };
}

function creation(name: string, options: { saving?: boolean; error?: string | null; id?: string | null } = {}) {
  return renderToStaticMarkup(
    createElement(MonitorCreation, {
      copy: en.monitor,
      locale: "en",
      catalog: customerIntelligenceCatalog(),
      step: "review",
      draft: draft(name, options.id ?? null),
      mixed: false,
      saving: options.saving === true,
      activationError: options.error ?? null,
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
}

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

function renderTask(options: {
  link?: "unknown" | "unavailable" | "disconnected" | "connecting" | "connected";
  connected?: boolean;
  retailerPageOpen?: boolean;
  retailerOpeningRequested?: boolean;
  patch?: Partial<MonitorProgressView>;
  sources?: Array<{ sourceId: string; websiteUrl: string; selection: { mode: string; categoryUrls?: string[] } }>;
}) {
  return renderToStaticMarkup(
    createElement(FloatingIntelligenceTasks, {
      copy: en.monitor,
      companionConnected: options.connected === true,
      companionLink: options.link,
      retailerPageOpen: options.retailerPageOpen,
      retailerOpeningRequested: options.retailerOpeningRequested,
      onCancel: () => undefined,
      onConnect: () => undefined,
      onView: () => undefined,
      onDismiss: () => undefined,
      tasks: [
        {
          id: "job-1",
          monitorId: "monitor-1",
          monitorName: "tyest",
          capability: "Bestseller Intelligence",
          retailer: "Bonobo",
          active: true,
          cancellationRequested: false,
          progress: progress(options.patch),
          sources: options.sources ?? [
            {
              sourceId: "bonobo",
              websiteUrl: "https://www.bonoboplanet.com/",
              selection: { mode: "categories", categoryUrls: ["https://www.bonoboplanet.com/robes"] },
            },
          ],
        },
      ],
    }),
  );
}

describe("gate M3.9B activation and workflow guidance", () => {
  it("makes the Monitor name a required, high-contrast step before activation", () => {
    const html = creation("");
    assert.match(html, /Name and activate your Monitor/);
    assert.match(html, /data-step-marker="1"/);
    assert.match(html, /data-step-marker="2"/);
    assert.match(html, /id="monitor-name"/);
    assert.match(html, /aria-required="true"/);
    assert.match(html, /Required/);
    assert.match(html, /Women&#x27;s Fashion Intelligence|Women's Fashion Intelligence/);
    assert.match(html, /Choose a recognizable name/);
    assert.match(monitorNameFieldClass, /min-h-12/);
    assert.match(monitorNameFieldClass, /bg-white\/10/);
    assert.match(monitorNameFieldClass, /border-white\/55/);
    assert.match(monitorNameFieldClass, /focus-visible:outline/);
    assert.match(html, new RegExp(monitorNameFieldClass.split(" ")[0]!));
    const nameAt = html.indexOf('id="monitor-name"');
    const activateAt = html.indexOf("data-activation-action");
    const summaryAt = html.indexOf("data-review-summary");
    assert.ok(nameAt > 0 && nameAt < activateAt);
    assert.ok(summaryAt > activateAt);
    assert.match(html, /data-activation-state="missing"/);
    assert.match(html, /data-activation-promoted="false"/);
    assert.match(html, /disabled=""/);
    assert.match(html, /id="activation-prerequisite"/);
    assert.match(html, /Enter a Monitor name above to activate your Monitor/);
    assert.doesNotMatch(html, /data-activation-ready/);
  });

  it("blocks an invalid name, then promotes activation as soon as the name is valid", () => {
    assert.equal(assessMonitorName("   "), "empty");
    assert.equal(assessMonitorName("x".repeat(MONITOR_NAME_MAX + 1)), "invalid");
    assert.equal(assessMonitorName("Women\nFashion"), "invalid");
    assert.equal(assessMonitorName("Women's Fashion Intelligence"), "ready");
    const invalid = creation("x".repeat(MONITOR_NAME_MAX + 1));
    assert.match(invalid, /data-name-state="invalid"/);
    assert.match(invalid, /aria-invalid="true"/);
    assert.match(invalid, /data-name-feedback="invalid"/);
    assert.match(invalid, /data-activation-state="invalid"/);
    assert.match(invalid, /Use 1 to 120 characters/);
    assert.match(invalid, /disabled=""/);
    const ready = creation("Women's Fashion Intelligence");
    assert.match(ready, /data-activation-state="ready"/);
    assert.match(ready, /data-activation-promoted="true"/);
    assert.match(ready, /data-activation-ready/);
    assert.match(ready, /This name is ready/);
    assert.doesNotMatch(ready, /id="activation-prerequisite"/);
    assert.doesNotMatch(ready, /disabled=""/);
    assert.match(ready, /bg-\[#ff6600\]/);
  });

  it("preserves the entered name across review navigation and guards duplicate activation", () => {
    const named = creation("Women's Fashion Intelligence");
    assert.match(named, /value="Women&#x27;s Fashion Intelligence"|value="Women's Fashion Intelligence"/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const back = workspace.slice(workspace.indexOf("onBack="), workspace.indexOf("onReviewStep"));
    assert.match(back, /previousCreationStep\(step\)/);
    assert.match(back, /setStep\(previous\)/);
    assert.doesNotMatch(back, /setDraft|name:\s*""/);
    const save = workspace.slice(workspace.indexOf("async function save"), workspace.indexOf("async function runMonitor"));
    assert.match(save, /saveInFlight/);
    assert.match(save, /assessMonitorName/);
    assert.ok(save.indexOf("setError") < save.indexOf("setDraft(emptyDraft())"));
    const loading = creation("Women's Fashion Intelligence", { saving: true });
    assert.match(loading, /data-activation-state="saving"/);
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /Creating Monitor…/);
    assert.match(loading, /disabled=""/);
    assert.match(loading, /value="Women&#x27;s Fashion Intelligence"|value="Women's Fashion Intelligence"/);
    const failed = creation("Women's Fashion Intelligence", { error: en.monitor.errors.generic });
    assert.match(failed, /data-activation-error/);
    assert.match(failed, /data-activation-state="error"/);
    assert.match(failed, /Athena could not complete that request/);
    assert.match(failed, /data-activation-promoted="true"/);
    assert.doesNotMatch(failed, /disabled=""/);
  });

  it("keeps connection as the only dominant action until Athena is connected", () => {
    const html = renderTask({ link: "disconnected" });
    assert.match(html, /data-workflow-cue="disconnected"/);
    assert.match(html, /data-primary-action="connect"/);
    assert.match(html, /data-journey-kind="connect"/);
    assert.match(html, /data-journey-status="current"/);
    assert.match(html, /data-retailer-action="unavailable"/);
    assert.match(html, /becomes available after the connection is confirmed/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, /href="https:\/\/www\.bonoboplanet\.com/);
    assert.doesNotMatch(html, /data-secondary-retailer-action/);
    assert.match(html, /Cancel analysis/);
  });

  it("promotes the retailer only after a confirmed connection and does not invent an open page", () => {
    const waiting = renderTask({ link: "connected", connected: true });
    assert.match(waiting, /data-workflow-cue="awaiting_open"/);
    assert.match(waiting, /data-companion-connected/);
    assert.match(waiting, /data-analysis-guidance/);
    assert.equal(waiting.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(waiting, /data-retailer-action="unavailable"/);
    assert.doesNotMatch(waiting, /data-retailer-page="confirmed"/);
    const requested = renderTask({ link: "connected", connected: true, retailerOpeningRequested: true });
    assert.match(requested, /data-workflow-cue="opening_requested"/);
    assert.match(requested, /data-retailer-page="unconfirmed"/);
    assert.match(requested, /data-opening-feedback="visible"/);
    assert.match(requested, /Athena is opening Bonobo/);
    assert.doesNotMatch(requested, /Companion popup/);
    assert.doesNotMatch(requested, /data-workflow-cue="retailer_open"/);
    assert.doesNotMatch(requested, /data-task-phase="browser_collecting"/);
    const confirmed = renderTask({ link: "connected", connected: true, retailerPageOpen: true });
    assert.match(confirmed, /data-workflow-cue="retailer_open"/);
    assert.match(confirmed, /data-retailer-page="confirmed"/);
    assert.match(confirmed, /Athena is using the retailer tab/);
    assert.match(confirmed, /data-analysis-guidance/);
    assert.equal(confirmed.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
  });

  it("derives single-retailer, multi-retailer and server sequences without a fixed percentage", () => {
    const single = workflowJourney({
      phase: "companion_required",
      acquisitionMode: "BROWSER_COMPANION",
      companion: "connected",
      retailers: [{ id: "bonobo", retailer: "Bonobo", state: "interaction_required", current: true }],
    });
    assert.deepEqual(
      single.map((step) => step.kind),
      ["connect", "collect", "explore"],
    );
    assert.equal(single[0]?.status, "complete");
    assert.equal(single[1]?.status, "current");
    assert.equal(single[2]?.status, "upcoming");
    const many = workflowJourney({
      phase: "companion_required",
      acquisitionMode: "BROWSER_COMPANION",
      companion: "connected",
      retailers: [
        { id: "bonobo", retailer: "Bonobo", state: "limited", current: false },
        { id: "breal", retailer: "Bréal", state: "interaction_required", current: true },
      ],
    });
    assert.deepEqual(
      many.map((step) => `${step.kind}:${step.retailer ?? ""}:${step.status}`),
      ["connect::complete", "collect:Bonobo:attention", "collect:Bréal:current", "explore::upcoming"],
    );
    const server = workflowJourney({
      phase: "automatic",
      acquisitionMode: "SERVER",
      companion: "disconnected",
      retailers: [{ id: "toscane", retailer: "Toscane", state: "extracting", current: true }],
    });
    assert.equal(server.some((step) => step.kind === "connect"), false);
    assert.equal(server.find((step) => step.kind === "analyze")?.status, "current");
    const html = renderTask({
      link: "disconnected",
      patch: {
        acquisitionMode: "SERVER",
        companionPhase: null,
        phase: "extract",
        currentRetailer: "Toscane",
        currentSourceId: "toscane",
        familiesDiscovered: 8,
        familiesAnalyzed: 3,
        sources: [
          {
            sourceId: "toscane",
            retailer: "Toscane",
            status: "extracting",
            familiesDiscovered: 8,
            familiesAnalyzed: 3,
            familiesMatching: 0,
            familiesExtracted: 0,
            familiesReused: 0,
            familiesFailed: 0,
          },
        ],
      },
      sources: [],
    });
    assert.match(html, /data-task-phase="automatic"/);
    assert.doesNotMatch(html, /data-journey-kind="connect"/);
    assert.doesNotMatch(html, /data-primary-action="connect"/);
    assert.equal(
      workflowPresentation({ phase: "companion_required", companion: "disconnected", retailerPageOpen: false, previous: null }).primary,
      "connect",
    );
  });

  it("keeps truthful terminal outcomes", () => {
    const completed = renderTask({
      link: "connected",
      connected: true,
      patch: { status: "completed", terminal: true, catalogComplete: true, companionPhase: null },
    });
    assert.match(completed, /data-workflow-cue="completed"/);
    assert.match(completed, /data-journey-kind="explore"/);
    assert.match(completed, /data-primary-action="view"/);
    const failed = renderTask({
      patch: { status: "failed", terminal: true, coverageClass: "interrupted", companionPhase: null },
    });
    assert.match(failed, /data-workflow-cue="failed"/);
    assert.match(failed, /This analysis did not finish/);
    assert.doesNotMatch(failed, /data-retailer-current="true"/);
  });

  it("explains an incomplete coverage request before submission", () => {
    const html = renderToStaticMarkup(createElement(IntelligenceCoverageRequest, { copy: en.monitor }));
    assert.match(html, /data-coverage-submit-reason/);
    assert.match(html, /Complete the required fields to request coverage/);
    assert.match(html, /disabled=""/);
  });

  it("translates the refined guidance in six languages and keeps the preview off production", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const taskKeys = Object.keys(en.monitor.tasks);
    const activationKeys = [
      "activationHeading",
      "nameStep",
      "activateStep",
      "nameMissing",
      "nameInvalid",
      "nameReady",
      "namePlaceholder",
    ] as const;
    for (const messages of dictionaries) {
      assert.deepEqual(Object.keys(messages.monitor.tasks), taskKeys);
      for (const key of activationKeys) {
        assert.equal(messages.monitor.intelligence[key].trim().length > 0, true);
      }
      assert.match(messages.monitor.tasks.guideOpeningRequested, /\{retailer\}/);
      assert.match(messages.monitor.tasks.retailerAfterConnection, /\{retailer\}/);
      assert.match(messages.monitor.tasks.journeyCollect, /\{retailer\}/);
      assert.equal(messages.monitor.intelligence.coverageRequest.completeFields.trim().length > 0, true);
    }
    assert.notEqual(fr.monitor.intelligence.activationHeading, en.monitor.intelligence.activationHeading);
    assert.notEqual(es.monitor.tasks.journeyExplore, en.monitor.tasks.journeyExplore);
    assert.notEqual(itMessages.monitor.tasks.guideOpeningRequested, en.monitor.tasks.guideOpeningRequested);
    assert.notEqual(de.monitor.intelligence.nameMissing, en.monitor.intelligence.nameMissing);
    assert.notEqual(pt.monitor.tasks.retailerAfterConnection, en.monitor.tasks.retailerAfterConnection);
    const page = readFileSync(join(ROOT, "app/monitor/workflow-preview/page.tsx"), "utf8");
    assert.match(page, /NODE_ENV === "production"/);
    assert.match(page, /notFound\(/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.doesNotMatch(workspace, /workflow-preview/);
    const preview = renderToStaticMarkup(
      createElement(MonitorWorkflowPreview, { catalog: customerIntelligenceCatalog() }),
    );
    assert.match(preview, /data-monitor-workflow-preview/);
    assert.match(preview, /data-preview-task/);
    assert.match(preview, /data-preview-creation/);
    assert.match(preview, /data-activation-state="missing"/);
    assert.match(preview, /data-workflow-cue="disconnected"/);
  });
});
