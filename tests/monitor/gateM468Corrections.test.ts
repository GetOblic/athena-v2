import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { HistoryAnalysisCard, type HistoryAnalysisJob } from "../../components/monitor/HistoryAnalysisCard";
import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { selectableCategoryName } from "../../lib/monitor/categoryLabel";
import { applyCategoryDiscoveryResult, discoveryNoticeFor } from "../../lib/monitor/categoryDiscoveryUx";
import { monitorCardFigures, summarizeMarketIntelligence } from "../../lib/monitor/monitorDashboard";
import {
  executionEligibleForComparison,
  floatingTaskVisible,
  opportunityBaselineJob,
  retailerChecklist,
  retailerProgressSummary,
  selectLatestIntelligence,
  terminalTaskDismissal,
  type RetailerEvidence,
} from "../../lib/monitor/monitorNavigation";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { assessCategoryDiscovery, discoverSupportedCategoryLinks } from "../../prototype/monitor/chrome-companion/src/collectionPlan";
import { confirmSynchronizedDiscovery } from "../../prototype/monitor/chrome-companion/src/discoveryControl";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import { compareJobs } from "../../services/monitor/monitorCustomerApi";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { completedCoverage, createFoundation, observationDraft, ORG_A, toscaneConfiguration, USER_A } from "./helpers";

const ROOT = process.cwd();
const LANGUAGES = ["en", "fr", "es", "it", "de", "pt"] as const;

const robes = {
  categoryKey: "robes",
  displayName: "Robes",
  canonicalUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
  parentCategoryKey: null,
  productFamilyCount: null,
};

function creation(scopes: CreationDraft["scopes"]) {
  const draft: CreationDraft = {
    id: null,
    name: "Spring intelligence",
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "companion",
    sourceIds: ["bonobo"],
    scopes,
  };
  return renderToStaticMarkup(
    createElement(MonitorCreation, {
      copy: getTenantMessages("en").monitor,
      locale: "en",
      catalog: customerIntelligenceCatalog(),
      step: "scope",
      draft,
      mixed: false,
      saving: false,
      companionConnected: true,
      companionLink: "connected",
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
      onReloadStoredCategories: () => undefined,
    }),
  );
}

function retailers(statuses: Array<Partial<RetailerEvidence> & Pick<RetailerEvidence, "sourceId" | "retailer" | "status">>): RetailerEvidence[] {
  return statuses.map((source) => ({ familiesAnalyzed: 0, ...source }));
}

function coverage(sources: RetailerEvidence[], status = "cancelled") {
  return retailerChecklist({
    status,
    terminal: true,
    acquisitionMode: "BROWSER_COMPANION",
    companionPhase: null,
    currentSourceId: null,
    sources,
  });
}

describe("gate M4.6.8 corrections", () => {
  it("dismisses only the viewed terminal task after navigation starts", () => {
    assert.equal(terminalTaskDismissal({ phase: "completed", taskId: "job-a", navigationStarted: true }), "job-a");
    assert.equal(terminalTaskDismissal({ phase: "partial", taskId: "job-a", navigationStarted: true }), "job-a");
    assert.equal(terminalTaskDismissal({ phase: "failed", taskId: "job-a", navigationStarted: true }), "job-a");
    assert.equal(terminalTaskDismissal({ phase: "cancelled", taskId: "job-a", navigationStarted: true }), "job-a");
    assert.equal(terminalTaskDismissal({ phase: "completed", taskId: "job-a", navigationStarted: false }), null);
    assert.equal(terminalTaskDismissal({ phase: "browser_collecting", taskId: "job-live", navigationStarted: true }), null);
    const dismissed = new Set<string>();
    const viewed = terminalTaskDismissal({ phase: "cancelled", taskId: "job-a", navigationStarted: true });
    if (viewed) dismissed.add(viewed);
    assert.equal(floatingTaskVisible({ active: false, observedWhileActive: true, dismissed: dismissed.has("job-a") }), false);
    assert.equal(floatingTaskVisible({ active: true, observedWhileActive: true, dismissed: dismissed.has("job-live") }), true);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const tasks = readFileSync(join(ROOT, "components/monitor/FloatingIntelligenceTasks.tsx"), "utf8");
    assert.equal(workspace.match(/setDismissedTaskIds\(/g)?.length, 1);
    assert.match(tasks, /terminalTaskDismissal/);
    assert.match(tasks, /onDismiss\(task\.id\)/);
  });

  it("keeps the eligible intelligence snapshot when a later execution is running or cancelled", () => {
    const jobs = [
      { id: "complete", monitorId: "m", status: "completed", createdAt: "2026-12-01T00:00:00.000Z", progress: { familiesAnalyzed: 100, sources: [] } },
      { id: "partial", monitorId: "m", status: "partial", createdAt: "2026-12-02T00:00:00.000Z", progress: { familiesAnalyzed: 48, sources: [] } },
      { id: "running", monitorId: "m", status: "processing", createdAt: "2026-12-03T00:00:00.000Z", progress: { familiesAnalyzed: 3, sources: [] } },
      { id: "cancelled", monitorId: "m", status: "cancelled", createdAt: "2026-12-04T00:00:00.000Z", progress: { familiesAnalyzed: 10, sources: [] } },
    ];
    assert.equal(opportunityBaselineJob(jobs, { id: "m", lastSuccessfulJobId: "complete" })?.id, "complete");
    assert.equal(selectLatestIntelligence({
      lastSuccessfulJobId: "complete",
      jobs: jobs.map((job) => ({ id: job.id, status: job.status, createdAt: job.createdAt, familiesAnalyzed: job.progress.familiesAnalyzed })),
    }).jobId, "complete");
    const withRun = monitorCardFigures({ monitorId: "m", lastSuccessfulJobId: "complete", jobs });
    assert.equal(withRun.modelsAnalyzed, 100);
    assert.equal(withRun.comprehensive, true);
    const withoutCompleted = jobs.filter((job) => job.id !== "complete");
    assert.equal(opportunityBaselineJob(withoutCompleted, { id: "m", lastSuccessfulJobId: null })?.id, "partial");
    const preserved = monitorCardFigures({ monitorId: "m", lastSuccessfulJobId: null, jobs: withoutCompleted });
    assert.equal(preserved.modelsAnalyzed, 48);
    assert.equal(preserved.limited, true);
    const overview = summarizeMarketIntelligence({
      monitors: [{ id: "m", name: "Spring", lastSuccessfulJobId: null, configuration: { sources: [{ sourceId: "breal", selection: { mode: "whole_catalog" } }] } }],
      jobs: withoutCompleted.map((job) => ({ ...job, completedAt: null })),
    });
    assert.equal(overview.configuredMonitors, 1);
    assert.equal(overview.modelsAnalyzed, preserved.modelsAnalyzed);
    assert.equal(overview.distinctSources, 1);
    const onlyCancelled = monitorCardFigures({
      monitorId: "m",
      lastSuccessfulJobId: null,
      jobs: [jobs[3]!],
    });
    assert.equal(onlyCancelled.modelsAnalyzed, null);
    assert.deepEqual(onlyCancelled.collectedRetailers, []);
  });

  it("distinguishes stored category loading from a confirmed empty catalog", () => {
    const loading = creation({
      bonobo: { mode: "categories", categories: [], selectedKeys: ["robes"], status: "idle", catalogLoad: "pending" },
    });
    assert.match(loading, /data-category-load="pending"/);
    assert.match(loading, /Loading saved categories/);
    assert.doesNotMatch(loading, /Discover categories/);
    assert.doesNotMatch(loading, /data-categories-empty/);
    const empty = creation({
      bonobo: { mode: "categories", categories: [], selectedKeys: [], status: "idle", catalogLoad: "empty" },
    });
    assert.match(empty, /data-category-load="empty"/);
    assert.match(empty, /data-categories-empty="bonobo"/);
    assert.match(empty, /Discover categories/);
    const failed = applyCategoryDiscoveryResult({
      previous: { mode: "categories", categories: [robes], selectedKeys: ["robes"] },
      command: { ok: false, errorCode: "SYNC_UNCONFIRMED", synchronized: false, categoryCount: 0 },
      fetched: null,
    });
    assert.deepEqual(failed.selectedKeys, ["robes"]);
    assert.equal(failed.categories[0]?.displayName, "Robes");
    assert.equal(failed.notice, "retry");
  });

  it("classifies discovery failure from confirmed page evidence", () => {
    const home = "https://www.cache-cache.fr/";
    const bare = assessCategoryDiscovery("<html><title>Cache Cache</title><body></body></html>", home);
    assert.equal(bare.outcome, "unconfirmed");
    const denied = assessCategoryDiscovery(
      "<html><title>Just a moment...</title><body><header></header><nav></nav><main></main></body></html>",
      home,
    );
    assert.equal(denied.outcome, "access_denied");
    const emptyCatalog = assessCategoryDiscovery(
      "<html><title>Cache Cache</title><body><header>Cache Cache</header><nav></nav><main></main></body></html>",
      home,
    );
    assert.equal(emptyCatalog.outcome, "confirmed_empty");
    const confirmedEmpty = confirmSynchronizedDiscovery(
      { ok: false, error: "NONE_FOUND", requestId: "req-1", synchronized: false, categoryCount: 0 },
      "req-1",
    );
    assert.deepEqual(confirmedEmpty, { ok: true, synchronized: false, categoryCount: 0 });
    const unknown = confirmSynchronizedDiscovery(
      { ok: false, error: "SYNC_UNCONFIRMED", requestId: "req-2", synchronized: false, categoryCount: 0 },
      "req-2",
    );
    assert.equal(unknown.ok, false);
    assert.equal(discoveryNoticeFor("NONE_FOUND"), "empty");
    assert.equal(discoveryNoticeFor("ACCESS_DENIED"), "attention");
    assert.equal(discoveryNoticeFor("NAVIGATION_REJECTED"), "interrupted");
    assert.equal(discoveryNoticeFor("CREDENTIAL_EXPIRED"), "reconnect");
    assert.equal(discoveryNoticeFor("REQUEST_TIMEOUT"), "retry");
    const kept = applyCategoryDiscoveryResult({
      previous: { mode: "categories", categories: [robes], selectedKeys: ["robes"] },
      command: { ok: false, errorCode: "SYNC_UNCONFIRMED", synchronized: false, categoryCount: 0 },
      fetched: null,
    });
    assert.notEqual(kept.notice, "empty");
    assert.deepEqual(kept.selectedKeys, ["robes"]);
  });

  it("does not describe unreached retailers as collected after cancellation", () => {
    const before = coverage(retailers([
      { sourceId: "breal", retailer: "Bréal", status: "pending" },
      { sourceId: "bonobo", retailer: "Bonobo", status: "pending" },
      { sourceId: "cache-cache", retailer: "Cache Cache", status: "pending" },
    ]));
    assert.deepEqual(before.map((item) => item.state), ["not_reached", "not_reached", "not_reached"]);
    assert.equal(retailerProgressSummary(before).processed, 0);

    const during = coverage(retailers([
      { sourceId: "breal", retailer: "Bréal", status: "cancelled", discoveredAt: "2026-12-08T12:00:00.000Z" },
      { sourceId: "bonobo", retailer: "Bonobo", status: "cancelled", discoveredAt: "2026-12-08T12:00:00.000Z" },
      { sourceId: "cache-cache", retailer: "Cache Cache", status: "cancelled", discoveredAt: "2026-12-08T12:00:00.000Z" },
    ]));
    assert.deepEqual(during.map((item) => item.state), ["cancelled", "not_reached", "not_reached"]);
    assert.equal(retailerProgressSummary(during).processed, 1);
    assert.equal(retailerProgressSummary(during).failed, 0);

    const after = coverage(retailers([
      { sourceId: "breal", retailer: "Bréal", status: "completed", familiesAnalyzed: 12 },
      { sourceId: "bonobo", retailer: "Bonobo", status: "cancelled", familiesAnalyzed: 0, discoveredAt: "2026-12-08T12:05:00.000Z" },
      { sourceId: "cache-cache", retailer: "Cache Cache", status: "cancelled", familiesAnalyzed: 0, discoveredAt: "2026-12-08T12:05:00.000Z" },
    ]));
    assert.deepEqual(after.map((item) => item.state), ["completed", "cancelled", "not_reached"]);
    const limited = coverage(retailers([
      { sourceId: "breal", retailer: "Bréal", status: "partial", familiesAnalyzed: 4 },
      { sourceId: "bonobo", retailer: "Bonobo", status: "cancelled", familiesAnalyzed: 0 },
      { sourceId: "cache-cache", retailer: "Cache Cache", status: "cancelled", familiesAnalyzed: 0 },
    ]));
    assert.equal(limited[0]?.state, "limited");
    assert.equal(limited[2]?.state, "not_reached");

    const card = monitorCardFigures({
      monitorId: "m",
      lastSuccessfulJobId: null,
      jobs: [
        {
          id: "partial",
          monitorId: "m",
          status: "partial",
          createdAt: "2026-12-02T00:00:00.000Z",
          progress: {
            familiesAnalyzed: 48,
            sources: [
              { sourceId: "breal", retailer: "Bréal", status: "completed", familiesAnalyzed: 48 },
              { sourceId: "bonobo", retailer: "Bonobo", status: "pending", familiesAnalyzed: 0 },
            ],
          },
        },
        {
          id: "cancelled",
          monitorId: "m",
          status: "cancelled",
          createdAt: "2026-12-04T00:00:00.000Z",
          progress: {
            familiesAnalyzed: 10,
            currentSourceId: null,
            sources: during.map((item) => ({
              sourceId: item.sourceId,
              retailer: item.retailer,
              status: "cancelled",
              familiesAnalyzed: 0,
              discoveredAt: "2026-12-08T12:00:00.000Z",
            })),
          },
        },
      ],
    });
    assert.equal(card.modelsAnalyzed, 48);
    assert.deepEqual(card.collectedRetailers, ["Bréal"]);
    assert.equal(card.collectedRetailers.includes("Cache Cache"), false);
  });

  it("rejects cancelled, failed, and active executions in comparison selection and the API", async () => {
    assert.equal(executionEligibleForComparison({ status: "completed", familiesAnalyzed: 40 }), true);
    assert.equal(executionEligibleForComparison({ status: "partial", familiesAnalyzed: 4 }), true);
    assert.equal(executionEligibleForComparison({ status: "cancelled", familiesAnalyzed: 10 }), false);
    assert.equal(executionEligibleForComparison({ status: "failed", familiesAnalyzed: 0 }), false);
    assert.equal(executionEligibleForComparison({ status: "processing", familiesAnalyzed: 2 }), false);
    const copy = getTenantMessages("en").monitor;
    const history: HistoryAnalysisJob = {
      id: "job-cancel",
      monitorId: "m",
      configurationSnapshot: { name: "Spring" },
      progress: {
        status: "cancelled",
        terminal: true,
        catalogComplete: false,
        categories: [],
        wholeCatalog: false,
        familiesAnalyzed: 0,
        acquisitionMode: "BROWSER_COMPANION",
        coverageClass: "interrupted",
        sources: [
          { sourceId: "breal", retailer: "Bréal", status: "cancelled", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0, errorCode: "CANCELLED" },
          { sourceId: "bonobo", retailer: "Bonobo", status: "cancelled", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0, errorCode: "CANCELLED" },
        ],
      },
      createdAt: "2026-12-08T12:00:00.000Z",
      completedAt: "2026-12-08T12:01:00.000Z",
    };
    const html = renderToStaticMarkup(
      createElement(HistoryAnalysisCard, {
        copy,
        locale: "en",
        job: history,
        latest: false,
        selected: false,
        designation: null,
        comparable: false,
        onOpen: () => undefined,
        onSelect: () => undefined,
      }),
    );
    assert.match(html, /data-history-card="job-cancel"/);
    assert.match(html, /data-comparison-eligible="false"/);
    assert.match(html, /Collection cancelled/);
    assert.match(html, /Not reached/);
    assert.doesNotMatch(html, /Collection failed/);

    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const completed = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const completedClaim = await service.claimNextMonitorJob();
    await service.persistMonitorObservations({
      jobId: completedClaim!.job.id,
      claimToken: completedClaim!.job.claimToken!,
      observations: [observationDraft("family-a", 4)],
    });
    await service.finalizeMonitorJob({
      jobId: completedClaim!.job.id,
      claimToken: completedClaim!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(completedClaim!.job),
    });
    const partial = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const partialClaim = await service.claimNextMonitorJob();
    await service.persistMonitorObservations({
      jobId: partialClaim!.job.id,
      claimToken: partialClaim!.job.claimToken!,
      observations: [observationDraft("family-b", 4)],
    });
    await service.finalizeMonitorJob({
      jobId: partialClaim!.job.id,
      claimToken: partialClaim!.job.claimToken!,
      status: "partial",
      sourceCoverage: completedCoverage(partialClaim!.job),
    });
    const compared = await compareJobs(service, { baselineJobId: completed.id, currentJobId: partial.id });
    assert.equal(typeof compared.total, "number");
    const cancelled = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.requestMonitorCancellation({ organizationId: ORG_A, jobId: cancelled.id });
    await assert.rejects(
      () => compareJobs(service, { baselineJobId: completed.id, currentJobId: cancelled.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const failed = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const failedClaim = await service.claimNextMonitorJob();
    await service.finalizeMonitorJob({
      jobId: failedClaim!.job.id,
      claimToken: failedClaim!.job.claimToken!,
      status: "failed",
      sourceCoverage: failedClaim!.job.sourceCoverage,
    });
    await assert.rejects(
      () => compareJobs(service, { baselineJobId: completed.id, currentJobId: failed.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const active = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.claimNextMonitorJob();
    await assert.rejects(
      () => compareJobs(service, { baselineJobId: completed.id, currentJobId: active.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
  });

  it("keeps human category labels and drops embedded stylesheet text", () => {
    const page = "https://www.breal.net/";
    const html = `
      <nav>
        <a href="/robes-femme-sc_010800">Robes<style>.nav{display:block;position:absolute;line-height:1.2}</style></a>
        <a href="/vetements-femme-sc_010100">Vêtements</a>
        <a href="/vestes-femme-sc_010200"><style>.nav{display:block;position:absolute;line-height:20px}</style></a>
      </nav>
    `;
    const links = discoverSupportedCategoryLinks(html, page);
    assert.equal(links.find((link) => link.url.endsWith("/robes-femme-sc_010800"))?.label, "Robes");
    assert.equal(links.find((link) => link.url.endsWith("/vetements-femme-sc_010100"))?.label, "Vêtements");
    const recovered = links.find((link) => link.url.endsWith("/vestes-femme-sc_010200"));
    assert.equal(recovered?.label, "Vestes Femme");
    assert.equal(links.some((link) => /display|position|line-height|\{/.test(link.label)), false);
    assert.equal(selectableCategoryName("display:block;position:absolute;line-height:20px", null), null);
    assert.equal(
      selectableCategoryName("display:block;position:absolute;line-height:20px", "https://www.breal.net/robes-femme-sc_010800"),
      "Robes Femme",
    );
    const assessed = assessCategoryDiscovery(`<html><title>Bréal</title><body><header></header><nav>${html}</nav><main></main></body></html>`, page);
    assert.equal(assessed.outcome, "categories");
    if (assessed.outcome === "categories") {
      assert.equal(assessed.categories.some((category) => /display\s*:/.test(category.label)), false);
    }
  });

  it("publishes the revised customer copy in all six languages", () => {
    const english = getTenantMessages("en").monitor;
    for (const language of LANGUAGES) {
      const copy = getTenantMessages(language).monitor;
      for (const key of ["retailerCancelled"] as const) {
        assert.equal(copy.tasks[key].trim().length > 0, true);
        assert.equal(copy.tasks[key].includes("{"), false);
      }
      for (const key of ["loadingStored", "loadFailed", "loadRetry", "refreshing"] as const) {
        assert.equal(copy.intelligence.discovery[key].trim().length > 0, true);
        assert.equal(copy.intelligence.discovery[key].includes("{"), false);
      }
      if (language !== "en") {
        assert.notEqual(copy.tasks.retailerCancelled, english.tasks.retailerCancelled);
        assert.notEqual(copy.intelligence.discovery.loadingStored, english.intelligence.discovery.loadingStored);
      }
    }
  });
});
