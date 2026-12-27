import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { describeResultsScope, explicitScopeReady, scopeTextsDiffer } from "../../lib/monitor/monitorDashboard";
import { CUSTOMER_RESULT_CHANGE_FILTERS } from "../../lib/monitor/monitorWorkspaceModel";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import {
  acceptsFutureScoreResult,
  assertServerScoringBoundary,
  assertSupportedScoreType,
  consolidateCurrentOpportunities,
  countQualifyingBestsellerObservations,
  countScoreTiers,
  deriveBestsellerScore,
  intelligenceResultFacets,
  selectIntelligenceFacts,
} from "../../services/monitor/intelligenceScore";
import { resolveCustomerMonitorConfiguration } from "../../services/monitor/intelligenceCreation";
import { resolveColorIdentity } from "../../services/monitor/monitorColorIdentity";
import { readMonitors, readResults } from "../../services/monitor/monitorCustomerApi";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import type { MonitorObservationFact } from "../../services/monitor/monitorResultPage";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createFoundation,
  observationDraft,
  toscaneConfiguration,
} from "./helpers";

const ROOT = process.cwd();

function leafPaths(value: unknown, prefix = ""): string[] {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.keys(value).flatMap((key) => {
    const next = prefix ? `${prefix}.${key}` : key;
    const child = (value as Record<string, unknown>)[key];
    if (child != null && typeof child === "object") return leafPaths(child, next);
    return [next];
  });
}

function fact(input: Partial<MonitorObservationFact> & Pick<MonitorObservationFact, "id">): MonitorObservationFact {
  return {
    sourceId: "toscane",
    familyId: input.id,
    observedAt: "2026-12-02T00:00:00.000Z",
    reused: false,
    thresholdMatch: false,
    publicObservationId: "00000000-0000-4000-8000-000000000099",
    category: "Pantalons",
    priceAmount: "40.00",
    currency: "EUR",
    distinctVariationCount: 2,
    colorPatternIds: ["a", "b"],
    ...input,
  };
}

describe("bestseller score methodology version 1", () => {
  it("maps distinct color and pattern counts and excludes nonqualifying observations", () => {
    assert.equal(deriveBestsellerScore("a", 0), null);
    assert.equal(deriveBestsellerScore("a", 1), null);
    assert.equal(deriveBestsellerScore("a", 2)?.score, 3);
    assert.equal(deriveBestsellerScore("a", 2)?.classificationKey, "emerging");
    assert.equal(deriveBestsellerScore("a", 3)?.score, 4);
    assert.equal(deriveBestsellerScore("a", 3)?.classificationKey, "strong");
    assert.equal(deriveBestsellerScore("a", 4)?.score, 5);
    assert.equal(deriveBestsellerScore("a", 8)?.score, 5);
    assert.equal(deriveBestsellerScore("a", 4)?.methodologyVersion, 1);
    assert.equal(deriveBestsellerScore("a", 4)?.scoreType, "BESTSELLER_SCORE");
    assert.equal(deriveBestsellerScore("a", 4)?.maximumScore, 5);
    assert.equal(deriveBestsellerScore("a", 4)?.derivation, "read_time_current_methodology");
    assert.equal(deriveBestsellerScore("", 4), null);
  });

  it("does not count sizes, lengths, or duplicate variation identifiers", () => {
    const identity = resolveColorIdentity({
      colorPatternIds: ["red", "red", "blue", "blue"],
      colorPatternNames: ["Red", "Red", "Blue", "Blue"],
      sizes: ["S", "M", "L", "XL"],
      lengths: ["32", "34"],
    });
    assert.equal(identity.distinctVariationCount, 2);
    assert.equal(deriveBestsellerScore("dup", identity.distinctVariationCount)?.score, 3);
    const doubled = selectIntelligenceFacts({
      facts: [
        fact({
          id: "11111111-1111-4111-8111-111111111111",
          distinctVariationCount: 2,
          colorPatternIds: ["red", "blue", "red", "blue"],
        }),
      ],
      level: "all",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "score",
    });
    assert.equal(doubled[0]?.score.score, 3);
    assert.equal(countQualifyingBestsellerObservations([{ id: "x", distinctVariationCount: 1 }]), 0);
    assert.equal(countQualifyingBestsellerObservations([{ id: "x", distinctVariationCount: 2 }]), 1);
  });

  it("keeps the scoring boundary on the server and allows a future score type contract", () => {
    const scoring = readFileSync(join(ROOT, "services/monitor/intelligenceScore.ts"), "utf8");
    const contract = readFileSync(join(ROOT, "services/monitor/bestsellerScoreContract.ts"), "utf8");
    assert.match(scoring, /import "server-only"/);
    assert.match(contract, /import "server-only"/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.equal(workspace.includes("intelligenceScore"), false);
    assert.equal(workspace.includes("bestsellerScoreContract"), false);
    assert.equal(acceptsFutureScoreResult({
      scoreType: "PRICING_SCORE",
      methodologyVersion: 1,
      score: 1,
      maximumScore: 5,
      classificationKey: "future",
      observationId: "future",
    }), "PRICING_SCORE");
    assert.throws(
      () => assertSupportedScoreType("PRICING_SCORE"),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SCORE_TYPE",
    );
    const holder = globalThis as { window?: object };
    holder.window = {};
    try {
      assert.throws(() => assertServerScoringBoundary(), /cannot run in a browser/);
    } finally {
      delete holder.window;
    }
  });
});

describe("global intelligence results", () => {
  it("filters, sorts, and totals the complete set before pagination", () => {
    const facts = [
      ...Array.from({ length: 29 }, (_, index) =>
        fact({
          id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
          distinctVariationCount: 2,
          priceAmount: index % 2 === 0 ? "10.00" : "30.00",
          observedAt: `2026-12-02T00:${String(index).padStart(2, "0")}:00.000Z`,
        }),
      ),
      fact({
        id: "00000000-0000-4000-8000-000000000030",
        distinctVariationCount: 6,
        priceAmount: "20.00",
        observedAt: "2026-12-01T00:00:00.000Z",
      }),
    ];
    const ordered = selectIntelligenceFacts({
      facts,
      level: "all",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "score",
    });
    assert.equal(ordered.length, 30);
    assert.equal(ordered[0]?.score.score, 5);
    assert.equal(ordered[1]?.score.score, 3);
    const strong = selectIntelligenceFacts({
      facts,
      level: "strong_exceptional",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "score",
    });
    assert.equal(strong.length, 1);
    const priced = selectIntelligenceFacts({
      facts: [
        fact({ id: "00000000-0000-4000-8000-000000000003", priceAmount: "30.00", distinctVariationCount: 4 }),
        fact({ id: "00000000-0000-4000-8000-000000000001", priceAmount: "10.00", distinctVariationCount: 4 }),
        fact({ id: "00000000-0000-4000-8000-000000000002", priceAmount: "20.00", distinctVariationCount: 4 }),
        fact({ id: "00000000-0000-4000-8000-000000000004", priceAmount: null, distinctVariationCount: 4 }),
      ],
      level: "all",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "price_asc",
    });
    assert.deepEqual(
      priced.map((item) => item.fact.priceAmount),
      ["10.00", "20.00", "30.00", null],
    );
    const high = selectIntelligenceFacts({
      facts: priced.map((item) => item.fact),
      level: "exceptional",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "price_desc",
    });
    assert.deepEqual(
      high.map((item) => item.fact.priceAmount),
      ["30.00", "20.00", "10.00", null],
    );
    const tied = selectIntelligenceFacts({
      facts: [
        fact({ id: "00000000-0000-4000-8000-0000000000b0", distinctVariationCount: 4, observedAt: "2026-12-02T00:00:00.000Z" }),
        fact({ id: "00000000-0000-4000-8000-0000000000a0", distinctVariationCount: 4, observedAt: "2026-12-02T00:00:00.000Z" }),
      ],
      level: "all",
      website: null,
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      sort: "score",
    });
    assert.deepEqual(tied.map((item) => item.fact.id), [
      "00000000-0000-4000-8000-0000000000a0",
      "00000000-0000-4000-8000-0000000000b0",
    ]);
  });

  it("derives scores for stored observations without rewriting history or crossing tenants", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Historical signals", minimum: 4 }),
    });
    const queued = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    await service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [
        observationDraft("kept-one", 1, { imageUrl: null }),
        observationDraft("kept-two", 2),
        observationDraft("kept-four", 4, { priceAmount: "12.00" }),
      ],
    });
    await service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const before = await service.listMonitorObservations(ORG_A, queued.id);
    const signature = before.map((observation) => ({
      id: observation.id,
      thresholdMatch: observation.thresholdMatch,
      count: observation.payload.distinctVariationCount,
      ids: observation.payload.colorPatternIds,
    }));
    const page = await readResults(service, queued.id, new URLSearchParams({ sort: "score" }));
    assert.equal(page.total, 2);
    assert.deepEqual(page.distribution, { exceptional: 1, strong: 0, emerging: 1 });
    assert.deepEqual(page.facets.sources.map((source) => source.id), ["toscane"]);
    assert.deepEqual(page.facets.categories, [{ sourceId: "toscane", value: "Pantalons" }]);
    assert.equal(page.results[0]?.score.score, 5);
    assert.equal(page.results[1]?.score.score, 3);
    assert.equal(page.pageCount, 1);
    assert.equal(JSON.stringify(page.results).includes("distinctVariationCount"), false);
    assert.equal(JSON.stringify(page.results).includes("colorPattern"), false);
    assert.equal(JSON.stringify(page.results).includes("thresholdMatch"), false);
    assert.equal(JSON.stringify(page.job).includes("criterion"), false);
    const stored = await service.getMonitorJob(ORG_A, queued.id);
    assert.equal(stored.configurationSnapshot.criterion.minimum, 4);
    assert.equal(stored.configurationSnapshot.criterion.id, "distinctColorPatternCount");
    const after = await service.listMonitorObservations(ORG_A, queued.id);
    assert.deepEqual(
      after.map((observation) => ({
        id: observation.id,
        thresholdMatch: observation.thresholdMatch,
        count: observation.payload.distinctVariationCount,
        ids: observation.payload.colorPatternIds,
      })),
      signature,
    );
    await assert.rejects(
      () => service.listMonitorObservationFacts(ORG_B, queued.id),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
    await assert.rejects(
      () => readResults(service, queued.id, new URLSearchParams({ scoreType: "PRICING_SCORE" })),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SCORE_TYPE",
    );
    const exact = await readResults(service, queued.id, new URLSearchParams({ score: "5" }));
    assert.equal(exact.total, 1);
    assert.equal(exact.results.length, 1);
    assert.equal(exact.results[0]?.score.score, 5);
    assert.deepEqual(exact.distribution, { exceptional: 1, strong: 0, emerging: 1 });
    const priced = await readResults(service, queued.id, new URLSearchParams({ maxPrice: "20" }));
    assert.equal(priced.total, 1);
    assert.deepEqual(priced.distribution, { exceptional: 1, strong: 0, emerging: 0 });
    await assert.rejects(
      () => readResults(service, queued.id, new URLSearchParams({ score: "2" })),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const monitors = await readMonitors(service);
    assert.equal(monitors.monitors[0]?.detectedOpportunities, 2);
    assert.notEqual(monitors.monitors[0]?.detectedOpportunities, 20);
    assert.deepEqual(monitors.monitors[0]?.scoreDistribution, { exceptional: 1, strong: 0, emerging: 1 });
    assert.equal(monitors.overview.complete, true);
    assert.equal(monitors.overview.detectedOpportunities, 2);
    assert.equal(monitors.overview.overlappingFamilies, 0);
    assert.deepEqual(monitors.overview.distribution, { exceptional: 1, strong: 0, emerging: 1 });

    const free = createFoundation({ plans: { [ORG_A]: "free" } });
    await assert.rejects(
      () => readResults(free.service, queued.id, new URLSearchParams()),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
  });

  it("keeps completed opportunity figures when a later analysis fails", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Baseline preservation", minimum: 4 }),
    });
    const first = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    await service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [
        observationDraft("kept-one", 1, { imageUrl: null }),
        observationDraft("kept-two", 2),
        observationDraft("kept-four", 4, { priceAmount: "12.00" }),
      ],
    });
    await service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const failed = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const failedClaim = await service.claimNextMonitorJob();
    await service.finalizeMonitorJob({
      jobId: failedClaim!.job.id,
      claimToken: failedClaim!.job.claimToken!,
      status: "failed",
      sourceCoverage: failedClaim!.job.sourceCoverage,
    });
    const saved = await service.getMonitor(ORG_A, monitor.id);
    assert.equal(saved?.lastSuccessfulJobId, first.id);
    assert.notEqual(saved?.lastSuccessfulJobId, failed.id);
    const monitors = await readMonitors(service);
    assert.equal(monitors.monitors[0]?.detectedOpportunities, 2);
    assert.equal(monitors.overview.detectedOpportunities, 2);
  });
});

describe("intelligence presentation", () => {
  it("rejects an empty category selection and requires an explicit entire catalog", async () => {
    assert.equal(explicitScopeReady({ mode: "categories", selectedCount: 0, wholeCatalogSupported: true }), false);
    assert.equal(explicitScopeReady({ mode: "whole_catalog", selectedCount: 0, wholeCatalogSupported: true }), true);
    assert.equal(explicitScopeReady({ mode: "whole_catalog", selectedCount: 0, wholeCatalogSupported: false }), false);
    assert.equal(scopeTextsDiffer("Entire catalog", "Jeans Femme"), true);
    assert.equal(scopeTextsDiffer("Jeans Femme", "Jeans Femme"), false);
    await assert.rejects(
      async () =>
        resolveCustomerMonitorConfiguration({
          configuration: {
            version: 1,
            name: "Empty categories",
            industryId: "fashion-apparel",
            capabilityId: "BESTSELLER_INTELLIGENCE",
            sources: [
              {
                sourceId: "toscane",
                websiteUrl: "https://toscane-boutique.fr/",
                selection: { mode: "categories", categoryUrls: [] },
              },
            ],
          },
          existing: null,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_CONFIGURATION",
    );
  });

  it("renders the score, a missing image, differing scopes, and six languages", () => {
    const card = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "obs",
          sourceId: "breal",
          retailer: "Bréal",
          productName: "Jean droit",
          category: "jeans-femme",
          priceAmount: "39.00",
          currency: "EUR",
          observedAt: "2026-12-02T10:00:00.000Z",
          productUrl: "https://www.breal.net/jean",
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
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
      }),
    );
    assert.match(card, /data-image-fallback/);
    assert.match(card, /Strong signal/);
    assert.match(card, /Athena Bestseller Score/);
    assert.match(card, /data-score="4"/);
    assert.doesNotMatch(card, /distinct|variation count|colorPattern/i);
    const dashboard = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 1, modelsAnalyzed: 80, distinctSources: 1 },
        cards: [
          {
            id: "breal",
            name: "Bréal denim",
            capability: "Bestseller Intelligence",
            retailers: "Bréal",
            scope: "Entire catalog",
            executionScope: "Jeans Femme",
            status: "Completed",
            statusCode: "completed",
            lastAnalysis: "2 Dec 2026",
            modelsAnalyzed: 80,
            detectedOpportunities: 17,
          },
        ],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(dashboard, /Entire catalog/);
    assert.match(dashboard, /Jeans Femme/);
    assert.match(dashboard, /Detected opportunities/);
    assert.match(dashboard, />17</);
    assert.match(dashboard, />80</);
    assert.doesNotMatch(dashboard, />20</);
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const canonical = leafPaths(en.monitor.intelligence.resultsView);
    assert.deepEqual(
      dictionaries.map((messages) => messages.nav.monitorSubtitle),
      [
        "Market intelligence",
        "Intelligence de marché",
        "Inteligencia de mercado",
        "Intelligence di mercato",
        "Marktintelligenz",
        "Inteligência de mercado",
      ],
    );
    for (const messages of dictionaries) {
      assert.deepEqual(leafPaths(messages.monitor.intelligence.resultsView), canonical);
      assert.equal(messages.monitor.intelligence.resultsView.emptyBody.includes("fail"), false);
      for (const path of canonical) {
        const value = path.split(".").reduce<unknown>((current, key) => {
          return current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined;
        }, messages.monitor.intelligence.resultsView);
        assert.equal(typeof value, "string");
        assert.ok((value as string).trim().length > 0, path);
      }
    }
    assert.notEqual(fr.monitor.intelligence.resultsView.classExceptional, en.monitor.intelligence.resultsView.classExceptional);
    assert.notEqual(fr.monitor.intelligence.resultsView.resetFilters, en.monitor.intelligence.resultsView.resetFilters);
    assert.notEqual(de.monitor.intelligence.resultsView.scopeHistorical, en.monitor.intelligence.resultsView.scopeHistorical);
  });
});

function businessQuery(facts: ReturnType<typeof fact>[]) {
  return {
    facts,
    website: null as string | null,
    category: null as string | null,
    maxPrice: null as number | null,
    observedAfter: null as string | null,
    change: null,
    changesByObservationId: new Map(),
  };
}

describe("consolidated current opportunities", () => {
  it("counts each monitor's latest execution once and collapses shared product families", () => {
    const shared = fact({
      id: "00000000-0000-4000-8000-000000000101",
      sourceId: "bonobo",
      familyId: "shared-family",
      distinctVariationCount: 4,
    });
    const earlierShared = fact({
      id: "00000000-0000-4000-8000-000000000102",
      sourceId: "bonobo",
      familyId: "shared-family",
      distinctVariationCount: 2,
    });
    const onlyFirst = fact({
      id: "00000000-0000-4000-8000-000000000103",
      sourceId: "toscane",
      familyId: "toscane-only",
      distinctVariationCount: 3,
    });
    const repeated = fact({
      id: "00000000-0000-4000-8000-000000000104",
      sourceId: "breal",
      familyId: "breal-repeat",
      distinctVariationCount: 2,
    });
    const repeatedAgain = fact({
      id: "00000000-0000-4000-8000-000000000105",
      sourceId: "breal",
      familyId: "breal-repeat",
      distinctVariationCount: 2,
    });
    const unqualified = fact({
      id: "00000000-0000-4000-8000-000000000106",
      sourceId: "toscane",
      familyId: "not-current",
      distinctVariationCount: 1,
    });
    const consolidated = consolidateCurrentOpportunities([
      {
        monitorId: "monitor-a",
        executedAt: "2026-12-02T10:00:00.000Z",
        facts: [shared, onlyFirst, unqualified],
      },
      {
        monitorId: "monitor-b",
        executedAt: "2026-12-06T10:00:00.000Z",
        facts: [earlierShared],
      },
      {
        monitorId: "monitor-c",
        executedAt: "2026-12-04T10:00:00.000Z",
        facts: [repeated, repeatedAgain],
      },
    ]);
    assert.equal(consolidated.overlappingFamilies, 1);
    assert.equal(consolidated.detectedOpportunities, 4);
    assert.deepEqual(consolidated.distribution, { exceptional: 0, strong: 1, emerging: 3 });
    const withoutHistory = consolidateCurrentOpportunities([
      {
        monitorId: "monitor-a",
        executedAt: "2026-12-06T10:00:00.000Z",
        facts: [onlyFirst],
      },
    ]);
    assert.deepEqual(withoutHistory, {
      detectedOpportunities: 1,
      distribution: { exceptional: 0, strong: 1, emerging: 0 },
      overlappingFamilies: 0,
    });
  });
});

describe("results selection state", () => {
  const base = {
    copy: en.monitor,
    locale: "en",
    loading: false,
    results: [],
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
    distribution: { exceptional: 0, strong: 0, emerging: 0 },
    filterSources: [],
    filterCategories: [],
    scope: {
      monitorName: null,
      execution: "unavailable" as const,
      retailers: [],
      categories: [],
      wholeCatalog: false,
      executedAt: null,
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
    monitors: [{ id: "breal", name: "Bréal denim" }],
    onMonitor: () => undefined,
  };

  it("does not present a missing selection as an empty analysis", () => {
    const unselected = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...base, selection: "unselected", selectedMonitorId: null }),
    );
    assert.match(unselected, /data-results-monitor-selector/);
    assert.match(unselected, /data-results-selection="unselected"/);
    assert.match(unselected, /Select a monitor/);
    assert.doesNotMatch(unselected, /No qualifying opportunities/);
    const unanalyzed = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...base, selection: "unanalyzed", selectedMonitorId: "breal" }),
    );
    assert.match(unanalyzed, /data-results-selection="unanalyzed"/);
    assert.match(unanalyzed, /Not analyzed yet/);
    assert.doesNotMatch(unanalyzed, /No qualifying opportunities/);
    const emptyAnalysis = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...base,
        selection: "ready",
        selectedMonitorId: "breal",
        scope: { ...base.scope, monitorName: "Bréal denim", execution: "latest", retailers: ["Bréal"] },
      }),
    );
    assert.match(emptyAnalysis, /data-results-selection="ready"/);
    assert.match(emptyAnalysis, /data-intelligence-empty/);
    assert.match(emptyAnalysis, /No qualifying opportunities/);
    const insufficient = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...base,
        selection: "ready",
        selectedMonitorId: "breal",
        modelsAnalyzed: 0,
        scope: {
          ...base.scope,
          monitorName: "Bréal denim",
          execution: "latest",
          retailers: ["Bréal"],
          status: "partial",
        },
      }),
    );
    assert.match(insufficient, /Insufficient acquisition evidence/);
    assert.match(insufficient, /No products could be analyzed during this execution/);
    assert.doesNotMatch(insufficient, /No qualifying opportunities/);
    const completeEmpty = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...base,
        selection: "ready",
        selectedMonitorId: "breal",
        modelsAnalyzed: 4,
        scope: {
          ...base.scope,
          monitorName: "Bréal denim",
          execution: "latest",
          retailers: ["Bréal"],
          status: "completed",
        },
      }),
    );
    assert.match(completeEmpty, /No qualifying opportunities/);
    assert.doesNotMatch(completeEmpty, /Insufficient acquisition evidence/);
    const partialWithProducts = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...base,
        selection: "ready",
        selectedMonitorId: "breal",
        modelsAnalyzed: 3,
        scope: {
          ...base.scope,
          monitorName: "Bréal denim",
          execution: "latest",
          retailers: ["Bréal"],
          status: "partial",
        },
      }),
    );
    assert.match(partialWithProducts, /No qualifying opportunities/);
    assert.doesNotMatch(partialWithProducts, /Insufficient acquisition evidence/);
  });
});

describe("results corrections", () => {
  it("counts every score tier before pagination and under business filters", () => {
    const facts = Array.from({ length: 30 }, (_, index) =>
      fact({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        distinctVariationCount: index === 0 ? 4 : index < 4 ? 3 : 2,
        priceAmount: index < 2 ? "10.00" : "80.00",
        category: index % 2 === 0 ? "Pantalons" : "robes-femme-sc_010800",
        sourceId: index % 2 === 0 ? "toscane" : "bonobo",
      }),
    );
    const complete = countScoreTiers(businessQuery(facts));
    assert.deepEqual(complete, { exceptional: 1, strong: 3, emerging: 26 });
    assert.equal(complete.exceptional + complete.strong + complete.emerging, 30);
    const priced = countScoreTiers({ ...businessQuery(facts), maxPrice: 20 });
    assert.deepEqual(priced, { exceptional: 1, strong: 1, emerging: 0 });
    const sourced = countScoreTiers({ ...businessQuery(facts), website: "bonobo" });
    assert.equal(sourced.exceptional, 0);
    assert.equal(sourced.strong + sourced.emerging, 15);
    const exact = selectIntelligenceFacts({
      ...businessQuery(facts),
      level: "exceptional",
      exactScore: 3,
      sort: "score",
    });
    assert.equal(exact.length, 26);
    assert.equal(exact.every((item) => item.score.score === 3), true);
    assert.deepEqual(countScoreTiers(businessQuery(facts)), complete);
    const facets = intelligenceResultFacets(facts);
    assert.deepEqual(facets.sources.map((source) => source.id), ["bonobo", "toscane"]);
    assert.equal(facets.categories.some((category) => category.value.includes("sc_")), true);
  });

  it("pages the selected execution without using the page as the tier count", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Paged signals" }),
    });
    const queued = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    const observations = [
      observationDraft("exceptional", 4, { priceAmount: "15.00" }),
      ...Array.from({ length: 25 }, (_, index) => observationDraft(`emerging-${index}`, 2, { priceAmount: index < 3 ? "12.00" : "90.00" })),
    ];
    await service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: observations.slice(0, 20),
    });
    await service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: observations.slice(20),
    });
    await service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const page = await readResults(service, queued.id, new URLSearchParams({ page: "1", sort: "score" }));
    assert.equal(page.results.length, 24);
    assert.equal(page.total, 26);
    assert.deepEqual(page.distribution, { exceptional: 1, strong: 0, emerging: 25 });
    const emerging = await readResults(service, queued.id, new URLSearchParams({ score: "3" }));
    assert.equal(emerging.total, 25);
    assert.equal(emerging.results.every((result) => result.score.score === 3), true);
    assert.deepEqual(emerging.distribution, { exceptional: 1, strong: 0, emerging: 25 });
    const priced = await readResults(service, queued.id, new URLSearchParams({ maxPrice: "20", score: "5" }));
    assert.equal(priced.total, 1);
    assert.deepEqual(priced.distribution, { exceptional: 1, strong: 0, emerging: 3 });
  });

  it("keeps results on one execution and names that scope", () => {
    const bonoboLatest = {
      id: "bonobo-new",
      monitorId: "monitor-bonobo",
      createdAt: "2026-12-02T14:31:30.000Z",
      configurationSnapshot: { name: "Bonobo — Bestseller Signals" },
      progress: {
        wholeCatalog: false,
        categories: ["robes-femme-sc_010800"],
        sources: [{ retailer: "Bonobo" }],
      },
    };
    const jobs = [
      { id: "cache-new", monitorId: "monitor-cache", createdAt: "2026-12-02T14:52:41.000Z" },
      { id: "bonobo-new", monitorId: "monitor-bonobo", createdAt: "2026-12-02T14:31:30.000Z" },
      { id: "bonobo-old", monitorId: "monitor-bonobo", createdAt: "2026-12-01T09:00:00.000Z" },
    ];
    const latest = describeResultsScope({ selectedJob: bonoboLatest, jobs });
    assert.equal(latest.execution, "latest");
    assert.equal(latest.monitorName, "Bonobo — Bestseller Signals");
    assert.deepEqual(latest.retailers, ["Bonobo"]);
    assert.deepEqual(latest.categories, ["Robes Femme"]);
    assert.equal(latest.categories.join(" ").includes("sc_"), false);
    const historical = describeResultsScope({
      selectedJob: {
        ...bonoboLatest,
        id: "bonobo-old",
        createdAt: "2026-12-01T09:00:00.000Z",
        configurationSnapshot: { name: "Bonobo — Bestseller Signals" },
      },
      jobs,
    });
    assert.equal(historical.execution, "historical");
    assert.deepEqual(historical.retailers, ["Bonobo"]);
    assert.equal(JSON.stringify(historical).includes("Cache Cache"), false);
  });

  it("uses source and category selectors, exact tiers, and hides threshold filters", () => {
    const resultsSource = readFileSync(join(ROOT, "components/monitor/IntelligenceResults.tsx"), "utf8");
    assert.doesNotMatch(resultsSource, /Bonobo|Cache Cache|Bréal|Breal|Toscane/);
    assert.doesNotMatch(resultsSource, /<datalist|type="text"/);
    assert.deepEqual(
      [...CUSTOMER_RESULT_CHANGE_FILTERS],
      ["rising_signal", "declining_signal", "new_opportunity", "stable_signal", "newly_observed", "price_change"],
    );
    const view = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [],
        total: 14,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "score",
        website: "bonobo",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: 5,
        distribution: { exceptional: 1, strong: 2, emerging: 11 },
        filterSources: [
          { id: "bonobo", name: "Bonobo" },
          { id: "cache-cache", name: "Cache Cache" },
        ],
        filterCategories: [
          { sourceId: "bonobo", value: "robes-femme-sc_010800" },
          { sourceId: "cache-cache", value: "jeans-femme-sc_020100" },
        ],
        scope: {
          monitorName: "Bonobo — Bestseller Signals",
          execution: "latest",
          retailers: ["Bonobo"],
          categories: ["Robes Femme"],
          wholeCatalog: false,
          executedAt: "2026-12-02T14:31:30.000Z",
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
        historicalComparisonAvailable: true,
      }),
    );
    assert.match(view, /data-results-selection="ready"/);
    assert.match(view, /data-results-monitor/);
    assert.match(view, /Bonobo — Bestseller Signals/);
    assert.match(view, /data-results-execution="latest"/);
    assert.match(view, /Latest intelligence/);
    assert.match(view, /data-results-retailers/);
    assert.match(view, />Robes Femme</);
    assert.doesNotMatch(view, />Jeans Femme</);
    assert.doesNotMatch(view, />robes-femme-sc_010800</);
    assert.match(view, /data-score-tier="5"/);
    assert.match(view, /data-tier-count="1"/);
    assert.match(view, /data-tier-count="2"/);
    assert.match(view, /data-tier-count="11"/);
    assert.match(view, /data-opportunity-count="14"/);
    assert.match(view, /aria-pressed="true"/);
    assert.match(view, /Reset filters/);
    assert.match(view, /Show all/);
    assert.match(view, /Rising signal/);
    assert.match(view, /All opportunities/);
    assert.doesNotMatch(view, /Crossed the threshold|Fell below the threshold|Included from shared intelligence|Variation added|Variation removed/);
    assert.equal(view.includes("value=\"bonobo\""), true);
    assert.equal(view.includes("value=\"cache-cache\""), true);
  });
});

function ensureDom(): HTMLElement {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: window });
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: window.document });
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: window.navigator });
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.MutationObserver = window.MutationObserver;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return window.document.getElementById("root")!;
}

describe("runtime image fallback", () => {
  it("replaces a failed retailer image without a broken icon or black void", async () => {
    const container = ensureDom();
    const root: Root = createRoot(container);
    const card = {
      observationId: "obs",
      sourceId: "cache-cache",
      retailer: "Cache Cache",
      productName: "Jean wide leg",
      category: "jeans-femme-sc_020100",
      priceAmount: "39.00",
      currency: "EUR",
      observedAt: "2026-12-02T10:00:00.000Z",
      productUrl: "https://www.cache-cache.fr/jean",
      imageUrl: "https://www.cache-cache.fr/on/demandware.static/example.jpg",
      score: {
        scoreType: "BESTSELLER_SCORE" as const,
        methodologyVersion: 1,
        score: 5 as const,
        maximumScore: 5 as const,
        classificationKey: "exceptional" as const,
        derivation: "read_time_current_methodology" as const,
      },
      changes: [],
    };
    await act(async () => {
      root.render(
        createElement(IntelligenceProductCard, {
          card,
          copy: en.monitor.intelligence.resultsView,
          locale: "en",
          imageUnavailable: en.monitor.states.imageUnavailable,
          openProduct: en.monitor.results.openProduct,
          observedAt: en.monitor.results.observedAt,
          changeLabels: en.monitor.changes,
        }),
      );
    });
    const image = container.querySelector("img");
    assert.ok(image);
    assert.match(image?.className ?? "", /object-contain/);
    assert.ok(container.querySelector("[data-product-portrait]"));
    await act(async () => {
      image?.dispatchEvent(new window.Event("error"));
    });
    assert.equal(container.querySelector("img"), null);
    const fallback = container.querySelector("[data-image-fallback]");
    assert.ok(fallback);
    assert.match(fallback?.textContent ?? "", /Image unavailable/);
    assert.doesNotMatch(fallback?.className ?? "", /bg-black/);
    await act(async () => {
      root.unmount();
    });
  });

  it("filters an exact tier from the card and restores every qualifying opportunity", async () => {
    const container = ensureDom();
    const root: Root = createRoot(container);
    const chosen: Array<number | null> = [];
    let reset = false;
    await act(async () => {
      root.render(
        createElement(IntelligenceResults, {
          copy: en.monitor,
          locale: "en",
          loading: false,
          results: [],
          total: 55,
          page: 1,
          pageCount: 3,
          level: "all",
          sort: "score",
          website: "",
          category: "",
          maxPrice: "",
          change: "",
          exactScore: null,
          distribution: { exceptional: 11, strong: 13, emerging: 31 },
          filterSources: [{ id: "cache-cache", name: "Cache Cache" }],
          filterCategories: [{ sourceId: "cache-cache", value: "Jeans femme" }],
          scope: {
            monitorName: "Cache Cache — Bestseller Signals",
            execution: "historical",
            retailers: ["Cache Cache"],
            categories: ["Jeans femme"],
            wholeCatalog: false,
            executedAt: "2026-12-02T14:52:41.000Z",
          },
          onLevel: () => undefined,
          onSort: () => undefined,
          onWebsite: () => undefined,
          onCategory: () => undefined,
          onMaxPrice: () => undefined,
          onChange: () => undefined,
          onExactScore: (score) => {
            chosen.push(score);
          },
          onApply: () => undefined,
          onReset: () => {
            reset = true;
          },
          onPage: () => undefined,
        }),
      );
    });
    assert.match(container.querySelector("[data-results-execution]")?.getAttribute("data-results-execution") ?? "", /historical/);
    assert.match(container.textContent ?? "", /Historical intelligence/);
    assert.match(container.textContent ?? "", /55 opportunities/);
    const tier = container.querySelector("[data-score-tier='4']");
    assert.equal(tier?.getAttribute("data-tier-count"), "13");
    await act(async () => {
      tier?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("[data-score-show-all]")?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("[data-reset-filters]")?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(chosen, [4, null]);
    assert.equal(reset, true);
    await act(async () => {
      root.unmount();
    });
  });
});
