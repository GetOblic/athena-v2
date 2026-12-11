/**
 * M6.7C L12. A variable price qualifies under a ceiling only at its confirmed maximum.
 * Single-price comparison is unchanged. No representative amount is invented.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readResults } from "../../services/monitor/monitorCustomerApi";
import { selectIntelligenceFacts } from "../../services/monitor/intelligenceScore";
import { qualifiesUnderMaximumPrice, monitorResultMatches } from "../../services/monitor/monitorResultPage";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import type { MonitorObservationFact } from "../../services/monitor/monitorResultPage";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import {
  buildWeeklyManifest,
  isoWeekCycleKey,
  weeklyProductFromObserved,
  type WeeklyPopularityFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import {
  ORG_A,
  USER_A,
  completedCoverage,
  createClock,
  createFoundation,
  observationDraft,
  toscaneConfiguration,
} from "./helpers";

const NOW = "2026-12-17T08:00:00.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const SOURCE = "44444444-4444-4444-8444-444444444444";

function fact(id: string, priceAmount: string | null, familyId = id): MonitorObservationFact {
  return {
    id,
    sourceId: "toscane",
    familyId,
    observedAt: NOW,
    reused: false,
    thresholdMatch: true,
    publicObservationId: id,
    category: "Pantalons",
    categoryIds: [],
    priceAmount,
    currency: "EUR",
    distinctVariationCount: 4,
    colorPatternIds: ["a", "b", "c", "d"],
  };
}

describe("maximum price ceiling", () => {
  it("keeps a single price and qualifies a range only at its confirmed maximum", () => {
    assert.equal(qualifiesUnderMaximumPrice({ amount: "50.00", currency: "EUR" }, 50), true);
    assert.equal(qualifiesUnderMaximumPrice({ amount: "50.01", currency: "EUR" }, 50), false);
    assert.equal(qualifiesUnderMaximumPrice({ amount: "10.00", currency: "USD" }, 20), true);
    assert.equal(qualifiesUnderMaximumPrice({ amount: null, currency: "EUR" }, 50), false);
    assert.equal(qualifiesUnderMaximumPrice({ amount: "not-a-price" }, 50), false);
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "40.00", maxAmount: "50.00", currency: "EUR" },
        50,
      ),
      true,
    );
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "40.00", maxAmount: "50.01", currency: "EUR" },
        50,
      ),
      false,
    );
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "10.00", maxAmount: "80.00", currency: "EUR" },
        50,
      ),
      false,
    );
    assert.equal(
      qualifiesUnderMaximumPrice({ amount: null, minAmount: "40.00", currency: "EUR" }, 50),
      false,
    );
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "40.00", maxAmount: "40.00", currency: "EUR" },
        50,
      ),
      false,
    );
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "50.00", maxAmount: "40.00", currency: "EUR" },
        50,
      ),
      false,
    );
    assert.equal(
      qualifiesUnderMaximumPrice(
        { amount: null, minAmount: "40.00", maxAmount: "49.00", currency: null },
        50,
      ),
      false,
    );
    assert.equal(
      monitorResultMatches(
        {
          id: "one",
          sourceId: "toscane",
          retailer: "Toscane",
          category: null,
          priceAmount: "20.00",
          distinctVariationCount: 4,
          observedAt: NOW,
          changeRank: 0,
        },
        { maxPrice: 20 },
      ),
      true,
    );
    assert.equal(
      monitorResultMatches(
        {
          id: "two",
          sourceId: "toscane",
          retailer: "Toscane",
          category: null,
          priceAmount: null,
          distinctVariationCount: 4,
          observedAt: NOW,
          changeRank: 0,
        },
        { maxPrice: 20 },
      ),
      false,
    );
  });

  it("does not let a lower range maximum replace a single amount", () => {
    const facts = [fact("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "80.00", "single")];
    const evidence = new Map([
      ["toscane\u0000single", { minAmount: "10.00", maxAmount: "20.00", currency: "EUR" }],
    ]);
    assert.equal(
      selectIntelligenceFacts({
        facts,
        website: null,
        category: null,
        maxPrice: 30,
        observedAfter: null,
        change: null,
        changesByObservationId: new Map(),
        priceEvidenceByFamily: evidence,
        level: "all",
        sort: "score",
      }).length,
      0,
    );
    assert.equal(
      selectIntelligenceFacts({
        facts: [fact("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", null, "range")],
        website: null,
        category: null,
        maxPrice: 30,
        observedAfter: null,
        change: null,
        changesByObservationId: new Map(),
        priceEvidenceByFamily: new Map([
          ["toscane\u0000range", { minAmount: "10.00", maxAmount: "20.00", currency: "EUR" }],
        ]),
        level: "all",
        sort: "score",
      }).length,
      1,
    );
  });

  it("applies the ceiling on customer results and commercial readings without inventing an amount", async () => {
    const clock = createClock(NOW);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
    const source: SharedMonitorSource = {
      id: SOURCE,
      normalizedHost: identity.normalizedHost,
      canonicalUrl: identity.canonicalUrl,
      registeredSourceId: identity.registeredSourceId,
      platform: identity.platform,
      adapterId: identity.adapterId,
      adapterVersion: identity.adapterVersion,
      extractionConfig: identity.extractionConfig,
      discoveryStatus: "pending",
      lastDiscoveredAt: null,
      accessStatus: "feasible",
      retryAfter: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await store.ensureSharedSource(source);
    const categoryKey = categoryKeyFromUrl(PANTALONS);
    const cycle = isoWeekCycleKey(NOW);
    const popularity: WeeklyPopularityFact = {
      scopeKey: categoryKey,
      position: 2,
      denominator: 10,
      granularity: "color_card",
      sortValidated: true,
      complete: true,
      acquiredAt: NOW,
      representsUniqueFamilyRank: false,
      representsVerifiedSales: false,
    };
    await store.saveWeeklyIndicator(
      buildWeeklyManifest({
        id: "12121212-1212-4121-8121-121212121212",
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        cycleKey: cycle,
        coverageStatus: "complete",
        categoryKeys: [categoryKey],
        createdAt: NOW,
        finalizedAt: NOW,
      }),
    );
    const range = weeklyProductFromObserved({
      id: "13131313-1313-4131-8131-131313131313",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "range-coat",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/manteau-range.htm",
      cycleKey: cycle,
      acquiredAt: NOW,
      categoryKeys: [categoryKey],
      coverageStatus: "complete",
      colorIds: ["navy", "red"],
      priceAmount: null,
      currency: "EUR",
      variantRows: [],
      priceSpan: { minAmount: "40.00", maxAmount: "50.00" },
      popularity: [popularity],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    });
    const watched = weeklyProductFromObserved({
      id: "14141414-1414-4141-8141-141414141414",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "watch-coat",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/manteau-watch.htm",
      cycleKey: cycle,
      acquiredAt: NOW,
      categoryKeys: [categoryKey],
      coverageStatus: "complete",
      colorIds: ["black"],
      priceAmount: null,
      currency: "EUR",
      variantRows: [],
      priceSpan: { minAmount: "15.00", maxAmount: "25.00" },
      popularity: [{ ...popularity, position: 1 }],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    });
    await store.saveWeeklyIndicator(range);
    await store.saveWeeklyIndicator(watched);
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });
    const queued = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    assert.ok(claimed);
    await service.persistMonitorObservations({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      observations: [
        observationDraft("range-coat", 4, {
          priceAmount: null,
          productUrl: "https://www.toscane-boutique.fr/fr/manteau-range.htm",
        }),
        observationDraft("single-coat", 4, {
          priceAmount: "30.00",
          productUrl: "https://www.toscane-boutique.fr/fr/manteau-single.htm",
        }),
        observationDraft("watch-coat", 1, {
          priceAmount: null,
          productUrl: "https://www.toscane-boutique.fr/fr/manteau-watch.htm",
        }),
      ],
    });
    await service.finalizeMonitorJob({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed.job),
    });
    const included = await readResults(service, queued.id, new URLSearchParams({ maxPrice: "50", level: "all" }));
    const names = included.results.map((item) => item.productName);
    assert.equal(names.includes("Family range-coat"), true);
    assert.equal(names.includes("Family single-coat"), true);
    const ranged = included.results.find((item) => item.productName === "Family range-coat");
    assert.equal(ranged?.priceAmount, null);
    assert.equal(included.watching.some((item) => item.productUrl.endsWith("/manteau-watch.htm")), true);
    const tighter = await readResults(service, queued.id, new URLSearchParams({ maxPrice: "40", level: "all" }));
    assert.equal(tighter.results.some((item) => item.productName === "Family range-coat"), false);
    assert.equal(tighter.results.some((item) => item.productName === "Family single-coat"), true);
    assert.equal(tighter.watching.some((item) => item.productUrl.endsWith("/manteau-watch.htm")), true);
    const belowWatch = await readResults(service, queued.id, new URLSearchParams({ maxPrice: "20", level: "all" }));
    assert.equal(belowWatch.results.some((item) => item.productName === "Family single-coat"), false);
    assert.equal(belowWatch.watching.some((item) => item.productUrl.endsWith("/manteau-watch.htm")), false);
  });
});
