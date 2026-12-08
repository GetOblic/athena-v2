import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { mergeDiscoveredCategories } from "../../lib/monitor/monitorDashboard";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import {
  companionRetailerActions,
  retailerChecklist,
  retailerProgressSummary,
} from "../../lib/monitor/monitorNavigation";
import { en } from "../../lib/tenantI18n/messages/en";
import {
  assignmentStorageKey,
  commitAssignmentProgress,
  emptyAssignmentProgress,
  presentCollectionCounts,
  presentMonitorName,
  resolveAssignmentLive,
  type AssignmentProgress,
} from "../../prototype/monitor/chrome-companion/src/assignmentState";
import { companionCopy } from "../../prototype/monitor/chrome-companion/src/copy";
import { isExtensionContextInvalidated } from "../../prototype/monitor/chrome-companion/src/extensionContext";
import {
  companionChromeActions,
  companionStatusCopy,
  companionView,
} from "../../prototype/monitor/chrome-companion/src/interaction";

const ROOT = process.cwd();
const JOB = "c27e881b-1383-44fd-8038-cfcef4e23be0";
const BONOBO = "https://www.bonoboplanet.com/bijoux-femme-sc_020200";
const BREAL = "https://www.breal.net/bijoux-femme-sc_020200";

const connected = {
  supportedRetailer: true,
  connected: true,
  updateRequired: false,
  contract: "m38j",
  hasAssignment: true,
} as const;

function progress(patch: Partial<AssignmentProgress> & Pick<AssignmentProgress, "jobId" | "sourceId">): AssignmentProgress {
  return {
    ...emptyAssignmentProgress(patch),
    generation: 2,
    phase: "settled",
    collected: 139,
    executionCollected: 139,
    serverStatus: "next_retailer",
    nextUrl: BREAL,
    nextRetailer: "Bréal",
    priorOutcome: "limited",
    monitorName: "tyest",
    ...patch,
  };
}

describe("assignment-scoped companion handoff", () => {
  it("keeps Bonobo limited state from replacing a ready Bréal assignment", () => {
    const bonobo = progress({ jobId: JOB, sourceId: "bonobo" });
    const stored = commitAssignmentProgress(null, bonobo);
    const breal = resolveAssignmentLive({
      stored: stored && stored.sourceId === "breal" ? stored : null,
      jobId: JOB,
      sourceId: "breal",
      monitorName: "tyest",
      executionCollected: 139,
    });
    assert.equal(breal.phase, "idle");
    assert.equal(breal.collected, 0);
    assert.equal(breal.serverStatus, null);
    assert.equal(breal.nextUrl, null);
    assert.equal(breal.priorOutcome, null);
    assert.notEqual(assignmentStorageKey(JOB, "bonobo"), assignmentStorageKey(JOB, "breal"));
    assert.equal(
      companionView({ ...connected, onSelectedCategory: true, phase: breal.phase, serverStatus: breal.serverStatus }),
      "ready",
    );
    assert.equal(
      companionView({ ...connected, onSelectedCategory: true, phase: "settled", serverStatus: "next_retailer" }),
      "ready",
    );
    assert.equal(companionCopy("en").ready, "Collect market intelligence.");
  });

  it("keeps navigation when the open page is not the assigned retailer category", () => {
    assert.equal(
      companionView({ ...connected, onSelectedCategory: false, phase: "idle", serverStatus: null }),
      "awaiting-category",
    );
    assert.equal(
      companionView({ ...connected, onSelectedCategory: false, phase: "settled", serverStatus: "next_retailer" }),
      "next-retailer",
    );
    assert.equal(companionStatusCopy("next-retailer", companionCopy("en"), "limited"), companionCopy("en").retailerLimited);
    assert.equal(companionStatusCopy("next-retailer", companionCopy("en"), "complete"), companionCopy("en").retailerComplete);
    assert.equal(companionStatusCopy("next-retailer", companionCopy("en"), "failed"), companionCopy("en").retailerFailed);
    assert.equal(companionStatusCopy("partial", companionCopy("en"), null), companionCopy("en").partial);
    assert.equal(companionStatusCopy("completed", companionCopy("en"), null), companionCopy("en").completed);
    assert.match(companionCopy("en").retailerLimited, /limited coverage/);
    assert.doesNotMatch(companionCopy("en").retailerLimited, /comprehensively|is collected\./);
  });

  it("starts the current retailer at zero and keeps the execution total", () => {
    assert.deepEqual(
      presentCollectionCounts({ serverAcceptedTotal: 139, serverRetailerAccepted: 0, localCollected: 0 }),
      { retailer: 0, total: 139 },
    );
    assert.deepEqual(
      presentCollectionCounts({ serverAcceptedTotal: 139, serverRetailerAccepted: 0, localCollected: 4 }),
      { retailer: 4, total: 143 },
    );
    assert.equal(presentMonitorName("tyest"), "tyest");
    assert.notEqual(presentMonitorName("tyest"), "Bréal");
  });

  it("rejects a delayed previous-retailer write and restores the current assignment", () => {
    const current = progress({
      jobId: JOB,
      sourceId: "breal",
      generation: 20,
      phase: "collecting",
      collected: 3,
      executionCollected: 142,
      serverStatus: null,
      nextUrl: null,
      nextRetailer: null,
      priorOutcome: null,
    });
    assert.equal(
      commitAssignmentProgress(current, progress({ jobId: JOB, sourceId: "breal", generation: 11, phase: "settled", serverStatus: "next_retailer" })),
      null,
    );
    assert.equal(
      commitAssignmentProgress(current, { ...current, generation: 20, phase: "collecting", collected: 1 })?.phase,
      "collecting",
    );
    const reopened = resolveAssignmentLive({ stored: current, jobId: JOB, sourceId: "breal", monitorName: "tyest" });
    assert.equal(reopened.phase, "collecting");
    assert.equal(reopened.collected, 3);
    assert.equal(reopened.monitorName, "tyest");
    const otherRetailer = resolveAssignmentLive({ stored: current, jobId: JOB, sourceId: "bonobo" });
    assert.equal(otherRetailer.phase, "idle");
    assert.equal(otherRetailer.collected, 0);
  });

  it("keeps a single retailer ready and does not duplicate Open Athena during collection", () => {
    assert.equal(
      companionView({
        ...connected,
        contract: "m36",
        onSelectedCategory: true,
        phase: "idle",
        serverStatus: null,
      }),
      "ready",
    );
    assert.deepEqual(companionChromeActions("collecting"), { primary: false, openAthena: true });
    assert.deepEqual(companionChromeActions("finalizing"), { primary: false, openAthena: true });
    assert.deepEqual(companionChromeActions("idle"), { primary: true, openAthena: false });
    assert.deepEqual(companionChromeActions("ready"), { primary: true, openAthena: true });
    const popup = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/popup.ts"), "utf8");
    assert.match(popup, /presentMonitorName/);
    assert.doesNotMatch(popup, /serverStatus === "next_retailer" \? live\.nextRetailer/);
  });

  it("treats only an invalidated extension context as a refresh failure", () => {
    assert.equal(isExtensionContextInvalidated(new Error("Extension context invalidated.")), true);
    assert.equal(isExtensionContextInvalidated("The message port closed before a response was received."), false);
    const bridge = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/bridge.ts"), "utf8");
    assert.match(bridge, /context-invalidated/);
    assert.match(bridge, /catch \(error\)/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.doesNotMatch(workspace, /data\.connected === true/);
    assert.match(workspace, /useBrowserAssistant/);
    assert.match(workspace, /visibilitychange/);
    assert.equal(workspace.match(/setInterval\(/g)?.length, 1);
  });
});

describe("floating task presentation", () => {
  it("counts processed retailers separately from complete coverage and keeps one primary action", () => {
    const checklist = retailerChecklist({
      status: "processing",
      acquisitionMode: "BROWSER_COMPANION",
      companionPhase: "awaiting",
      currentSourceId: "breal",
      sources: [
        { sourceId: "bonobo", retailer: "Bonobo", status: "partial" },
        { sourceId: "breal", retailer: "Bréal", status: "pending" },
      ],
    });
    assert.deepEqual(retailerProgressSummary(checklist), {
      processed: 1,
      completed: 0,
      limited: 1,
      interrupted: 0,
      cancelled: 0,
      failed: 0,
      accessUnavailable: 0,
      notReached: 0,
      unknown: 0,
      required: 2,
    });
    const html = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-sequence",
            monitorId: "monitor-1",
            monitorName: "tyest",
            capability: "Bestseller Intelligence",
            retailer: "Bréal",
            active: true,
            cancellationRequested: false,
            progress: {
              jobId: "job-sequence",
              monitorId: "monitor-1",
              status: "processing",
              terminal: false,
              catalogComplete: false,
              elapsedSeconds: 90,
              currentSourceId: "breal",
              currentRetailer: "Bréal",
              phase: null,
              categories: ["Bijoux"],
              wholeCatalog: false,
              familiesDiscovered: 0,
              familiesAnalyzed: 139,
              familiesMatching: 0,
              familiesExtracted: 139,
              familiesReused: 0,
              familiesFailed: 0,
              acquisitionMode: "BROWSER_COMPANION",
              coverageClass: null,
              companionPhase: "awaiting",
              sources: [
                { sourceId: "bonobo", retailer: "Bonobo", status: "partial", familiesDiscovered: 139, familiesAnalyzed: 139, familiesMatching: 0, familiesExtracted: 139, familiesReused: 0, familiesFailed: 0 },
                { sourceId: "breal", retailer: "Bréal", status: "pending", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0 },
              ],
            },
            sources: [
              {
                sourceId: "breal",
                websiteUrl: "https://www.breal.net/",
                selection: { mode: "categories", categoryUrls: [BREAL, "https://www.breal.net/chaussures-femme-sc_020100"] },
              },
            ],
          },
        ],
      }),
    );
    assert.match(html, /data-task-header/);
    assert.match(html, /data-task-body/);
    assert.match(html, /data-task-footer/);
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /max-h-\[min\(70dvh,34rem\)\]/);
    assert.match(html, /overflow-y-auto/);
    assert.match(html, /safe-area-inset-bottom/);
    assert.match(html, /1 of 2 retailers processed/);
    assert.match(html, /data-retailer-state="limited"/);
    assert.match(html, /data-retailer-state="interaction_required"/);
    assert.match(html, /Bonobo ended with limited coverage\. Athena is continuing with Bréal\./);
    assert.match(html, /data-analysis-guidance/);
    assert.equal(html.match(/Open current retailer/g)?.length ?? 0, 0);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.match(html, /chaussures femme/);
    assert.doesNotMatch(html, /Open current retailer[\s\S]*Open current retailer/);
    const actions = companionRetailerActions(
      [{ sourceId: "breal", websiteUrl: "https://www.breal.net/", selection: { mode: "categories", categoryUrls: [BREAL, "https://www.breal.net/chaussures-femme-sc_020100"] } }],
      "breal",
    );
    assert.equal(actions.primary?.href, BREAL);
    assert.equal(actions.secondary.length, 1);
    assert.equal(actions.secondary[0]?.label, "chaussures femme");
  });
});

describe("guided category selection", () => {
  it("keeps each retailer's search independent and selected categories visible", () => {
    const draft: CreationDraft = {
      id: null,
      name: "tyest",
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      classified: true,
      analysisMethod: "companion",
      sourceIds: ["bonobo", "breal"],
      scopes: {
        bonobo: {
          mode: "categories",
          categories: [
            { categoryKey: "bijoux", displayName: "Bijoux Femme", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null },
            { categoryKey: "robes", displayName: "Robes", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null },
          ],
          selectedKeys: ["bijoux"],
          status: "ready",
        },
        breal: {
          mode: "categories",
          categories: [
            { categoryKey: "bijoux", displayName: "Bijoux", canonicalUrl: BREAL, parentCategoryKey: null, productFamilyCount: null },
          ],
          selectedKeys: ["bijoux"],
          status: "ready",
        },
      },
    };
    const catalog = customerIntelligenceCatalog();
    const html = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: "scope",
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
    assert.match(html, /data-category-search="bonobo"/);
    assert.match(html, /data-category-search="breal"/);
    assert.match(html, /data-selected-categories="bonobo"/);
    assert.match(html, /data-selected-category="bijoux"/);
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /data-creation-actions/);
    assert.match(html, />Back</);
    assert.match(html, />Continue</);
    const merged = mergeDiscoveredCategories(
      draft.scopes.bonobo!.categories,
      ["bijoux"],
      [{ categoryKey: "robes", displayName: "Robes", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null }],
    );
    assert.deepEqual(merged.selectedKeys, ["bijoux"]);
    assert.equal(merged.categories.some((category) => category.categoryKey === "bijoux"), true);
    const sources = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: "sources",
        draft: { ...draft, analysisMethod: "companion", sourceIds: ["bonobo"] },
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
    assert.match(sources, /data-coverage-open="false"/);
    assert.doesNotMatch(sources, /data-coverage-request/);
    assert.match(readFileSync(join(ROOT, "components/monitor/MonitorCreation.tsx"), "utf8"), /max-h-\[36vh\]/);
    assert.match(readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8"), /mergeDiscoveredCategories/);
  });
});
