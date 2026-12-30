import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { MonitorWorkspace } from "../../components/monitor/MonitorWorkspace";
import {
  classifyFloatingTask,
  collectedProductCount,
  companionGuidanceLinks,
  createLocation,
  creationReturnLocation,
  defaultEvolutionSelection,
  determinateFamilyProgress,
  floatingTaskResultJobId,
  floatingTaskVisible,
  jobsForMonitor,
  latestIntelligencePresentation,
  selectLatestIntelligence,
  monitorHasActiveExecution,
  monitorSwitchClearsScopedState,
  networkLocation,
  opportunityBaselineJob,
  overviewLocation,
  parseMonitorLocation,
  preferredExpandedTaskId,
  preserveWorkspaceCommercialQa,
  serializeMonitorLocation,
  workspaceLocation,
  type FloatingTaskInput,
} from "../../lib/monitor/monitorNavigation";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";

const ROOT = process.cwd();

function progress(patch: Partial<MonitorProgressView> = {}): MonitorProgressView {
  return {
    jobId: "job-1",
    monitorId: "monitor-1",
    status: "processing",
    terminal: false,
    catalogComplete: false,
    elapsedSeconds: 12,
    currentSourceId: "toscane",
    currentRetailer: "Toscane",
    phase: "discover",
    categories: ["Robes"],
    wholeCatalog: false,
    familiesDiscovered: 0,
    familiesAnalyzed: 0,
    familiesMatching: 0,
    familiesExtracted: 0,
    familiesReused: 0,
    familiesFailed: 0,
    acquisitionMode: "SERVER",
    coverageClass: null,
    companionPhase: null,
    sources: [],
    ...patch,
  };
}

function taskInput(patch: Partial<FloatingTaskInput> = {}): FloatingTaskInput {
  return {
    status: "processing",
    terminal: false,
    catalogComplete: false,
    acquisitionMode: "SERVER",
    companionPhase: null,
    phase: "discover",
    coverageClass: null,
    cancellationRequested: false,
    familiesDiscovered: 0,
    familiesAnalyzed: 0,
    ...patch,
  };
}

describe("contextual monitor navigation", () => {
  it("opens on Overview and reaches Intelligence Network without the retired tabs", () => {
    const html = renderToStaticMarkup(createElement(MonitorWorkspace, { messages: en, locale: "en" }));
    assert.match(html, /aria-selected="true"[^>]*>Overview/);
    assert.match(html, /Intelligence Network/);
    assert.equal(html.match(/data-new-monitor/g)?.length, 1);
    assert.equal(html.match(/New Monitor/g)?.length, 1);
    assert.match(html, /data-monitor-dashboard/);
    assert.doesNotMatch(html, /Active Searches|My Monitors|data-results-monitor-selector/);
    const network = parseMonitorLocation(serializeMonitorLocation(networkLocation(true)));
    assert.deepEqual(network, { surface: "network", request: true });
    assert.equal(serializeMonitorLocation(overviewLocation()), "");
  });

  it("shows one New Monitor CTA on Overview and Intelligence Network, and none during creation", () => {
    const overview = renderToStaticMarkup(createElement(MonitorWorkspace, { messages: en, locale: "en" }));
    assert.equal(overview.match(/data-new-monitor/g)?.length, 1);
    assert.match(overview, /data-monitor-dashboard/);
    assert.doesNotMatch(overview, /data-network-close/);

    const network = renderToStaticMarkup(
      createElement(MonitorWorkspace, {
        messages: en,
        locale: "en",
        initialLocation: networkLocation(false),
      }),
    );
    assert.equal(network.match(/data-new-monitor/g)?.length, 1);
    assert.match(network, /aria-selected="true"[^>]*>Intelligence Network/);
    assert.doesNotMatch(network, /data-network-close|>Close</);

    const creating = renderToStaticMarkup(
      createElement(MonitorWorkspace, {
        messages: en,
        locale: "en",
        initialLocation: createLocation(null),
      }),
    );
    assert.equal(creating.match(/data-new-monitor/g)?.length ?? 0, 0);
    assert.doesNotMatch(creating, /data-new-monitor/);
    assert.match(creating, /aria-selected="true"[^>]*>Overview/);
  });

  it("keeps a selected monitor across contextual destinations and drops it when the monitor changes", () => {
    const latest = workspaceLocation("monitor-a", "latest", null);
    const evolution = workspaceLocation("monitor-a", "evolution", null);
    const history = workspaceLocation("monitor-a", "history", "job-9");
    const latestLocation = parseMonitorLocation(serializeMonitorLocation(latest));
    const evolutionLocation = parseMonitorLocation(serializeMonitorLocation(evolution));
    assert.equal(latestLocation.surface, "workspace");
    assert.equal(evolutionLocation.surface === "workspace" && evolutionLocation.section, "evolution");
    const restored = parseMonitorLocation(serializeMonitorLocation(history));
    assert.equal(restored.surface === "workspace" && restored.monitorId, "monitor-a");
    assert.equal(restored.surface === "workspace" && restored.section, "history");
    assert.equal(restored.surface === "workspace" && restored.jobId, "job-9");
    assert.equal(monitorSwitchClearsScopedState("monitor-a", "monitor-a"), false);
    assert.equal(monitorSwitchClearsScopedState("monitor-a", "monitor-b"), true);
    assert.equal(monitorSwitchClearsScopedState(null, "monitor-b"), false);
    assert.deepEqual(parseMonitorLocation("?surface=create&edit=monitor-a"), createLocation("monitor-a"));
    const current = "?surface=workspace&monitor=monitor-a&commercialQa=1";
    const evolutionSearch = preserveWorkspaceCommercialQa(current, evolution, true);
    assert.match(evolutionSearch, /section=evolution/);
    assert.match(evolutionSearch, /commercialQa=1/);
    const historySearch = preserveWorkspaceCommercialQa(evolutionSearch, history, true);
    assert.match(historySearch, /section=history/);
    assert.match(historySearch, /commercialQa=1/);
    const latestSearch = preserveWorkspaceCommercialQa("?surface=workspace&monitor=monitor-a", latest, true);
    assert.match(latestSearch, /commercialQa=1/);
    assert.doesNotMatch(latestSearch, /section=/);
    assert.equal(preserveWorkspaceCommercialQa(current, overviewLocation(), true), "");
    assert.equal(
      preserveWorkspaceCommercialQa(current, evolution, false),
      "?surface=workspace&monitor=monitor-a&section=evolution",
    );
  });

  it("restores network-origin creation from the address and returns there on cancel", () => {
    const capability = createLocation(null, {
      origin: "network",
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    const source = createLocation(null, {
      origin: "network",
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      sourceId: "bonobo",
    });
    assert.deepEqual(parseMonitorLocation(serializeMonitorLocation(capability)), capability);
    assert.deepEqual(parseMonitorLocation(serializeMonitorLocation(source)), source);
    assert.equal(serializeMonitorLocation(createLocation("monitor-a")), "?surface=create&edit=monitor-a");
    assert.deepEqual(creationReturnLocation(source), networkLocation(false));
    assert.deepEqual(creationReturnLocation(createLocation(null)), overviewLocation());
    const html = renderToStaticMarkup(
      createElement(MonitorWorkspace, {
        messages: en,
        locale: "en",
        initialLocation: source,
      }),
    );
    assert.match(html, /aria-selected="true"[^>]*>Intelligence Network/);
    assert.doesNotMatch(html, /data-new-monitor/);
    assert.match(html, /data-monitor-workspace/);
  });

  it("scopes history and market evolution to the selected monitor", () => {
    const jobs = [
      { id: "a1", monitorId: "a", status: "completed", catalogComplete: true, createdAt: "2026-12-01T00:00:00.000Z", coverageClass: null },
      { id: "a2", monitorId: "a", status: "completed", catalogComplete: true, createdAt: "2026-12-03T00:00:00.000Z", coverageClass: null },
      { id: "a-partial", monitorId: "a", status: "partial", catalogComplete: false, createdAt: "2026-12-04T00:00:00.000Z", coverageClass: "partial_sample" as const },
      { id: "b1", monitorId: "b", status: "completed", catalogComplete: true, createdAt: "2026-12-05T00:00:00.000Z", coverageClass: null },
    ];
    assert.deepEqual(jobsForMonitor(jobs, "a").map((job) => job.id), ["a1", "a2", "a-partial"]);
    assert.deepEqual(defaultEvolutionSelection(jobs, "a"), ["a1", "a2"]);
    assert.equal(defaultEvolutionSelection(jobs.filter((job) => job.id !== "a1"), "a"), null);
    assert.deepEqual(defaultEvolutionSelection(jobs, "b"), null);
  });

  it("distinguishes not analyzed, in progress, empty, partial, and qualifying results", () => {
    assert.equal(latestIntelligencePresentation({ selectedJob: null, activeExecution: false, resultCount: null }), "not_analyzed");
    assert.equal(latestIntelligencePresentation({ selectedJob: null, activeExecution: true, resultCount: 0 }), "in_progress");
    assert.equal(
      latestIntelligencePresentation({
        selectedJob: { status: "completed", terminal: true, catalogComplete: true },
        activeExecution: false,
        resultCount: 0,
      }),
      "empty",
    );
    assert.equal(
      latestIntelligencePresentation({
        selectedJob: { status: "completed", terminal: true, catalogComplete: true },
        activeExecution: true,
        resultCount: 4,
      }),
      "results",
    );
    assert.equal(
      latestIntelligencePresentation({
        selectedJob: { status: "partial", terminal: true, catalogComplete: false },
        activeExecution: false,
        resultCount: 2,
      }),
      "partial",
    );
    assert.deepEqual(
      selectLatestIntelligence({
        lastSuccessfulJobId: null,
        jobs: [
          {
            id: "zero-partial",
            status: "partial",
            createdAt: "2026-12-07T00:00:00.000Z",
            familiesAnalyzed: 0,
          },
        ],
      }),
      { jobId: null, authority: "none", newerPartialJobId: null },
    );
    assert.equal(
      latestIntelligencePresentation({
        selectedJob: { status: "completed", terminal: true, catalogComplete: true },
        activeExecution: false,
        resultCount: null,
      }),
      "results",
    );
  });

  it("shows real family progress and keeps every active execution visible while navigating", () => {
    assert.equal(classifyFloatingTask(taskInput({ status: "queued" })), "queued");
    assert.equal(classifyFloatingTask(taskInput()), "automatic");
    assert.equal(
      classifyFloatingTask(taskInput({ acquisitionMode: "BROWSER_COMPANION", companionPhase: "awaiting" })),
      "companion_required",
    );
    assert.equal(
      classifyFloatingTask(taskInput({ acquisitionMode: "BROWSER_COMPANION", companionPhase: "collecting" })),
      "browser_collecting",
    );
    assert.equal(
      classifyFloatingTask(taskInput({ phase: "extract", familiesDiscovered: 10, familiesAnalyzed: 10 })),
      "finalizing",
    );
    assert.equal(classifyFloatingTask(taskInput({ cancellationRequested: true })), "cancellation_requested");
    assert.equal(
      classifyFloatingTask(taskInput({ status: "completed", terminal: true, catalogComplete: true })),
      "completed",
    );
    assert.equal(
      classifyFloatingTask(taskInput({ status: "partial", terminal: true, coverageClass: "partial_sample" })),
      "partial",
    );
    assert.equal(
      classifyFloatingTask(taskInput({ status: "failed", terminal: true, coverageClass: "interrupted" })),
      "failed",
    );
    assert.equal(
      classifyFloatingTask(taskInput({ status: "cancelled", terminal: true, coverageClass: "interrupted" })),
      "cancelled",
    );
    assert.equal(classifyFloatingTask(taskInput({ status: "blocked", terminal: true })), "failed");
    assert.equal(
      collectedProductCount(
        taskInput({ acquisitionMode: "BROWSER_COMPANION", companionPhase: "collecting", familiesAnalyzed: 4 }),
      ),
      4,
    );
    assert.equal(
      collectedProductCount(taskInput({ acquisitionMode: "BROWSER_COMPANION", companionPhase: "awaiting", familiesAnalyzed: 4 })),
      null,
    );
    assert.equal(collectedProductCount(taskInput({ phase: "extract", familiesDiscovered: 8, familiesAnalyzed: 3 })), null);
    assert.equal(floatingTaskResultJobId({ phase: "completed", jobId: "job-done" }), "job-done");
    assert.equal(floatingTaskResultJobId({ phase: "partial", jobId: "job-partial" }), "job-partial");
    assert.equal(floatingTaskResultJobId({ phase: "failed", jobId: "job-failed" }), null);
    assert.equal(floatingTaskResultJobId({ phase: "cancelled", jobId: "job-cancelled" }), null);
    assert.equal(
      monitorHasActiveExecution(
        [
          { monitorId: "m1", status: "processing" },
          { monitorId: "m2", status: "completed" },
        ],
        "m1",
      ),
      true,
    );
    assert.equal(monitorHasActiveExecution([{ monitorId: "m2", status: "completed" }], "m2"), false);
    const baselineJobs = [
      { id: "done", monitorId: "m", status: "completed", createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "later-failed", monitorId: "m", status: "failed", createdAt: "2026-12-06T00:00:00.000Z" },
      { id: "other", monitorId: "n", status: "completed", createdAt: "2026-12-07T00:00:00.000Z" },
    ];
    assert.equal(opportunityBaselineJob(baselineJobs, { id: "m", lastSuccessfulJobId: "done" })?.id, "done");
    assert.equal(opportunityBaselineJob(baselineJobs, { id: "m", lastSuccessfulJobId: null })?.id, "done");
    assert.equal(opportunityBaselineJob(baselineJobs, { id: "missing", lastSuccessfulJobId: null }), null);
    assert.deepEqual(
      determinateFamilyProgress(taskInput({ phase: "extract", familiesDiscovered: 8, familiesAnalyzed: 3 })),
      { analyzed: 3, discovered: 8 },
    );
    assert.equal(determinateFamilyProgress(taskInput({ phase: "discover", familiesDiscovered: 8, familiesAnalyzed: 3 })), null);
    assert.equal(floatingTaskVisible({ active: true, observedWhileActive: true, dismissed: false }), true);
    assert.equal(floatingTaskVisible({ active: false, observedWhileActive: true, dismissed: false }), true);
    assert.equal(floatingTaskVisible({ active: false, observedWhileActive: true, dismissed: true }), false);
    assert.equal(floatingTaskVisible({ active: false, observedWhileActive: false, dismissed: false }), false);
    assert.equal(
      preferredExpandedTaskId([
        { id: "server", phase: "automatic" },
        { id: "browser", phase: "companion_required" },
      ]),
      "browser",
    );
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.equal(workspace.match(/setInterval\(/g)?.length, 1);
    assert.match(workspace, /\/api\/monitor\/jobs\/\$\{jobId\}\/cancel/);
    assert.doesNotMatch(workspace, /data-results-monitor-selector|onMonitor=/);
  });

  it("renders companion guidance and multiple floating tasks from execution fixtures", () => {
    const html = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: false,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-browser",
            monitorId: "monitor-1",
            monitorName: "Toscane dresses",
            capability: "Bestseller Intelligence",
            retailer: "Toscane",
            active: true,
            cancellationRequested: false,
            progress: progress({
              acquisitionMode: "BROWSER_COMPANION",
              companionPhase: "awaiting",
              jobId: "job-browser",
            }),
            sources: [
              {
                sourceId: "toscane",
                websiteUrl: "https://toscane.example",
                selection: { mode: "categories", categoryUrls: ["https://toscane.example/robes"] },
              },
              {
                sourceId: "bonobo",
                websiteUrl: "https://bonobo.example",
                selection: { mode: "categories", categoryUrls: ["https://bonobo.example/jeans"] },
              },
            ],
          },
          {
            id: "job-server",
            monitorId: "monitor-2",
            monitorName: "Bonobo denim",
            capability: "Bestseller Intelligence",
            retailer: "Bonobo",
            active: true,
            cancellationRequested: false,
            progress: progress({
              jobId: "job-server",
              monitorId: "monitor-2",
              phase: "extract",
              familiesDiscovered: 8,
              familiesAnalyzed: 3,
              currentRetailer: "Bonobo",
            }),
            sources: [],
          },
        ],
      }),
    );
    assert.match(html, /data-floating-tasks/);
    assert.match(html, /data-task-phase="companion_required"/);
    assert.match(html, /data-task-phase="automatic"/);
    assert.match(html, /data-companion-guidance/);
    assert.doesNotMatch(html, /data-companion-link=/);
    assert.match(html, /data-retailer-action="unavailable"/);
    assert.doesNotMatch(html, /https:\/\/toscane\.example\/robes/);
    assert.doesNotMatch(html, /bonobo\.example/);
    assert.match(html, /data-retailer-checklist/);
    assert.match(html, /data-retailer-current="false"/);
    assert.doesNotMatch(html, /data-retailer-current="true"/);
    assert.match(html, /0 of 2 retailers/);
    assert.match(html, /Awaiting collection/);
    assert.doesNotMatch(html, /Browser interaction required/);
    assert.match(html, /Later/);
    assert.match(html, /Connect to Athena/);
    assert.match(html, /bg-\[#ff6600\]/);
    assert.match(html, /data-task-capability/);
    assert.match(html, /Bestseller Intelligence/);
    assert.match(html, /data-task-retailer/);
    assert.match(html, /Retailer: Toscane/);
    assert.match(html, /data-task-next/);
    assert.match(html, /data-task-progress="determinate"/);
    assert.match(html, /3 of 8 products processed/);
    assert.doesNotMatch(html, /minimum of|distinct color|estimated time|familiesMatching|threshold|scraping|adapter|claim token/i);
    assert.deepEqual(
      companionGuidanceLinks([
        { websiteUrl: "https://bonobo.example", selection: { mode: "whole_catalog" } },
      ]),
      [{ href: "https://bonobo.example", kind: "retailer" }],
    );
    assert.deepEqual(
      companionGuidanceLinks(
        [
          { sourceId: "bonobo", websiteUrl: "https://bonobo.example", selection: { mode: "categories", categoryUrls: ["https://bonobo.example/robes"] } },
          { sourceId: "breal", websiteUrl: "https://breal.example", selection: { mode: "categories", categoryUrls: ["https://breal.example/jeans"] } },
        ],
        "breal",
      ),
      [{ href: "https://breal.example/jeans", kind: "category" }],
    );
    assert.deepEqual(
      companionGuidanceLinks([
        { sourceId: "bonobo", websiteUrl: "https://bonobo.example", selection: { mode: "categories", categoryUrls: ["https://bonobo.example/robes"] } },
        { sourceId: "breal", websiteUrl: "https://breal.example", selection: { mode: "categories", categoryUrls: ["https://breal.example/jeans"] } },
      ]),
      [{ href: "https://bonobo.example/robes", kind: "category" }],
    );
    const done = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-done",
            monitorId: "monitor-1",
            monitorName: "Toscane dresses",
            capability: "Bestseller Intelligence",
            retailer: "Toscane",
            active: false,
            cancellationRequested: false,
            progress: progress({ status: "completed", terminal: true, catalogComplete: true }),
            sources: [],
          },
        ],
      }),
    );
    assert.match(done, /data-task-phase="completed"/);
    assert.match(done, /text-emerald-300/);
    assert.match(done, /View intelligence/);
    assert.match(done, /Dismiss/);
    assert.match(done, /This analysis is ready/);
    assert.doesNotMatch(done, /Cancel active search/);
    assert.doesNotMatch(done, /Cancel analysis/);
    const collecting = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-collecting",
            monitorId: "monitor-1",
            monitorName: "Bonobo",
            capability: "Bestseller Intelligence",
            retailer: "Bonobo",
            active: true,
            cancellationRequested: false,
            progress: progress({
              acquisitionMode: "BROWSER_COMPANION",
              companionPhase: "collecting",
              phase: "extract",
              familiesDiscovered: 4,
              familiesAnalyzed: 4,
              familiesMatching: 2,
              currentRetailer: "Bonobo",
            }),
            sources: [
              {
                sourceId: "bonobo",
                websiteUrl: "https://bonobo.example",
                selection: { mode: "categories", categoryUrls: ["https://bonobo.example/robes"] },
              },
            ],
          },
        ],
      }),
    );
    assert.match(collecting, /data-retailer-state="collecting"/);
    assert.match(collecting, /data-task-phase="browser_collecting"/);
    assert.match(collecting, /data-task-collected/);
    assert.match(collecting, /4 products collected/);
    assert.match(collecting, /Cancel analysis/);
    assert.match(collecting, /Currently collecting/);
    assert.doesNotMatch(collecting, /Cancel active search/);
    assert.doesNotMatch(collecting, /data-task-bar="determinate"/);
    assert.doesNotMatch(collecting, /familiesMatching|threshold|2 of 4/);
    const cancelled = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-cancelled",
            monitorId: "monitor-1",
            monitorName: "Cache Cache",
            capability: "Bestseller Intelligence",
            retailer: "Cache Cache",
            active: false,
            cancellationRequested: true,
            progress: progress({ status: "cancelled", terminal: true, coverageClass: "interrupted" }),
            sources: [],
          },
        ],
      }),
    );
    assert.match(cancelled, /data-task-phase="cancelled"/);
    assert.match(cancelled, /Analysis cancelled/);
    assert.match(cancelled, /earlier completed intelligence is still available/);
    assert.doesNotMatch(cancelled, /text-rose-300/);
  });

  it("translates the new navigation and task copy in six languages", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const navigationKeys = Object.keys(en.monitor.navigation);
    const taskKeys = Object.keys(en.monitor.tasks);
    assert.ok(navigationKeys.length >= 16);
    assert.ok(taskKeys.length >= 16);
    for (const messages of dictionaries) {
      assert.deepEqual(Object.keys(messages.monitor.navigation), navigationKeys);
      assert.deepEqual(Object.keys(messages.monitor.tasks), taskKeys);
      for (const value of [...Object.values(messages.monitor.navigation), ...Object.values(messages.monitor.tasks)]) {
        assert.equal(typeof value, "string");
        assert.ok(value.trim().length > 0);
      }
      assert.match(messages.monitor.tasks.analyzedOfDiscovered, /\{analyzed\}/);
      assert.match(messages.monitor.tasks.analyzedOfDiscovered, /\{discovered\}/);
      assert.match(messages.monitor.tasks.collectedProducts, /\{count\}/);
      assert.match(messages.monitor.tasks.retailersProgress, /\{completed\}/);
      assert.match(messages.monitor.tasks.retailersProgress, /\{required\}/);
      assert.doesNotMatch(
        Object.values(messages.monitor.tasks).join(" "),
        /scraping|ingestion|claim token|adapter|threshold/i,
      );
    }
    assert.notEqual(fr.monitor.navigation.overview, en.monitor.navigation.overview);
    assert.notEqual(es.monitor.navigation.latest, en.monitor.navigation.latest);
    assert.notEqual(itMessages.monitor.navigation.evolution, en.monitor.navigation.evolution);
    assert.notEqual(de.monitor.navigation.history, en.monitor.navigation.history);
    assert.notEqual(pt.monitor.tasks.companionRequired, en.monitor.tasks.companionRequired);
    assert.doesNotMatch(readFileSync(join(ROOT, "components/monitor/MonitorContextHeader.tsx"), "utf8"), /My Monitors|Active Searches/);
  });
});
