import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { IntelligenceCoverageRequest } from "../../components/monitor/IntelligenceCoverageRequest";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { interpolateTenantMessage } from "../../lib/tenantI18n/interpolate";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";

const SAMPLE: Record<string, string | number> = {
  processed: 1,
  required: 2,
  count: 4,
  completed: 0,
  analyzed: 3,
  discovered: 8,
  previous: "Bonobo",
  retailer: "Bréal",
  retailers: "Bonobo",
  minutes: "1",
  seconds: "30",
  page: "1",
  pages: "4",
};

const INTERPOLATED = [
  ["tasks.retailersProcessed", ["processed", "required"]],
  ["tasks.coverageComplete", ["count"]],
  ["tasks.coverageLimited", ["count"]],
  ["tasks.coverageInterrupted", ["count"]],
  ["tasks.coverageNotReached", ["count"]],
  ["intelligence.collectedRetailers", ["retailers"]],
  ["intelligence.notReachedRetailers", ["retailers"]],
  ["tasks.guideAwaiting", ["retailer"]],
  ["intelligence.discovery.exploring", ["retailer"]],
  ["tasks.openingRetailer", ["retailer"]],
  ["tasks.analyzingRetailer", ["retailer"]],
  ["tasks.guideNextLimited", ["previous", "retailer"]],
  ["tasks.guideNextComplete", ["previous", "retailer"]],
  ["tasks.guideNextFailed", ["previous", "retailer"]],
  ["tasks.collectedProducts", ["count"]],
  ["tasks.analyzedOfDiscovered", ["analyzed", "discovered"]],
  ["tasks.retailersProgress", ["completed", "required"]],
  ["progress.elapsedValue", ["minutes", "seconds"]],
  ["intelligence.selectedCount", ["count"]],
  ["intelligence.methodSwitchRetailers", ["retailers"]],
  ["intelligence.overlapNote", ["count"]],
  ["intelligence.resultsView.opportunityCountOne", ["count"]],
  ["intelligence.resultsView.opportunityCount", ["count"]],
  ["results.page", ["page", "pages"]],
] as const;

const STATIC_PATHS = [
  "tasks.title",
  "tasks.collapse",
  "tasks.expand",
  "tasks.dismiss",
  "tasks.viewIntelligence",
  "tasks.queued",
  "tasks.automatic",
  "tasks.companionRequired",
  "tasks.browserCollecting",
  "tasks.finalizing",
  "tasks.cancellationRequested",
  "tasks.completed",
  "tasks.partial",
  "tasks.failed",
  "tasks.cancelled",
  "tasks.nextQueued",
  "tasks.nextAutomatic",
  "tasks.nextCompanion",
  "tasks.nextCollecting",
  "tasks.nextFinalizing",
  "tasks.nextCancellation",
  "tasks.nextCompleted",
  "tasks.nextPartial",
  "tasks.nextFailed",
  "tasks.nextCancelled",
  "tasks.retailerAwaiting",
  "tasks.retailerInteraction",
  "tasks.retailerCollecting",
  "tasks.retailerCompleted",
  "tasks.retailerLimited",
  "tasks.retailerFailed",
  "tasks.retailerCancelled",
  "tasks.retailerCompleteCoverage",
  "tasks.retailerInterrupted",
  "tasks.retailerInterruptedLimited",
  "tasks.retailerNotReached",
  "tasks.retailerUnknown",
  "tasks.retailerCurrentlyCollecting",
  "tasks.currentRetailer",
  "tasks.continueNextRetailer",
  "tasks.openCurrentRetailer",
  "tasks.openRetailer",
  "tasks.openCategory",
  "tasks.startCollection",
  "tasks.keepOpen",
  "tasks.guideCollecting",
  "tasks.guideFinalizing",
  "tasks.indeterminate",
  "intelligence.limitedCoverage",
  "intelligence.notComprehensiveAnalysis",
  "intelligence.companionConnected",
  "intelligence.companionDisconnected",
  "intelligence.companionRefresh",
  "intelligence.connectCompanion",
  "intelligence.disconnectCompanion",
  "intelligence.selectCategories",
  "intelligence.removeCategory",
  "intelligence.noCategories",
  "intelligence.wholeCatalogSupported",
  "intelligence.browserScope",
  "intelligence.discoverCategories",
  "intelligence.discovery.discovering",
  "intelligence.discovery.refreshing",
  "intelligence.discovery.loadingStored",
  "intelligence.discovery.loadFailed",
  "intelligence.discovery.loadRetry",
  "intelligence.discovery.synchronized",
  "intelligence.discovery.refresh",
  "intelligence.discovery.noneFound",
  "intelligence.discovery.attention",
  "intelligence.discovery.interrupted",
  "intelligence.discovery.reconnect",
  "intelligence.discovery.retry",
  "intelligence.discovery.keepTab",
  "intelligence.discovery.opened",
  "intelligence.loadingHeading",
  "intelligence.loadingSupport",
  "tasks.startingAnalysis",
  "tasks.startingAnalysisSupport",
  "tasks.cancellingAnalysis",
  "tasks.cancellingAnalysisSupport",
  "tasks.loadingIntelligenceHeading",
  "tasks.loadingIntelligenceSupport",
  "intelligence.discovery.attentionNext",
  "intelligence.errors.discoveryFailed",
  "errors.temporary",
  "errors.preparingMonitor",
  "tasks.preparingAnalysis",
  "tasks.preparingNextRetailer",
  "tasks.analysisComplete",
  "tasks.analysisPartial",
  "tasks.analysisInterrupted",
  "tasks.retailerNeedsAttention",
  "tasks.reconnectRequired",
  "tasks.resumeAnalysis",
  "tasks.showRetailer",
  "tasks.attentionResume",
  "tasks.runNewAnalysis",
  "tasks.keepChromeOpen",
  "tasks.analysisManaged",
  "tasks.retailerAccessUnavailable",
  "tasks.retailerAttention",
] as const;

function readPath(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    assert.equal(value !== null && typeof value === "object", true, path);
    return (value as Record<string, unknown>)[key];
  }, root);
}

function valuesFor(placeholders: readonly string[]): Record<string, string | number> {
  return Object.fromEntries(placeholders.map((key) => [key, SAMPLE[key] ?? "sample"]));
}

function progress(patch: Partial<MonitorProgressView>): MonitorProgressView {
  return {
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
      {
        sourceId: "bonobo",
        retailer: "Bonobo",
        status: "partial",
        familiesDiscovered: 139,
        familiesAnalyzed: 139,
        familiesMatching: 0,
        familiesExtracted: 139,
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
    ...patch,
  };
}

function renderSequence(copy: ReturnType<typeof getTenantMessages>["monitor"], prior: "partial" | "completed" | "failed") {
  return renderToStaticMarkup(
    createElement(FloatingIntelligenceTasks, {
      copy,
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
          progress: progress({
            sources: [
              {
                sourceId: "bonobo",
                retailer: "Bonobo",
                status: prior,
                familiesDiscovered: 139,
                familiesAnalyzed: 139,
                familiesMatching: 0,
                familiesExtracted: 139,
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
              selection: { mode: "categories", categoryUrls: ["https://www.breal.net/bijoux-femme-sc_020200"] },
            },
          ],
        },
      ],
    }),
  );
}

function htmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

function assertRendered(html: string, text: string): void {
  assert.equal(html.includes(htmlText(text)), true, text);
}

function walkStrings(value: unknown, path: string): void {
  if (typeof value === "string") {
    assert.ok(value.trim().length > 0, path);
    assert.equal(value.includes("{"), false, path);
    return;
  }
  assert.equal(value !== null && typeof value === "object" && !Array.isArray(value), true, path);
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    walkStrings(child, `${path}.${key}`);
  }
}

describe("runtime monitor dictionary", () => {
  it("keeps interpolation strict when a template is missing", () => {
    assert.throws(
      () => interpolateTenantMessage(undefined as unknown as string, { processed: 1, required: 2 }),
      TypeError,
    );
  });

  it("resolves every M3.8K.2 template through the runtime dictionary loader", () => {
    const englishTasks = Object.keys(getTenantMessages("en").monitor.tasks);
    assert.ok(englishTasks.includes("retailersProcessed"));
    for (const language of ORGANIZATION_LANGUAGES) {
      const monitor = getTenantMessages(language).monitor;
      assert.deepEqual(Object.keys(monitor.tasks), englishTasks, language);
      for (const path of STATIC_PATHS) {
        const value = readPath(monitor, path);
        assert.equal(typeof value, "string", `${language} ${path}`);
        assert.ok((value as string).trim().length > 0, `${language} ${path}`);
      }
      for (const [path, placeholders] of INTERPOLATED) {
        const template = readPath(monitor, path);
        assert.equal(typeof template, "string", `${language} ${path}`);
        const values = valuesFor(placeholders);
        const rendered = interpolateTenantMessage(template as string, values);
        assert.equal(rendered.includes("undefined"), false, `${language} ${path}`);
        for (const key of placeholders) {
          assert.equal((template as string).includes(`{${key}}`), true, `${language} ${path} {${key}}`);
          assert.equal(rendered.includes(`{${key}}`), false, `${language} ${path} leftover {${key}}`);
          assert.match(rendered, new RegExp(String(values[key]).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
        }
      }
      walkStrings(monitor.intelligence.coverageRequest, `${language} intelligence.coverageRequest`);
      const form = renderToStaticMarkup(
        createElement(IntelligenceCoverageRequest, {
          copy: monitor,
          onBackToMonitors: () => undefined,
          onBackToNetwork: () => undefined,
        }),
      );
      assert.match(form, /data-coverage-request/);
      assertRendered(form, monitor.intelligence.coverageRequest.title);
      assertRendered(form, monitor.intelligence.coverageRequest.submit);
    }
  });

  it("renders the floating retailer progression with the runtime dictionary", () => {
    for (const language of ORGANIZATION_LANGUAGES) {
      const copy = getTenantMessages(language).monitor;
      const limited = renderSequence(copy, "partial");
      const complete = renderSequence(copy, "completed");
      const failed = renderSequence(copy, "failed");
      const processed = interpolateTenantMessage(copy.tasks.retailersProcessed, { processed: 1, required: 2 });
      const completeCount = interpolateTenantMessage(copy.tasks.coverageComplete, { count: 0 });
      const limitedCount = interpolateTenantMessage(copy.tasks.coverageLimited, { count: 1 });
      assert.match(limited, /data-retailer-progress/);
      assertRendered(limited, processed);
      assertRendered(limited, limitedCount);
      assert.match(limited, /data-task-header/);
      assertRendered(limited, "Bonobo");
      assertRendered(limited, "Bréal");
      assertRendered(complete, interpolateTenantMessage(copy.tasks.guideNextComplete, { previous: "Bonobo", retailer: "Bréal" }));
      assertRendered(failed, interpolateTenantMessage(copy.tasks.guideNextFailed, { previous: "Bonobo", retailer: "Bréal" }));
      assertRendered(limited, interpolateTenantMessage(copy.tasks.guideNextLimited, { previous: "Bonobo", retailer: "Bréal" }));
      assertRendered(limited, completeCount);
      assert.match(limited, /data-task-state/);
      assert.doesNotMatch(limited, /\{processed\}|\{required\}|\{count\}|\{previous\}|\{retailer\}/);
    }
    const english = renderSequence(getTenantMessages("en").monitor, "partial");
    assert.match(english, /1 of 2 retailers processed/);
    assert.match(english, /0 complete/);
    assert.match(english, /1 limited/);
    assert.match(english, /Intelligence tasks/);
    assert.match(english, /Athena Browser Assistant is needed/);
    assert.match(english, /data-analysis-guidance/);
    assert.match(english, /Athena is continuing with Bréal/);
  });
});
