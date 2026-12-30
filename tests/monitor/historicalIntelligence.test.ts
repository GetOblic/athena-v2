import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { HistoryAnalysisCard } from "../../components/monitor/HistoryAnalysisCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MarketEvolution } from "../../components/monitor/MarketEvolution";
import { formatOpportunityCount } from "../../lib/monitor/intelligenceResult";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { evolveHistoricalScores, methodologiesCompatible } from "../../services/monitor/historicalIntelligence";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { compareJobs, readJob, readResults } from "../../services/monitor/monitorCustomerApi";
import { createMonitorService } from "../../services/monitor/monitorService";
import type { MonitorJob, MonitorSourceCoverage } from "../../services/monitor/monitorTypes";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createClock,
  createFoundation,
  observationDraft,
  toscaneConfiguration,
} from "./helpers";

const FORBIDDEN_KEYS = [
  "distinctVariationCount",
  "colorPatternIds",
  "colorPatternNames",
  "thresholdMatch",
  "thresholdCrossedUp",
  "thresholdCrossedDown",
  "variationsAdded",
  "variationsRemoved",
  "criterionMinimum",
  "storedThresholdMatch",
  "familiesReused",
  "familiesExtracted",
  "familiesMatching",
  "forceFresh",
];

function collectKeys(value: unknown, keys: Set<string>) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    keys.add(key);
    collectKeys(child, keys);
  }
}

function assertRedacted(value: unknown) {
  const keys = new Set<string>();
  collectKeys(value, keys);
  for (const key of FORBIDDEN_KEYS) {
    assert.equal(keys.has(key), false, key);
  }
}

async function finishJob(input: {
  service: ReturnType<typeof createFoundation>["service"];
  monitorId: string;
  drafts: ReturnType<typeof observationDraft>[];
  status?: "completed" | "partial";
  coverage?: (job: MonitorJob) => MonitorSourceCoverage[];
  coverageClass?: "partial_sample" | "completed_category";
}) {
  const queued = await input.service.enqueueMonitorJob({
    organizationId: ORG_A,
    monitorId: input.monitorId,
  });
  const claimed = await input.service.claimNextMonitorJob();
  assert.equal(claimed?.job.id, queued.id);
  for (let offset = 0; offset < input.drafts.length; offset += 20) {
    await input.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: input.drafts.slice(offset, offset + 20),
    });
  }
  const coverage = (input.coverage ?? completedCoverage)(claimed!.job);
  return input.service.finalizeMonitorJob({
    jobId: claimed!.job.id,
    claimToken: claimed!.job.claimToken!,
    status: input.status ?? "completed",
    sourceCoverage: coverage,
    progress: {
      ...claimed!.job.progress,
      coverageClass: input.coverageClass ?? "completed_category",
    },
  });
}

describe("historical score evolution", () => {
  it("derives score events from persisted facts without rewriting observations", async () => {
    const { service, clock } = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Toscane — Bestseller Signals", minimum: 4 }),
    });
    const earlier = await finishJob({
      service,
      monitorId: monitor.id,
      drafts: [
        observationDraft("rising", 2, { productName: "Rising coat", priceAmount: "40.00" }),
        observationDraft("declining", 4, { productName: "Declining coat", priceAmount: "50.00" }),
        observationDraft("qualify", 1, { productName: "Newly qualifying", priceAmount: "30.00" }),
        observationDraft("drop", 4, { productName: "Dropped signal", priceAmount: "60.00" }),
        observationDraft("stable", 3, { productName: "Stable shirt", priceAmount: "20.00" }),
        observationDraft("priced", 3, { productName: "Priced shirt", priceAmount: "15.00" }),
        observationDraft("gone", 4, { productName: "Gone coat", priceAmount: "70.00" }),
        observationDraft("quiet", 1, { productName: "Still quiet", priceAmount: "10.00" }),
        observationDraft("absent-non", 1, { productName: "Absent quiet", priceAmount: "11.00" }),
      ],
    });
    clock.advance(60_000);
    const later = await finishJob({
      service,
      monitorId: monitor.id,
      drafts: [
        observationDraft("rising", 4, { productName: "Rising coat", priceAmount: "40.00" }),
        observationDraft("declining", 3, { productName: "Declining coat", priceAmount: "50.00" }),
        observationDraft("qualify", 3, { productName: "Newly qualifying", priceAmount: "30.00" }),
        observationDraft("drop", 1, { productName: "Dropped signal", priceAmount: "60.00" }),
        observationDraft("stable", 3, { productName: "Stable shirt", priceAmount: "20.00" }),
        observationDraft("priced", 3, { productName: "Priced shirt", priceAmount: "18.00" }),
        observationDraft("fresh", 4, { productName: "Fresh coat", priceAmount: "80.00" }),
        observationDraft("quiet", 1, { productName: "Still quiet", priceAmount: "12.00" }),
      ],
    });
    const beforeFacts = await service.listMonitorObservationFacts(ORG_A, earlier.id);
    const beforeRows = await service.listMonitorObservations(ORG_A, earlier.id);
    const beforeMonitor = await service.getMonitor(ORG_A, monitor.id);
    const evolution = evolveHistoricalScores({
      baselineJob: earlier,
      currentJob: later,
      baselineFacts: beforeFacts,
      currentFacts: await service.listMonitorObservationFacts(ORG_A, later.id),
    });
    const byName = (name: string) => evolution.products.find((product) => product.familyId === name);
    assert.equal(evolution.methodologyCompatible, true);
    assert.equal(evolution.methodologyVersion, 1);
    assert.equal(evolution.scoreType, "BESTSELLER_SCORE");
    assert.equal(evolution.derivation, "read_time_current_methodology");
    assert.equal(evolution.historicallyStored, false);
    assert.equal(evolution.comprehensive, true);
    assert.deepEqual(byName("rising")?.events, ["rising_signal"]);
    assert.equal(byName("rising")?.earlierScore?.score, 3);
    assert.equal(byName("rising")?.laterScore?.score, 5);
    assert.equal(byName("rising")?.direction, "up");
    assert.deepEqual(byName("declining")?.events, ["declining_signal"]);
    assert.equal(byName("declining")?.direction, "down");
    assert.deepEqual(byName("qualify")?.events, ["new_opportunity"]);
    assert.equal(byName("qualify")?.earlierScore, null);
    assert.equal(byName("qualify")?.laterScore?.score, 4);
    assert.deepEqual(byName("drop")?.events, ["no_longer_qualifying"]);
    assert.equal(byName("drop")?.laterScore, null);
    assert.equal(byName("drop")?.events.includes("declining_signal"), false);
    assert.deepEqual(byName("stable")?.events, ["stable_signal"]);
    assert.equal(byName("stable")?.direction, null);
    assert.deepEqual(byName("fresh")?.events, ["newly_observed"]);
    assert.equal(byName("fresh")?.earlierScore, null);
    assert.deepEqual(byName("gone")?.events, ["no_longer_observed"]);
    assert.equal(byName("gone")?.events.includes("declining_signal"), false);
    assert.deepEqual(byName("priced")?.events, ["stable_signal", "price_change"]);
    assert.equal(byName("quiet")?.events.includes("price_change"), true);
    assert.equal(byName("quiet")?.earlierScore, null);
    assert.equal(byName("quiet")?.laterScore, null);
    assert.equal(byName("absent-non"), undefined);
    assert.equal(evolution.counts.risingSignals, 1);
    assert.equal(evolution.counts.decliningSignals, 1);
    assert.equal(evolution.counts.newOpportunities, 1);
    assert.equal(evolution.counts.noLongerQualifying, 1);
    assert.equal(evolution.counts.stableSignals, 2);
    assert.equal(evolution.counts.newlyObserved, 1);
    assert.equal(evolution.counts.noLongerObserved, 1);
    assert.equal(evolution.counts.priceChanges, 2);

    const afterFacts = await service.listMonitorObservationFacts(ORG_A, earlier.id);
    assert.deepEqual(afterFacts, beforeFacts);
    const afterRows = await service.listMonitorObservations(ORG_A, earlier.id);
    assert.deepEqual(
      afterRows.map((row) => [row.id, row.thresholdMatch, row.payload.distinctVariationCount, row.payload.colorPatternIds]),
      beforeRows.map((row) => [row.id, row.thresholdMatch, row.payload.distinctVariationCount, row.payload.colorPatternIds]),
    );
    const afterMonitor = await service.getMonitor(ORG_A, monitor.id);
    assert.equal(afterMonitor.lastSuccessfulJobId, beforeMonitor.lastSuccessfulJobId);
    assert.equal(afterMonitor.configuration.criterion.minimum, 4);
    assert.equal(later.configurationSnapshot.criterion.minimum, 4);
  });

  it("keeps partial coverage from inventing disappearances and agrees on shared scores", async () => {
    const { service, clock } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Bonobo sample", minimum: 2 }),
    });
    const families = ["exceptional", "strong", "emerging"];
    const counts = [4, 3, 2];
    const drafts = families.map((familyId, index) =>
      observationDraft(familyId, counts[index] ?? 2, { productName: familyId, priceAmount: "25.00" }),
    );
    const complete = await finishJob({
      service,
      monitorId: monitor.id,
      drafts: [...drafts, observationDraft("only-complete", 4)],
    });
    clock.advance(60_000);
    const partial = await finishJob({
      service,
      monitorId: monitor.id,
      drafts,
      status: "partial",
      coverageClass: "partial_sample",
      coverage: (job) => completedCoverage(job).map((source) => ({ ...source, status: "partial" as const })),
    });
    const evolution = evolveHistoricalScores({
      baselineJob: partial,
      currentJob: complete,
      baselineFacts: await service.listMonitorObservationFacts(ORG_A, partial.id),
      currentFacts: await service.listMonitorObservationFacts(ORG_A, complete.id),
    });
    assert.equal(evolution.comprehensive, false);
    assert.equal(evolution.historicalComparisonAvailable, true);
    assert.equal(evolution.limitations.some((item) => item.reason === "coverage_incomplete"), true);
    assert.equal(evolution.counts.newlyObserved, 0);
    assert.equal(evolution.counts.noLongerObserved, 0);
    assert.equal(evolution.counts.risingSignals, 0);
    assert.equal(evolution.counts.decliningSignals, 0);
    assert.equal(evolution.products.some((product) => product.familyId === "only-complete"), false);
    for (const familyId of families) {
      const product = evolution.products.find((item) => item.familyId === familyId);
      assert.equal(product?.events.includes("stable_signal"), true);
      assert.equal(product?.earlierScore?.score, product?.laterScore?.score);
      assert.equal(product?.earlierScore?.methodologyVersion, 1);
    }
  });

  it("refuses incompatible scope and unsupported methodology versions", async () => {
    const { service, clock } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ minimum: 2 }),
    });
    const earlier = await finishJob({ service, monitorId: monitor.id, drafts: [observationDraft("a", 4)] });
    clock.advance(60_000);
    await service.updateMonitor({
      organizationId: ORG_A,
      monitorId: monitor.id,
      configuration: toscaneConfiguration({
        minimum: 2,
        selection: { mode: "categories", categoryUrls: ["https://www.toscane-boutique.fr/fr/pantalons-c-42.htm"] },
      }),
    });
    const later = await finishJob({ service, monitorId: monitor.id, drafts: [observationDraft("a", 2)] });
    const scoped = evolveHistoricalScores({
      baselineJob: earlier,
      currentJob: later,
      baselineFacts: await service.listMonitorObservationFacts(ORG_A, earlier.id),
      currentFacts: await service.listMonitorObservationFacts(ORG_A, later.id),
    });
    assert.equal(scoped.compatible, false);
    assert.equal(scoped.comprehensive, false);
    assert.equal(scoped.products.length, 0);
    assert.equal(scoped.sources.every((source) => source.scoreComparison === "blocked"), true);

    assert.equal(
      methodologiesCompatible(
        { scoreType: "BESTSELLER_SCORE", methodologyVersion: 1 },
        { scoreType: "BESTSELLER_SCORE", methodologyVersion: 1 },
      ),
      true,
    );
    assert.equal(
      methodologiesCompatible(
        { scoreType: "BESTSELLER_SCORE", methodologyVersion: 1 },
        { scoreType: "BESTSELLER_SCORE", methodologyVersion: 2 },
      ),
      false,
    );
    assert.equal(
      methodologiesCompatible(
        { scoreType: "BESTSELLER_SCORE", methodologyVersion: 1 },
        { scoreType: "FUTURE_SCORE", methodologyVersion: 1 },
      ),
      false,
    );
    const mismatched = evolveHistoricalScores({
      baselineJob: earlier,
      currentJob: earlier,
      baselineFacts: await service.listMonitorObservationFacts(ORG_A, earlier.id),
      currentFacts: await service.listMonitorObservationFacts(ORG_A, earlier.id),
      laterMethodology: { scoreType: "BESTSELLER_SCORE", methodologyVersion: 2 },
    });
    assert.equal(mismatched.methodologyCompatible, false);
    assert.equal(mismatched.historicalComparisonAvailable, false);
    assert.equal(mismatched.products.length, 0);
    assert.equal(mismatched.reason, "methodology_incompatible");
  });

  it("filters score events before pagination and redacts the customer comparison", async () => {
    const { service, clock, store } = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Toscane history", minimum: 3 }),
    });
    const rising = Array.from({ length: 25 }, (_, index) => observationDraft(`rise-${index}`, 2, { productName: `Rise ${index}` }));
    const earlier = await finishJob({
      service,
      monitorId: monitor.id,
      drafts: [...rising, observationDraft("decline", 4, { productName: "Decline coat" })],
    });
    clock.advance(60_000);
    const laterDrafts = [
      ...rising.map((draft, index) => observationDraft(`rise-${index}`, 4, { productName: `Rise ${index}` })),
      observationDraft("decline", 3, { productName: "Decline coat" }),
    ];
    const later = await finishJob({ service, monitorId: monitor.id, drafts: laterDrafts });
    const page = await readResults(
      service,
      later.id,
      new URLSearchParams({ baselineJobId: earlier.id, change: "rising_signal", page: "1" }),
    );
    const second = await readResults(
      service,
      later.id,
      new URLSearchParams({ baselineJobId: earlier.id, change: "rising_signal", page: "2" }),
    );
    assert.equal(page.total, 25);
    assert.equal(page.results.length, 24);
    assert.equal(second.results.length, 1);
    assert.equal(page.evolution?.historicalComparisonAvailable, true);
    assert.equal(page.evolution?.counts.risingSignals, 25);
    assert.equal(page.evolution?.counts.decliningSignals, 1);
    const names = [...page.results, ...second.results].map((result) => result.productName);
    assert.equal(names.includes("Decline coat"), false);
    assert.equal(new Set(names).size, 25);
    assert.deepEqual(page.distribution, { exceptional: 25, strong: 0, emerging: 0 });
    await assert.rejects(
      () => readResults(service, later.id, new URLSearchParams({ change: "crossed_up", baselineJobId: earlier.id })),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    await assert.rejects(
      () => readResults(service, later.id, new URLSearchParams({ change: "rising_signal" })),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );

    const internal = await service.compareMonitorJobs({
      organizationId: ORG_A,
      baselineJobId: earlier.id,
      currentJobId: later.id,
    });
    assert.equal(internal.sources.some((source) => source.thresholdCrossedUp.length > 0 || source.thresholdCrossedDown.length > 0), true);
    const customer = await compareJobs(service, {
      baselineJobId: earlier.id,
      currentJobId: later.id,
      event: "declining_signal",
      page: 1,
    });
    assert.equal(customer.total, 1);
    assert.equal(customer.evolution.products[0]?.productName, "Decline coat");
    assert.equal(customer.evolution.products[0]?.direction, "down");
    assert.equal(customer.evolution.historicallyStored, false);
    assert.equal(customer.evolution.counts.risingSignals, 25);
    assertRedacted(customer);
    assertRedacted(page);
    assertRedacted(await readJob(service, later.id));
    const stored = await service.getMonitor(ORG_A, monitor.id);
    assert.equal(stored.configuration.criterion.minimum, 3);
    assert.equal((await service.listMonitorJobs(ORG_A)).length, 2);

    const foreign = createMonitorService({
      store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_B, userId: USER_A }),
    });
    await assert.rejects(
      () => compareJobs(foreign, { baselineJobId: earlier.id, currentJobId: later.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
  });

  it("translates historical intelligence and uses singular opportunity labels", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    for (const messages of dictionaries) {
      for (const key of [
        "rising_signal",
        "declining_signal",
        "new_opportunity",
        "no_longer_qualifying",
        "stable_signal",
        "newly_observed",
        "no_longer_observed",
        "price_change",
      ] as const) {
        assert.equal(messages.monitor.changes[key].trim().length > 0, true, key);
      }
      assert.equal("crossed_up" in messages.monitor.changes, false);
      assert.equal("reused_inclusion" in messages.monitor.changes, false);
      assert.match(messages.monitor.intelligence.resultsView.opportunityCountOne, /\{count\}/);
      assert.match(messages.monitor.intelligence.resultsView.opportunityCount, /\{count\}/);
      assert.equal(messages.monitor.evolution.derivedNow.trim().length > 0, true);
      assert.equal(messages.monitor.evolution.filtersNeedComparison.trim().length > 0, true);
    }
    assert.notEqual(fr.monitor.changes.rising_signal, en.monitor.changes.rising_signal);
    assert.notEqual(de.monitor.intelligence.resultsView.opportunityCountOne, de.monitor.intelligence.resultsView.opportunityCount);
    assert.equal(formatOpportunityCount(1, en.monitor.intelligence.resultsView.opportunityCountOne, en.monitor.intelligence.resultsView.opportunityCount), "1 opportunity");
    assert.equal(formatOpportunityCount(2, en.monitor.intelligence.resultsView.opportunityCountOne, en.monitor.intelligence.resultsView.opportunityCount), "2 opportunities");
    assert.equal(formatOpportunityCount(1, fr.monitor.intelligence.resultsView.opportunityCountOne, fr.monitor.intelligence.resultsView.opportunityCount), "1 opportunité");

    const singular = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [],
        total: 1,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 1, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Toscane",
          execution: "latest",
          retailers: ["Toscane"],
          categories: [],
          wholeCatalog: true,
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
      }),
    );
    assert.match(singular, /1 opportunity/);
    assert.doesNotMatch(singular, /1 opportunities/);
    assert.match(singular, /data-historical-filter-note/);

    const history = renderToStaticMarkup(
      createElement(HistoryAnalysisCard, {
        copy: en.monitor,
        locale: "en",
        latest: false,
        selected: true,
        designation: en.monitor.history.earlierDesignation,
        onOpen: () => undefined,
        onSelect: () => undefined,
        job: {
          id: "job-1",
          monitorId: "monitor-1",
          configurationSnapshot: { name: "Toscane — Bestseller Signals" },
          intelligence: { capabilityId: "BESTSELLER_INTELLIGENCE", compatible: true },
          createdAt: "2026-12-01T09:00:00.000Z",
          completedAt: "2026-12-01T09:10:00.000Z",
          detectedOpportunities: 1,
          progress: {
            status: "partial",
            terminal: true,
            catalogComplete: false,
            categories: ["Robes"],
            wholeCatalog: false,
            familiesAnalyzed: 113,
            coverageClass: "partial_sample",
            sources: [{ sourceId: "toscane", retailer: "Toscane", status: "partial", familiesDiscovered: 113, familiesAnalyzed: 113, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0 }],
          },
        },
      }),
    );
    assert.match(history, /data-history-kind="historical"/);
    assert.match(history, /Toscane — Bestseller Signals/);
    assert.match(history, /Bestseller Intelligence/);
    assert.match(history, /1 opportunity/);
    assert.match(history, /Partial sample/);
    assert.doesNotMatch(history, /Fresh observations|Reused observations|Matching families/);

    const evolution = renderToStaticMarkup(
      createElement(MarketEvolution, {
        copy: en.monitor,
        locale: "en",
        event: "",
        score: "",
        page: 1,
        pageCount: 1,
        onEvent: () => undefined,
        onScore: () => undefined,
        onPage: () => undefined,
        evolution: {
          compatible: true,
          comprehensive: false,
          historicalComparisonAvailable: true,
          scoreType: "BESTSELLER_SCORE",
          methodologyVersion: 1,
          derivation: "read_time_current_methodology",
          historicallyStored: false,
          methodologyCompatible: true,
          reason: "coverage_limited",
          earlierAt: "2026-12-01T09:00:00.000Z",
          laterAt: "2026-12-02T09:00:00.000Z",
          monitorName: "Toscane — Bestseller Signals",
          sources: [{ sourceId: "toscane", retailer: "Toscane", comparable: false, reason: "coverage_incomplete", scoreComparison: "overlap" }],
          limitations: [{ sourceId: "toscane", retailer: "Toscane", reason: "coverage_incomplete" }],
          counts: {
            risingSignals: 2,
            decliningSignals: 1,
            newOpportunities: 1,
            noLongerQualifying: 1,
            stableSignals: 3,
            newlyObserved: 0,
            noLongerObserved: 0,
            priceChanges: 1,
          },
          products: [
            {
              key: "coat",
              sourceId: "toscane",
              retailer: "Toscane",
              productName: "Wool coat",
              category: "Manteaux",
              earlierPriceAmount: "40.00",
              laterPriceAmount: "42.00",
              currency: "EUR",
              productUrl: "https://www.toscane-boutique.fr/coat",
              imageUrl: "https://cdn.toscane-boutique.fr/coat.jpg",
              earlierScore: {
                scoreType: "BESTSELLER_SCORE",
                methodologyVersion: 1,
                score: 3,
                maximumScore: 5,
                classificationKey: "emerging",
                derivation: "read_time_current_methodology",
              },
              laterScore: {
                scoreType: "BESTSELLER_SCORE",
                methodologyVersion: 1,
                score: 5,
                maximumScore: 5,
                classificationKey: "exceptional",
                derivation: "read_time_current_methodology",
              },
              events: ["rising_signal", "price_change"],
              direction: "up",
            },
          ],
        },
      }),
    );
    assert.match(evolution, /data-market-evolution/);
    assert.match(evolution, /Wool coat/);
    assert.match(evolution, /data-score-direction="up"/);
    assert.match(evolution, /#FF6600/);
    assert.match(evolution, /#94A3B8/);
    assert.match(evolution, /data-evolution-limitation/);
    assert.match(evolution, /Scores are recalculated using Athena(?:'|&#x27;)s current scoring method/);
    assert.doesNotMatch(evolution, /Crossed the threshold|distinctVariationCount|colorPatternIds/);
  });
});
