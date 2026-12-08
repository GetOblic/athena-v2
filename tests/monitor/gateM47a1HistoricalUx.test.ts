import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { HistoryAnalysisCard, type HistoryAnalysisJob } from "../../components/monitor/HistoryAnalysisCard";
import {
  historyActionBarVisible,
  historySelectionCountLabel,
  historySelectionDestination,
  HistorySelectionBar,
} from "../../components/monitor/HistorySelectionBar";
import { historicalResultsTarget, type HistoricalResultsJob } from "../../lib/monitor/monitorNavigation";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";

const ROOT = process.cwd();
const LANGUAGES = ["en", "fr", "es", "it", "de", "pt"] as const;

function visibleText(html: string): string {
  return html
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function buttonOpen(html: string, marker: string): string {
  const at = html.indexOf(marker);
  const start = html.lastIndexOf("<button", at);
  const end = html.indexOf(">", at);
  return html.slice(start, end + 1);
}

function disabledAttribute(html: string, marker: string): boolean {
  return /(?:^|\s)disabled(?:=|\s|>)/.test(buttonOpen(html, marker));
}

function historyJob(overrides: Partial<HistoryAnalysisJob> = {}): HistoryAnalysisJob {
  return {
    id: "job-1",
    monitorId: "monitor-1",
    configurationSnapshot: { name: "Toscane — Bestseller Signals" },
    intelligence: { capabilityId: "BESTSELLER_INTELLIGENCE", compatible: true },
    createdAt: "2026-12-01T09:00:00.000Z",
    completedAt: "2026-12-01T09:10:00.000Z",
    detectedOpportunities: 2,
    progress: {
      status: "completed",
      terminal: true,
      catalogComplete: true,
      categories: ["Robes"],
      wholeCatalog: false,
      familiesAnalyzed: 40,
      coverageClass: "completed_category",
      sources: [],
    },
    ...overrides,
  };
}

function comparisonJob(overrides: Partial<HistoricalResultsJob> = {}): HistoricalResultsJob {
  return {
    id: "job-1",
    monitorId: "monitor-1",
    createdAt: "2026-12-01T09:00:00.000Z",
    status: "completed",
    familiesAnalyzed: 40,
    ...overrides,
  };
}

describe("gate M4.7A.1 historical intelligence UX", () => {
  it("gives each eligible analysis a visible checkbox and an orange selected state", () => {
    const copy = getTenantMessages("en").monitor;
    const idle = renderToStaticMarkup(
      createElement(HistoryAnalysisCard, {
        copy,
        locale: "en",
        job: historyJob(),
        latest: false,
        selected: false,
        designation: null,
        comparable: true,
        onOpen: () => undefined,
        onSelect: () => undefined,
      }),
    );
    assert.match(idle, /type="checkbox"/);
    assert.match(idle, /data-comparison-checkbox/);
    assert.match(idle, /data-comparison-eligible="true"/);
    assert.match(idle, /data-comparison-selected="false"/);
    assert.match(idle, /data-history-selected="false"/);
    assert.match(idle, /Select for comparison/);
    assert.match(idle, /accent-\[#ff6600\]/);
    assert.doesNotMatch(idle, /Open historical results/);
    assert.doesNotMatch(idle, /data-history-open-execution/);
    assert.doesNotMatch(idle, /data-history-view-execution/);
    assert.doesNotMatch(idle, /border-\[#ff6600\] bg-\[#ff6600\]\/10/);

    const selected = renderToStaticMarkup(
      createElement(HistoryAnalysisCard, {
        copy,
        locale: "en",
        job: historyJob(),
        latest: false,
        selected: true,
        designation: copy.history.laterDesignation,
        comparable: true,
        onOpen: () => undefined,
        onSelect: () => undefined,
      }),
    );
    assert.match(selected, /data-comparison-selected="true"/);
    assert.match(selected, /data-history-selected="true"/);
    assert.match(selected, /checked/);
    assert.match(selected, /border-\[#ff6600\] bg-\[#ff6600\]\/10/);
    assert.match(selected, /border-\[#ff6600\] bg-\[#ff6600\]\/20/);
    assert.match(selected, /Selected for comparison/);
    assert.match(selected, /Later analysis/);
    assert.doesNotMatch(selected, /Open historical results/);
    assert.doesNotMatch(selected, /data-history-open-execution/);
    assert.doesNotMatch(selected, /data-history-view-execution/);
  });

  it("explains ineligible executions without a disabled comparison control and keeps execution details", () => {
    const copy = getTenantMessages("en").monitor;
    const cancelled = renderToStaticMarkup(
      createElement(HistoryAnalysisCard, {
        copy,
        locale: "en",
        job: historyJob({
          id: "job-cancel",
          progress: {
            status: "cancelled",
            terminal: true,
            catalogComplete: false,
            categories: [],
            wholeCatalog: false,
            familiesAnalyzed: 10,
            coverageClass: "interrupted",
            sources: [],
          },
        }),
        latest: false,
        selected: false,
        designation: null,
        comparable: false,
        onOpen: () => undefined,
        onSelect: () => undefined,
      }),
    );
    assert.match(cancelled, /data-comparison-eligible="false"/);
    assert.match(cancelled, /data-history-card="job-cancel"/);
    assert.match(cancelled, /data-history-status="cancelled"/);
    assert.match(cancelled, /Cancelled/);
    assert.match(cancelled, /data-history-models="10"/);
    assert.match(cancelled, /This analysis is not eligible for comparison\./);
    assert.match(cancelled, /View execution details/);
    assert.match(cancelled, /data-history-view-execution/);
    assert.match(cancelled, /text-white\/45/);
    assert.match(cancelled, /text-white\/80/);
    assert.doesNotMatch(cancelled, /type="checkbox"/);
    assert.doesNotMatch(cancelled, /data-comparison-checkbox/);
    assert.equal(/<[^>]*\sdisabled(?:=|\s|>)/.test(cancelled), false);
    assert.doesNotMatch(cancelled, /Open historical results/);
    assert.doesNotMatch(cancelled, /Select for comparison/);
    assert.match(cancelled, /data-history-selected="false"/);
    assert.doesNotMatch(cancelled, /data-comparison-selected="true"/);
    assert.doesNotMatch(cancelled, /border-\[#ff6600\] bg-\[#ff6600\]\/20/);
  });

  it("opens one eligible analysis, or the later analysis when two compatible executions are selected", () => {
    const earlier = comparisonJob({ id: "earlier", createdAt: "2026-12-01T09:00:00.000Z" });
    const later = comparisonJob({ id: "later", createdAt: "2026-12-02T09:00:00.000Z", status: "partial", familiesAnalyzed: 4 });
    const jobs = [
      earlier,
      later,
      comparisonJob({ id: "cancelled", status: "cancelled", createdAt: "2026-12-03T09:00:00.000Z" }),
      comparisonJob({ id: "failed", status: "failed", createdAt: "2026-12-04T09:00:00.000Z" }),
      comparisonJob({ id: "running", status: "processing", createdAt: "2026-12-05T09:00:00.000Z" }),
      comparisonJob({ id: "other-monitor", monitorId: "monitor-2", createdAt: "2026-12-06T09:00:00.000Z" }),
    ];
    assert.equal(historicalResultsTarget(jobs, []), null);
    assert.equal(historicalResultsTarget(jobs, ["earlier"]), "earlier");
    assert.equal(historicalResultsTarget(jobs, ["later"]), "later");
    assert.equal(historicalResultsTarget(jobs, ["later", "earlier"]), "later");
    assert.equal(historicalResultsTarget(jobs, ["cancelled"]), null);
    assert.equal(historicalResultsTarget(jobs, ["failed"]), null);
    assert.equal(historicalResultsTarget(jobs, ["running"]), null);
    assert.equal(historicalResultsTarget(jobs, ["earlier", "cancelled"]), null);
    assert.equal(historicalResultsTarget(jobs, ["earlier", "other-monitor"]), null);
    assert.equal(historicalResultsTarget(jobs, ["missing"]), null);
    assert.equal(historicalResultsTarget(jobs, ["earlier", "later", "running"]), null);
  });

  it("uses one persistent bar for one or two selections and keeps it inside the content column", () => {
    const copy = getTenantMessages("en").monitor;
    const none = renderToStaticMarkup(
      createElement(HistorySelectionBar, {
        copy,
        selectedCount: 0,
        canOpen: false,
        canClear: false,
        canEvolve: false,
        reserveFloatingTasks: false,
        onOpen: () => undefined,
        onClear: () => undefined,
        onEvolve: () => undefined,
      }),
    );
    assert.equal(none, "");

    const single = renderToStaticMarkup(
      createElement(HistorySelectionBar, {
        copy,
        selectedCount: 1,
        canOpen: true,
        canClear: true,
        canEvolve: false,
        reserveFloatingTasks: false,
        onOpen: () => undefined,
        onClear: () => undefined,
        onEvolve: () => undefined,
      }),
    );
    assert.match(single, /data-history-action-bar/);
    assert.match(single, /data-history-action-persistent="true"/);
    assert.match(single, /data-history-bar-bounds="content"/);
    assert.match(single, /data-history-bar-placement="bottom"/);
    assert.match(single, /data-history-selected-count="1"/);
    assert.match(single, /1 analysis selected/);
    assert.match(single, /data-history-destination="historical"/);
    assert.match(single, /data-history-primary-action="historical"/);
    assert.match(single, /data-history-open-results/);
    assert.match(single, /View historical intelligence/);
    assert.match(single, /Explore the intelligence captured during this analysis\./);
    assert.match(single, /data-history-selection-guidance/);
    assert.match(buttonOpen(single, "data-history-primary-action"), /bg-\[#ff6600\]/);
    assert.doesNotMatch(buttonOpen(single, "data-history-clear-selection"), /bg-\[#ff6600\]/);
    assert.match(single, /data-history-clear-selection/);
    assert.match(single, /Clear selection/);
    assert.match(single, /z-20/);
    assert.match(single, /left-3 right-3/);
    assert.match(single, /sm:left-6 sm:right-6/);
    assert.match(single, /lg:left-\[calc\(16rem\+2rem\)\]/);
    assert.match(single, /xl:left-\[calc\(16rem\+2\.5rem\)\]/);
    assert.match(single, /lg:right-8/);
    assert.match(single, /xl:right-10/);
    assert.equal(single.split("<button").length - 1, 2);
    assert.doesNotMatch(single, /lg:left-6/);
    assert.doesNotMatch(single, /inset-x-0/);
    assert.doesNotMatch(single, /data-history-compare/);
    assert.doesNotMatch(single, /data-history-view-evolution/);
    assert.doesNotMatch(single, /Compare analyses/);
    assert.doesNotMatch(single, /View market evolution/);
    assert.doesNotMatch(single, /Open historical results/);
    assert.equal(disabledAttribute(single, "data-history-primary-action"), false);
    assert.equal(disabledAttribute(single, "data-history-clear-selection"), false);

    const pair = renderToStaticMarkup(
      createElement(HistorySelectionBar, {
        copy,
        selectedCount: 2,
        canOpen: true,
        canClear: true,
        canEvolve: true,
        reserveFloatingTasks: true,
        onOpen: () => undefined,
        onClear: () => undefined,
        onEvolve: () => undefined,
      }),
    );
    assert.match(pair, /data-history-selected-count="2"/);
    assert.match(pair, /2 analyses selected/);
    assert.match(pair, /data-history-bar-bounds="content"/);
    assert.match(pair, /data-history-bar-placement="clear-floating"/);
    assert.match(pair, /data-floating-collision="prevented"/);
    assert.match(pair, /sticky top-3 z-20/);
    assert.match(pair, /lg:fixed/);
    assert.match(pair, /lg:left-\[calc\(16rem\+2rem\)\]/);
    assert.match(pair, /xl:left-\[calc\(16rem\+2\.5rem\)\]/);
    assert.match(pair, /lg:right-\[calc\(28rem\+3rem\)\]/);
    assert.match(pair, /sm:flex-row/);
    assert.match(pair, /data-history-destination="evolution"/);
    assert.match(pair, /data-history-primary-action="evolution"/);
    assert.match(pair, /data-history-compare/);
    assert.match(pair, /Compare analyses/);
    assert.match(pair, /Compare how your market intelligence has evolved between these analyses\./);
    assert.match(buttonOpen(pair, "data-history-primary-action"), /bg-\[#ff6600\]/);
    assert.equal(pair.split("<button").length - 1, 2);
    assert.equal(pair.split("data-history-primary-action").length - 1, 1);
    assert.doesNotMatch(pair, /data-history-open-results/);
    assert.doesNotMatch(pair, /data-history-view-evolution/);
    assert.doesNotMatch(pair, /Open historical results/);
    assert.doesNotMatch(pair, /View historical intelligence/);
    assert.doesNotMatch(pair, /View market evolution/);
    assert.doesNotMatch(pair, /lg:left-6/);
    assert.equal(disabledAttribute(pair, "data-history-primary-action"), false);
    assert.equal(disabledAttribute(pair, "data-history-clear-selection"), false);

    const tasks = readFileSync(join(ROOT, "components/monitor/FloatingIntelligenceTasks.tsx"), "utf8");
    assert.match(tasks, /z-30/);
    assert.match(tasks, /sm:justify-end/);
    assert.match(tasks, /max-w-md/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const history = workspace.indexOf('location.section === "history"');
    const bar = workspace.indexOf("<HistorySelectionBar");
    const floating = workspace.indexOf("<FloatingIntelligenceTasks");
    assert.equal(history > 0 && bar > history && floating > bar, true);
    assert.equal(workspace.split("<HistorySelectionBar").length - 1, 1);
    assert.match(workspace, /historyActionBarVisible\(location\.section, historySelection\.length\)/);
    assert.doesNotMatch(workspace, /historyActionBarVisible\(location\.section, monitorJobs\.length\)/);
    assert.match(workspace, /historicalResultsTarget\(/);
    assert.match(workspace, /openHistoricalIntelligence\(job\.id\)/);
    assert.match(workspace, /executionEligibleForComparison\(\{ status: job\.status, familiesAnalyzed: job\.progress\.familiesAnalyzed \}\)/);
    assert.equal(historyActionBarVisible("history", 2), true);
    assert.equal(historyActionBarVisible("history", 1), true);
    assert.equal(historyActionBarVisible("history", 0), false);
    assert.equal(historyActionBarVisible("latest", 2), false);
    assert.equal(historyActionBarVisible("evolution", 2), false);
    assert.equal(historySelectionCountLabel(copy.history, 0), "No analyses selected");
    assert.equal(historySelectionCountLabel(copy.history, 1), "1 analysis selected");
    assert.equal(historySelectionCountLabel(copy.history, 2), "2 analyses selected");
    assert.equal(historySelectionDestination(0), null);
    assert.equal(historySelectionDestination(1), "historical");
    assert.equal(historySelectionDestination(2), "evolution");
    assert.equal(historySelectionDestination(3), null);
  });

  it("sends one selection to that execution and two selections to market evolution", () => {
    const bar = readFileSync(join(ROOT, "components/monitor/HistorySelectionBar.tsx"), "utf8");
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const navigation = readFileSync(join(ROOT, "lib/monitor/monitorNavigation.ts"), "utf8");
    assert.equal(bar.split("<button").length - 1, 2);
    assert.match(bar, /onClick=\{comparing \? onEvolve : onOpen\}/);
    assert.doesNotMatch(bar, /copy\.actions\.openHistory/);
    assert.doesNotMatch(bar, /copy\.history\.viewEvolution/);
    assert.match(workspace, /openHistoricalIntelligence\(historyOpenTarget\)/);
    assert.match(workspace, /onEvolve=\{\(\) => openWorkspaceSection\("evolution"\)\}/);
    assert.match(workspace, /current\.length === 2/);
    assert.match(workspace, /baselineJobId: ordered\[0\]\?\.id/);
    assert.match(workspace, /currentJobId: ordered\[1\]\?\.id/);
    assert.match(navigation, /export function historicalResultsTarget/);
    assert.match(navigation, /export function defaultEvolutionSelection/);
    assert.match(navigation, /export function executionEligibleForComparison/);
    assert.match(navigation, /return ordered\[ordered\.length - 1\]\?\.id \?\? null/);
  });

  it("publishes the history selection copy in all six languages", () => {
    const english = getTenantMessages("en").monitor;
    for (const language of LANGUAGES) {
      const copy = getTenantMessages(language).monitor;
      assert.equal(copy.history.selectedCountNone.trim().length > 0, true);
      assert.equal(copy.history.selectedCountOne.trim().length > 0, true);
      assert.match(copy.history.selectedCount, /\{count\}/);
      assert.equal(copy.history.selectedCountNone.includes("{"), false);
      assert.equal(copy.history.selectedCountOne.includes("{"), false);
      assert.equal(copy.history.selectComparison.trim().length > 0, true);
      assert.equal(copy.history.selectedComparison.trim().length > 0, true);
      assert.equal(copy.history.clearComparison.trim().length > 0, true);
      assert.equal(copy.history.clearSelection.trim().length > 0, true);
      assert.equal(copy.history.viewHistoricalIntelligence.trim().length > 0, true);
      assert.equal(copy.history.historicalGuidance.trim().length > 0, true);
      assert.equal(copy.history.compareAnalyses.trim().length > 0, true);
      assert.equal(copy.history.compareGuidance.trim().length > 0, true);
      assert.equal(copy.history.clearSelection.includes("{"), false);
      assert.equal(copy.history.viewHistoricalIntelligence.includes("{"), false);
      assert.equal(copy.history.historicalGuidance.includes("{"), false);
      assert.equal(copy.history.compareAnalyses.includes("{"), false);
      assert.equal(copy.history.compareGuidance.includes("{"), false);
      assert.notEqual(copy.history.viewHistoricalIntelligence, copy.history.compareAnalyses);
      assert.notEqual(copy.history.historicalGuidance, copy.history.compareGuidance);
      assert.equal(copy.history.comparisonIneligible.trim().length > 0, true);
      assert.equal(copy.history.viewExecutionDetails.trim().length > 0, true);
      assert.equal(copy.history.comparisonIneligible.includes("{"), false);
      assert.equal(copy.history.viewExecutionDetails.includes("{"), false);
      assert.equal(copy.actions.openHistory.trim().length > 0, true);
      assert.notEqual(copy.history.viewExecutionDetails, copy.actions.openHistory);
      assert.notEqual(copy.history.viewHistoricalIntelligence, copy.history.viewExecutionDetails);
      assert.equal(historySelectionCountLabel(copy.history, 2).includes("{count}"), false);
      assert.match(historySelectionCountLabel(copy.history, 2), /2/);
      const ineligible = renderToStaticMarkup(
        createElement(HistoryAnalysisCard, {
          copy,
          locale: language,
          job: historyJob({ id: "job-cancel", progress: { ...historyJob().progress, status: "cancelled", familiesAnalyzed: 10 } }),
          latest: false,
          selected: false,
          designation: null,
          comparable: false,
          onOpen: () => undefined,
          onSelect: () => undefined,
        }),
      );
      const visible = visibleText(ineligible);
      assert.equal(visible.includes(copy.history.comparisonIneligible), true);
      assert.equal(visible.includes(copy.history.viewExecutionDetails), true);
      assert.equal(ineligible.includes("type=\"checkbox\""), false);
      const single = visibleText(
        renderToStaticMarkup(
          createElement(HistorySelectionBar, {
            copy,
            selectedCount: 1,
            canOpen: true,
            canClear: true,
            canEvolve: false,
            reserveFloatingTasks: false,
            onOpen: () => undefined,
            onClear: () => undefined,
            onEvolve: () => undefined,
          }),
        ),
      );
      const pair = visibleText(
        renderToStaticMarkup(
          createElement(HistorySelectionBar, {
            copy,
            selectedCount: 2,
            canOpen: true,
            canClear: true,
            canEvolve: true,
            reserveFloatingTasks: false,
            onOpen: () => undefined,
            onClear: () => undefined,
            onEvolve: () => undefined,
          }),
        ),
      );
      assert.equal(single.includes(copy.history.clearSelection), true);
      assert.equal(single.includes(copy.history.viewHistoricalIntelligence), true);
      assert.equal(single.includes(copy.history.historicalGuidance), true);
      assert.equal(single.includes(copy.history.compareAnalyses), false);
      assert.equal(pair.includes(copy.history.compareAnalyses), true);
      assert.equal(pair.includes(copy.history.compareGuidance), true);
      assert.equal(pair.includes(copy.history.viewHistoricalIntelligence), false);
      assert.equal(pair.includes(copy.actions.openHistory), false);
      assert.equal(pair.includes(copy.history.viewEvolution), false);
      if (language !== "en") {
        assert.notEqual(copy.history.selectedCountNone, english.history.selectedCountNone);
        assert.notEqual(copy.history.selectedCountOne, english.history.selectedCountOne);
        assert.notEqual(copy.history.selectedCount, english.history.selectedCount);
        assert.notEqual(copy.history.clearSelection, english.history.clearSelection);
        assert.notEqual(copy.history.viewHistoricalIntelligence, english.history.viewHistoricalIntelligence);
        assert.notEqual(copy.history.historicalGuidance, english.history.historicalGuidance);
        assert.notEqual(copy.history.compareAnalyses, english.history.compareAnalyses);
        assert.notEqual(copy.history.compareGuidance, english.history.compareGuidance);
        assert.notEqual(copy.history.comparisonIneligible, english.history.comparisonIneligible);
        assert.notEqual(copy.history.viewExecutionDetails, english.history.viewExecutionDetails);
        assert.notEqual(copy.actions.openHistory, english.actions.openHistory);
      } else {
        assert.equal(copy.history.comparisonIneligible, "This analysis is not eligible for comparison.");
        assert.equal(copy.history.viewExecutionDetails, "View execution details");
        assert.equal(copy.history.clearSelection, "Clear selection");
        assert.equal(copy.history.viewHistoricalIntelligence, "View historical intelligence");
        assert.equal(copy.history.historicalGuidance, "Explore the intelligence captured during this analysis.");
        assert.equal(copy.history.compareAnalyses, "Compare analyses");
        assert.equal(
          copy.history.compareGuidance,
          "Compare how your market intelligence has evolved between these analyses.",
        );
      }
    }
  });
});
