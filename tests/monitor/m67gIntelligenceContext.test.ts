/**
 * M6.7G displayed-intelligence context and Analysis History successful counts.
 * Stored job counters and observations stay unchanged.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { HistoryAnalysisCard, type HistoryAnalysisJob } from "../../components/monitor/HistoryAnalysisCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { describeResultsScope, monitorCardFigures } from "../../lib/monitor/monitorDashboard";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import type { OrganizationLanguage } from "../../services/organizationLanguage";

const ROOT = join(import.meta.dirname, "../..");
const ORIGINAL = "80c3c48a-2837-476b-85bf-d73a71440e05";
const PARTIAL = "edd938bd-4ba0-488f-b3b8-c0c60927124f";
const FINAL = "2266166f-4ccb-47fc-ae0d-39eb77ad7c1d";
const MONITOR = "pamela-scott-monitor";
const ORIGINAL_CREATED = "2026-12-08T09:00:00.000Z";
const ORIGINAL_COMPLETED = "2026-12-08T09:20:00.000Z";
const PARTIAL_CREATED = "2026-12-09T11:00:00.000Z";
const PARTIAL_COMPLETED = "2026-12-09T11:40:00.000Z";
const FINAL_CREATED = "2026-12-10T15:00:00.000Z";
const FINAL_COMPLETED = "2026-12-10T16:10:00.000Z";
const LOCALES: readonly OrganizationLanguage[] = ["en", "fr", "es", "it", "de", "pt"];

function scopeJob(id: string, createdAt: string) {
  return { id, monitorId: MONITOR, createdAt };
}

function selected(input: {
  id: string;
  createdAt: string;
  completedAt: string;
  status: string;
  retailers?: string[];
}) {
  return {
    id: input.id,
    monitorId: MONITOR,
    createdAt: input.createdAt,
    completedAt: input.completedAt,
    status: input.status,
    configurationSnapshot: { name: "Pamela Scott" },
    progress: {
      wholeCatalog: false,
      categories: ["dresses", "coats-outer-wear"],
      sources: (input.retailers ?? ["Pamela Scott"]).map((retailer) => ({ retailer })),
    },
  };
}

function results(scope: {
  execution: "latest" | "historical";
  retailers: string[];
  executedAt: string;
  status: string;
  categories?: string[];
}) {
  const copy = getTenantMessages("en").monitor;
  return renderToStaticMarkup(
    createElement(IntelligenceResults, {
      copy,
      locale: "en",
      loading: false,
      results: [],
      total: scope.status === "completed" ? 33 : scope.executedAt === ORIGINAL_COMPLETED ? 0 : 29,
      page: 1,
      pageCount: 1,
      level: "all",
      sort: "score",
      website: "",
      category: "",
      maxPrice: "",
      change: "",
      exactScore: null,
      distribution: { exceptional: 1, strong: 1, emerging: 1 },
      filterSources: [],
      filterCategories: [],
      scope: {
        monitorName: "Pamela Scott",
        execution: scope.execution,
        retailers: scope.retailers,
        categories: scope.categories ?? ["Dresses", "Coats & Outerwear"],
        wholeCatalog: false,
        executedAt: scope.executedAt,
        status: scope.status,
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
      selection: "ready",
      modelsAnalyzed: scope.status === "completed" ? 179 : scope.executedAt === ORIGINAL_COMPLETED ? 0 : 159,
      detectedOpportunities: scope.status === "completed" ? 33 : scope.executedAt === ORIGINAL_COMPLETED ? 0 : 29,
    }),
  );
}

function contextBlock(html: string): string {
  const match = html.match(/<section[^>]*data-intelligence-context[\s\S]*?<\/section>/);
  assert.ok(match, "intelligence context block");
  return match[0];
}

function historyJob(input: {
  id: string;
  status: "partial" | "completed";
  processed: number;
  successful: number;
  opportunities: number;
  createdAt: string;
  completedAt: string;
}): HistoryAnalysisJob {
  return {
    id: input.id,
    monitorId: MONITOR,
    configurationSnapshot: { name: "Pamela Scott" },
    intelligence: { capabilityId: "BESTSELLER_INTELLIGENCE", compatible: true },
    createdAt: input.createdAt,
    completedAt: input.completedAt,
    detectedOpportunities: input.opportunities,
    progress: {
      status: input.status,
      terminal: true,
      catalogComplete: input.status === "completed",
      categories: ["Dresses"],
      wholeCatalog: false,
      familiesAnalyzed: input.processed,
      familiesSuccessful: input.successful,
      coverageClass: input.status === "completed" ? null : "partial_sample",
      sources: [
        {
          sourceId: "pamela-scott",
          retailer: "Pamela Scott",
          status: input.status,
          familiesDiscovered: input.processed,
          familiesAnalyzed: input.processed,
          familiesMatching: 0,
          familiesExtracted: 0,
          familiesReused: 0,
          familiesFailed: input.processed - input.successful,
          errorCode: null,
        },
      ],
    },
  };
}

function historyMarkup(job: HistoryAnalysisJob): string {
  return renderToStaticMarkup(
    createElement(HistoryAnalysisCard, {
      copy: getTenantMessages("en").monitor,
      locale: "en",
      job,
      latest: job.id === FINAL,
      selected: false,
      designation: null,
      onOpen: () => undefined,
      onSelect: () => undefined,
    }),
  );
}

describe("M6.7G intelligence context", () => {
  const jobs = [scopeJob(ORIGINAL, ORIGINAL_CREATED), scopeJob(PARTIAL, PARTIAL_CREATED), scopeJob(FINAL, FINAL_CREATED)];

  it("describes the selected execution, including a historical one", () => {
    const latest = describeResultsScope({
      selectedJob: selected({
        id: FINAL,
        createdAt: FINAL_CREATED,
        completedAt: FINAL_COMPLETED,
        status: "completed",
      }),
      jobs,
      fallbackJobId: FINAL,
    });
    assert.equal(latest.execution, "latest");
    assert.equal(latest.executedAt, FINAL_COMPLETED);
    assert.equal(latest.status, "completed");
    assert.deepEqual(latest.categories, ["Dresses", "Coats & Outerwear"]);

    const historical = describeResultsScope({
      selectedJob: selected({
        id: PARTIAL,
        createdAt: PARTIAL_CREATED,
        completedAt: PARTIAL_COMPLETED,
        status: "partial",
        retailers: ["Pamela Scott", "Toscane"],
      }),
      jobs,
      fallbackJobId: FINAL,
    });
    assert.equal(historical.execution, "historical");
    assert.equal(historical.executedAt, PARTIAL_COMPLETED);
    assert.notEqual(historical.executedAt, FINAL_COMPLETED);
    assert.notEqual(historical.executedAt, FINAL_CREATED);
    assert.equal(historical.status, "partial");
    assert.deepEqual(historical.retailers, ["Pamela Scott", "Toscane"]);

    const original = describeResultsScope({
      selectedJob: selected({
        id: ORIGINAL,
        createdAt: ORIGINAL_CREATED,
        completedAt: ORIGINAL_COMPLETED,
        status: "partial",
      }),
      jobs,
      fallbackJobId: FINAL,
    });
    assert.equal(original.execution, "historical");
    assert.equal(original.executedAt, ORIGINAL_COMPLETED);
    assert.equal(original.status, "partial");
  });

  it("gives completed intelligence a distinct Athena Green context and keeps retailer names", () => {
    const html = results({
      execution: "latest",
      retailers: ["Pamela Scott", "Toscane"],
      executedAt: FINAL_COMPLETED,
      status: "completed",
    });
    const block = contextBlock(html);
    assert.match(block, /data-intelligence-context-tone="complete"/);
    assert.match(block, /data-results-execution="latest"/);
    assert.match(block, /var\(--athena-success\)/);
    assert.doesNotMatch(block, /#00d084|#00D084/);
    assert.match(block, /Latest intelligence/);
    assert.match(block, /Bestseller Intelligence/);
    assert.match(block, /data-results-retailer="Pamela Scott"/);
    assert.match(block, /data-results-retailer="Toscane"/);
    assert.match(block, /text-lg font-semibold tracking-tight sm:text-xl text-\[var\(--athena-success\)\]/);
    assert.match(block, />Dresses, Coats &amp; Outerwear</);
    assert.match(block, /data-results-executed-at="2026-12-10T16:10:00.000Z"/);
    assert.match(block, /data-results-status="completed"/);
    assert.match(block, /Completed/);
    assert.match(block, /sm:grid-cols-2/);
    assert.match(block, /sm:text-3xl/);
    assert.match(block, /sm:p-6/);
    assert.match(block, /flex-wrap/);
    assert.match(html, /data-commercial-summary/);
    assert.match(html, /data-commercial-metric="models"/);
    assert.match(html, /data-athena-picks|data-detected-opportunities/);
    const header = readFileSync(join(ROOT, "components/monitor/MonitorContextHeader.tsx"), "utf8");
    assert.match(header, /data-monitor-context-header/);
    assert.match(header, /nav\.lastAnalysis/);
    assert.doesNotMatch(header, /data-intelligence-context|athena-success/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /data-limited-coverage/);
    assert.match(workspace, /limitedCoverage\}[\s\S]*notComprehensiveAnalysis/);
  });

  it("keeps partial intelligence on warning styling instead of a completed green treatment", () => {
    const html = results({
      execution: "historical",
      retailers: ["Pamela Scott"],
      executedAt: PARTIAL_COMPLETED,
      status: "partial",
    });
    const block = contextBlock(html);
    assert.match(block, /data-intelligence-context-tone="warning"/);
    assert.match(block, /data-results-execution="historical"/);
    assert.match(block, /Historical intelligence/);
    assert.match(block, /data-results-executed-at="2026-12-09T11:40:00.000Z"/);
    assert.doesNotMatch(block, /2026-12-10T16:10:00.000Z/);
    assert.match(block, /data-results-status="partial"/);
    assert.match(block, /Partial/);
    assert.match(block, /data-results-retailer="Pamela Scott"/);
    assert.match(block, /text-lg font-semibold tracking-tight sm:text-xl text-white/);
    assert.doesNotMatch(block, /athena-success|#00d084/);
    assert.match(block, /border-amber-200\/35/);
    assert.match(block, /text-amber-100/);
  });

  it("shows successful families in Analysis History and leaves the processed counter stored", () => {
    const partialJob = historyJob({
      id: PARTIAL,
      status: "partial",
      processed: 179,
      successful: 159,
      opportunities: 29,
      createdAt: PARTIAL_CREATED,
      completedAt: PARTIAL_COMPLETED,
    });
    assert.equal(partialJob.progress.familiesAnalyzed, 179);
    const partial = historyMarkup(partialJob);
    assert.match(partial, /data-history-models="159"/);
    assert.match(partial, /data-history-status="partial"/);
    assert.match(partial, /data-history-opportunities="29"/);
    assert.doesNotMatch(partial, /data-history-models="179"/);

    const finalJob = historyJob({
      id: FINAL,
      status: "completed",
      processed: 179,
      successful: 179,
      opportunities: 33,
      createdAt: FINAL_CREATED,
      completedAt: FINAL_COMPLETED,
    });
    const finalHtml = historyMarkup(finalJob);
    assert.match(finalHtml, /data-history-models="179"/);
    assert.match(finalHtml, /data-history-status="completed"/);
    assert.match(finalHtml, /data-history-opportunities="33"/);

    const original = historyMarkup(
      historyJob({
        id: ORIGINAL,
        status: "partial",
        processed: 20,
        successful: 0,
        opportunities: 0,
        createdAt: ORIGINAL_CREATED,
        completedAt: ORIGINAL_COMPLETED,
      }),
    );
    assert.match(original, /data-history-models="0"/);
    assert.match(original, /data-history-status="partial"/);
    assert.match(original, /data-history-opportunities="0"/);

    const card = monitorCardFigures({
      monitorId: MONITOR,
      lastSuccessfulJobId: FINAL,
      jobs: [partialJob, finalJob].map((job) => ({
        id: job.id,
        monitorId: job.monitorId,
        status: job.progress.status,
        createdAt: job.createdAt,
        progress: {
          familiesAnalyzed: job.progress.familiesAnalyzed,
          familiesSuccessful: job.progress.familiesSuccessful,
        },
      })),
    });
    assert.equal(card.modelsAnalyzed, 179);
  });

  it("presents the context and the successful history count in every supported locale", () => {
    const headings = new Set<string>();
    const latestLabels = new Set<string>();
    const historicalLabels = new Set<string>();
    const modelLabels = new Set<string>();
    for (const locale of LOCALES) {
      const copy = getTenantMessages(locale).monitor;
      headings.add(copy.intelligence.resultsView.heading);
      latestLabels.add(copy.intelligence.resultsView.scopeLatest);
      historicalLabels.add(copy.intelligence.resultsView.scopeHistorical);
      modelLabels.add(copy.intelligence.modelsAnalyzed);
      const html = renderToStaticMarkup(
        createElement(IntelligenceResults, {
          copy,
          locale,
          loading: false,
          results: [],
          total: 33,
          page: 1,
          pageCount: 1,
          level: "all",
          sort: "score",
          website: "",
          category: "",
          maxPrice: "",
          change: "",
          exactScore: null,
          distribution: { exceptional: 1, strong: 1, emerging: 1 },
          filterSources: [],
          filterCategories: [],
          scope: {
            monitorName: "Pamela Scott",
            execution: "latest",
            retailers: ["Pamela Scott"],
            categories: ["Dresses"],
            wholeCatalog: false,
            executedAt: FINAL_COMPLETED,
            status: "completed",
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
          modelsAnalyzed: 179,
          detectedOpportunities: 33,
        }),
      );
      const block = contextBlock(html);
      assert.match(block, /var\(--athena-success\)/);
      assert.match(block, new RegExp(copy.intelligence.resultsView.heading));
      assert.match(block, new RegExp(copy.intelligence.resultsView.scopeLatest));
      assert.match(block, /data-results-retailer="Pamela Scott"/);
      assert.match(block, />Dresses</);
      const history = renderToStaticMarkup(
        createElement(HistoryAnalysisCard, {
          copy,
          locale,
          job: historyJob({
            id: PARTIAL,
            status: "partial",
            processed: 179,
            successful: 159,
            opportunities: 29,
            createdAt: PARTIAL_CREATED,
            completedAt: PARTIAL_COMPLETED,
          }),
          latest: false,
          selected: false,
          designation: null,
          onOpen: () => undefined,
          onSelect: () => undefined,
        }),
      );
      assert.match(history, /data-history-models="159"/);
      assert.match(history, new RegExp(copy.intelligence.modelsAnalyzed));
      assert.match(history, new RegExp(copy.jobStatus.partial));
    }
    assert.ok(headings.size >= 5);
    assert.equal(latestLabels.size, 6);
    assert.equal(historicalLabels.size, 6);
    assert.equal(modelLabels.size, 6);
  });
});
