/**
 * M6.5D8A historical commercial isolation.
 * Synthetic fixtures only. No retailer requests and no database writes.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import { alsoWorthWatching } from "../../lib/monitor/athenaPicks";
import {
  buildInitialCursor,
  buildInitialSourceCoverage,
  emptyMonitorProgress,
} from "../../services/monitor/monitorExecution";
import type { MonitorJob, MonitorJobStatus } from "../../services/monitor/monitorTypes";
import { MONITOR_ADAPTER_VERSION } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { weeklyRecordEstablishedBy } from "../../services/monitor/wsi/commercialProjection";
import {
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  type WeeklyPopularityFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, ORG_B, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const HISTORICAL_JOB = "80c3c48a-2837-476b-85bf-d73a71440e05";
const HISTORICAL_COMPLETED = "2026-12-10T23:20:50.923025Z";
const PRIOR = "2026-12-03T12:00:00.000Z";
const FUTURE = "2026-12-11T01:00:00.000Z";
const CORRECTED_COMPLETED = "2026-12-11T02:00:00.000Z";
const DRESSES = "https://www.pamelascott.com/collections/dresses";
const DRESS_KEY = categoryKeyFromUrl(DRESSES);

function plans() {
  return { [ORG_A]: "full" as const, [ORG_B]: "full" as const };
}

function families(readings: readonly { familyId: string }[]): string[] {
  return readings.map((item) => item.familyId).sort();
}

function popularity(position: number): WeeklyPopularityFact {
  return {
    scopeKey: DRESS_KEY,
    position,
    denominator: 40,
    granularity: "product_card",
    sortValidated: true,
    complete: true,
    acquiredAt: HISTORICAL_COMPLETED,
    representsUniqueFamilyRank: true,
    representsVerifiedSales: false,
  };
}

function observedProduct(input: {
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  at: string;
  categoryKey: string;
  price: string;
  organizationId?: string | null;
  rank?: WeeklyPopularityFact[] | null;
}) {
  return weeklyProductFromObserved({
    id: randomUUID(),
    sourceId: input.sourceId,
    registeredSourceId: input.registeredSourceId,
    organizationId: input.organizationId ?? null,
    familyId: input.familyId,
    canonicalUrl: input.canonicalUrl,
    cycleKey: input.cycleKey,
    acquiredAt: input.at,
    categoryKeys: [input.categoryKey],
    coverageStatus: "partial",
    colorIds: ["navy"],
    priceAmount: input.price,
    currency: "EUR",
    variantRows: null,
    popularity: input.rank ?? null,
    prior: null,
    finalizedAt: input.at,
    createdAt: input.at,
  });
}

function terminalJob(input: {
  id: string;
  organizationId: string;
  monitorId: string;
  configuration: MonitorJob["configurationSnapshot"];
  status: Extract<MonitorJobStatus, "partial" | "completed">;
  completedAt: string;
  familiesAnalyzed: number;
}): MonitorJob {
  const coverage = buildInitialSourceCoverage(input.configuration).map((source) => ({
    ...source,
    status: input.status,
    familiesAnalyzed: input.familiesAnalyzed,
    discoveryStatus: input.status === "completed" ? ("completed" as const) : ("partial" as const),
  }));
  return {
    id: input.id,
    organizationId: input.organizationId,
    monitorId: input.monitorId,
    status: input.status,
    configurationVersion: input.configuration.version,
    configurationSnapshot: input.configuration,
    claimedBy: null,
    claimToken: null,
    claimedAt: null,
    claimExpiresAt: null,
    heartbeatAt: null,
    executionDeadlineAt: null,
    batchDeadlineAt: null,
    requestTimeoutMs: null,
    batchCompletedAt: null,
    cancellationRequestedAt: null,
    progress: {
      ...emptyMonitorProgress(),
      familiesAnalyzed: input.familiesAnalyzed,
      familiesDiscovered: input.familiesAnalyzed,
      familiesPersisted: input.familiesAnalyzed,
      acquisitionMode: "SERVER",
    },
    sourceCoverage: coverage,
    executionCursor: buildInitialCursor(input.configuration),
    errorCode: null,
    errorMessage: null,
    errorMetadata: null,
    attemptCount: input.id === HISTORICAL_JOB ? 2 : 1,
    startedAt: input.completedAt,
    completedAt: input.completedAt,
    createdAt: input.completedAt,
    updatedAt: input.completedAt,
  };
}

describe("weekly evidence membership", () => {
  it("keeps a row stored at the completion instant and rejects one stored later", () => {
    const stored = {
      createdAt: HISTORICAL_COMPLETED,
      finalizedAt: HISTORICAL_COMPLETED,
      reusedAt: null,
    };
    assert.equal(weeklyRecordEstablishedBy(stored, HISTORICAL_COMPLETED), true);
    assert.equal(
      weeklyRecordEstablishedBy(
        { ...stored, createdAt: "2026-12-10T23:20:50.924Z", finalizedAt: "2026-12-10T23:20:50.924Z" },
        HISTORICAL_COMPLETED,
      ),
      false,
    );
    assert.equal(
      weeklyRecordEstablishedBy(
        { createdAt: PRIOR, finalizedAt: FUTURE, reusedAt: null },
        HISTORICAL_COMPLETED,
      ),
      false,
    );
    assert.equal(
      weeklyRecordEstablishedBy(
        { createdAt: PRIOR, finalizedAt: PRIOR, reusedAt: FUTURE },
        HISTORICAL_COMPLETED,
      ),
      false,
    );
    assert.equal(weeklyRecordEstablishedBy({ createdAt: "", finalizedAt: null, reusedAt: null }, HISTORICAL_COMPLETED), false);
    assert.equal(weeklyRecordEstablishedBy(stored, "not-a-timestamp"), false);
  });
});

describe("Pamela Scott historical W50 isolation", () => {
  it("keeps the zero-observation execution free of later same-week evidence", async () => {
    const clock = createClock(HISTORICAL_COMPLETED);
    const { service, store } = createFoundation({ clock, plans: plans() });
    const identity = normalizeSupportedWebsite("https://www.pamelascott.com/");
    const sourceId = randomUUID();
    await store.ensureSharedSource({
      id: sourceId,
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
      createdAt: PRIOR,
      updatedAt: PRIOR,
    });
    const configuration = {
      version: 1 as const,
      name: "Pamela Scott dresses",
      objective: "Find families with several distinct colors.",
      sources: [
        {
          sourceId: "pamela-scott" as const,
          websiteUrl: "https://www.pamelascott.com/",
          selection: { mode: "categories" as const, categoryUrls: [DRESSES] },
        },
      ],
      criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 3 },
    };
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration,
    });
    const currentWeek = isoWeekCycleKey(HISTORICAL_COMPLETED);
    const priorWeek = isoWeekCycleKey(PRIOR);
    await store.saveWeeklyIndicator(
      observedProduct({
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-original",
        canonicalUrl: "https://www.pamelascott.com/products/original-dress",
        cycleKey: priorWeek,
        at: PRIOR,
        categoryKey: DRESS_KEY,
        price: "40.00",
      }),
    );
    await store.saveWeeklyIndicator(
      observedProduct({
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-original",
        canonicalUrl: "https://www.pamelascott.com/products/original-dress",
        cycleKey: currentWeek,
        at: HISTORICAL_COMPLETED,
        categoryKey: DRESS_KEY,
        price: "49.00",
      }),
    );
    await store.saveWeeklyIndicator(
      observedProduct({
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-watching",
        canonicalUrl: "https://www.pamelascott.com/products/worth-watching",
        cycleKey: currentWeek,
        at: HISTORICAL_COMPLETED,
        categoryKey: DRESS_KEY,
        price: "55.00",
        rank: [popularity(4)],
      }),
    );
    await store.saveWeeklyIndicator(
      observedProduct({
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-private",
        canonicalUrl: "https://www.pamelascott.com/products/private-dress",
        cycleKey: currentWeek,
        at: HISTORICAL_COMPLETED,
        categoryKey: DRESS_KEY,
        price: "10.00",
        organizationId: ORG_B,
      }),
    );
    const historical = await store.insertJob(
      terminalJob({
        id: HISTORICAL_JOB,
        organizationId: ORG_A,
        monitorId: monitor.id,
        configuration,
        status: "partial",
        completedAt: HISTORICAL_COMPLETED,
        familiesAnalyzed: 0,
      }),
    );
    const partialWithObservations = await store.insertJob(
      terminalJob({
        id: randomUUID(),
        organizationId: ORG_A,
        monitorId: monitor.id,
        configuration,
        status: "partial",
        completedAt: HISTORICAL_COMPLETED,
        familiesAnalyzed: 4,
      }),
    );
    assert.equal(historical.progress.familiesAnalyzed, 0);
    assert.equal((await store.listObservations(ORG_A, historical.id)).length, 0);
    const before = await service.readCommercialFamilyReadings(ORG_A, monitor.id, historical.id);
    assert.deepEqual(families(before), ["ps-original", "ps-watching"]);
    assert.equal(before.find((item) => item.familyId === "ps-original")?.reading.cycle, "compared");
    assert.equal(before.some((item) => item.reading.productUrl.includes("private-dress")), false);
    const storedBefore = await store.listWeeklyProductIndicators(sourceId, currentWeek, null);

    await store.saveWeeklyIndicator(
      observedProduct({
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-corrected",
        canonicalUrl: "https://www.pamelascott.com/products/corrected-dress",
        cycleKey: currentWeek,
        at: FUTURE,
        categoryKey: DRESS_KEY,
        price: "62.00",
        rank: [popularity(2)],
      }),
    );
    await store.saveWeeklyIndicator(
      weeklyProductFromCachedV1({
        id: randomUUID(),
        sourceId,
        registeredSourceId: "pamela-scott",
        familyId: "ps-reused",
        canonicalUrl: "https://www.pamelascott.com/products/reused-dress",
        cycleKey: currentWeek,
        observedAt: PRIOR,
        reusedAt: FUTURE,
        categoryKeys: [DRESS_KEY],
        coverageStatus: "partial",
        colorIds: ["navy"],
        priceAmount: "58.00",
        currency: "EUR",
        finalizedAt: FUTURE,
        createdAt: FUTURE,
      }),
    );

    const after = await service.readCommercialFamilyReadings(ORG_A, monitor.id, historical.id);
    assert.deepEqual(after, before);
    const watching = alsoWorthWatching(
      after.map((item) => item.reading),
      new Set(),
    );
    assert.equal(watching.some((reading) => reading.productUrl.endsWith("/products/worth-watching")), true);
    assert.equal(watching.some((reading) => reading.productUrl.endsWith("/products/corrected-dress")), false);
    const partialReadings = await service.readCommercialFamilyReadings(
      ORG_A,
      monitor.id,
      partialWithObservations.id,
    );
    assert.deepEqual(families(partialReadings), ["ps-original", "ps-watching"]);

    const corrected = await store.insertJob(
      terminalJob({
        id: randomUUID(),
        organizationId: ORG_A,
        monitorId: monitor.id,
        configuration,
        status: "completed",
        completedAt: CORRECTED_COMPLETED,
        familiesAnalyzed: 12,
      }),
    );
    const correctedReadings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, corrected.id);
    assert.deepEqual(families(correctedReadings), ["ps-corrected", "ps-original", "ps-reused", "ps-watching"]);
    assert.equal(
      correctedReadings.find((item) => item.familyId === "ps-corrected")?.reading.price.amount,
      "62.00",
    );
    assert.equal(correctedReadings.some((item) => item.familyId === "ps-private"), false);

    const other = await service.createMonitor({
      organizationId: ORG_B,
      userId: USER_B,
      configuration: { ...configuration, name: "Pamela Scott reuse" },
    });
    const reusedByOther = await store.insertJob(
      terminalJob({
        id: randomUUID(),
        organizationId: ORG_B,
        monitorId: other.id,
        configuration,
        status: "completed",
        completedAt: CORRECTED_COMPLETED,
        familiesAnalyzed: 1,
      }),
    );
    const publicRows = await store.listWeeklyProductIndicators(sourceId, currentWeek, null);
    const reusedReadings = await service.readCommercialFamilyReadings(ORG_B, other.id, reusedByOther.id);
    assert.deepEqual(families(reusedReadings), families(correctedReadings));
    assert.deepEqual(await store.listWeeklyProductIndicators(sourceId, currentWeek, null), publicRows);
    assert.equal(publicRows.length, storedBefore.length + 2);
    assert.equal(identity.adapterVersion, MONITOR_ADAPTER_VERSION);

    const open = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    assert.equal(open.completedAt, null);
    const openReadings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, open.id);
    assert.equal(openReadings.some((item) => item.familyId === "ps-corrected"), true);
  });
});

describe("existing server commercial evidence", () => {
  for (const retailer of [
    {
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrl: "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm",
      productUrl: (familyId: string) =>
        `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${familyId}-coul-1.htm`,
    },
    {
      sourceId: "armand-thiery",
      websiteUrl: "https://www.armandthiery.fr/",
      categoryUrl: "https://www.armandthiery.fr/fr/femme/robes-c-18.htm",
      productUrl: (familyId: string) =>
        `https://www.armandthiery.fr/fr/robes/armand-thiery-femme/item-p-${familyId}-coul-14.htm`,
    },
  ]) {
    it(`keeps ${retailer.sourceId} evidence stored before completion`, async () => {
      const clock = createClock(HISTORICAL_COMPLETED);
      const { service, store } = createFoundation({ clock, plans: plans() });
      const identity = normalizeSupportedWebsite(retailer.websiteUrl);
      const sourceId = randomUUID();
      await store.ensureSharedSource({
        id: sourceId,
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
        createdAt: HISTORICAL_COMPLETED,
        updatedAt: HISTORICAL_COMPLETED,
      });
      const categoryKey = categoryKeyFromUrl(retailer.categoryUrl);
      const configuration = {
        version: 1 as const,
        name: retailer.sourceId,
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: retailer.sourceId,
            websiteUrl: retailer.websiteUrl,
            selection: { mode: "categories" as const, categoryUrls: [retailer.categoryUrl] },
          },
        ],
        criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 3 },
      };
      const monitor = await service.createMonitor({
        organizationId: ORG_A,
        userId: USER_A,
        configuration,
      });
      await store.saveWeeklyIndicator(
        observedProduct({
          sourceId,
          registeredSourceId: retailer.sourceId,
          familyId: "kept-family",
          canonicalUrl: retailer.productUrl("kept-family"),
          cycleKey: isoWeekCycleKey(HISTORICAL_COMPLETED),
          at: HISTORICAL_COMPLETED,
          categoryKey,
          price: "89.00",
        }),
      );
      await store.saveWeeklyIndicator(
        observedProduct({
          sourceId,
          registeredSourceId: retailer.sourceId,
          familyId: "later-family",
          canonicalUrl: retailer.productUrl("later-family"),
          cycleKey: isoWeekCycleKey(FUTURE),
          at: FUTURE,
          categoryKey,
          price: "19.00",
        }),
      );
      const job = await store.insertJob(
        terminalJob({
          id: randomUUID(),
          organizationId: ORG_A,
          monitorId: monitor.id,
          configuration,
          status: "completed",
          completedAt: HISTORICAL_COMPLETED,
          familiesAnalyzed: 6,
        }),
      );
      const readings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
      assert.deepEqual(families(readings), ["kept-family"]);
      assert.equal(readings[0]?.reading.price.amount, "89.00");
      assert.equal(readings[0]?.reading.sourceId, retailer.sourceId);
    });
  }
});

describe("browser execution isolation", () => {
  for (const retailer of [
    {
      sourceId: "bonobo",
      websiteUrl: "https://www.bonoboplanet.com/",
      categoryUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
      productUrl: "https://www.bonoboplanet.com/robe-longue-36125282222001111.html",
      familyId: "3612528222200",
    },
    {
      sourceId: "breal",
      websiteUrl: "https://www.breal.net/",
      categoryUrl: "https://www.breal.net/jupes-femme-sc_010400",
      productUrl: "https://www.breal.net/jupe-longue-36125122710510100.html",
      familyId: "3612512271051",
    },
  ]) {
    it(`keeps the selected ${retailer.sourceId} partial on its own observations`, async () => {
      const clock = createClock(HISTORICAL_COMPLETED);
      const { service, store } = createFoundation({ clock, plans: plans() });
      const identity = normalizeSupportedWebsite(retailer.websiteUrl);
      const sourceId = randomUUID();
      await store.ensureSharedSource({
        id: sourceId,
        normalizedHost: identity.normalizedHost,
        canonicalUrl: identity.canonicalUrl,
        registeredSourceId: identity.registeredSourceId,
        platform: identity.platform,
        adapterId: identity.adapterId,
        adapterVersion: identity.adapterVersion,
        extractionConfig: identity.extractionConfig,
        discoveryStatus: "pending",
        lastDiscoveredAt: null,
        accessStatus: identity.registeredSourceId === "breal" ? "blocked" : "feasible",
        retryAfter: null,
        createdAt: HISTORICAL_COMPLETED,
        updatedAt: HISTORICAL_COMPLETED,
      });
      const monitor = await service.createMonitor({
        organizationId: ORG_A,
        userId: USER_A,
        configuration: {
          version: 1,
          name: retailer.sourceId,
          objective: "Find families with several distinct colors.",
          sources: [
            {
              sourceId: retailer.sourceId,
              websiteUrl: retailer.websiteUrl,
              selection: { mode: "categories", categoryUrls: [retailer.categoryUrl] },
            },
          ],
          criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 4 },
        },
      });
      const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
      const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.ingestMonitorCompanionBatch({
        token: issued.token,
        jobId: job.id,
        batchId: `${retailer.sourceId}-partial`,
        observations: [
          {
            sourceId: retailer.sourceId,
            familyId: retailer.familyId,
            productUrl: retailer.productUrl,
            categoryUrl: retailer.categoryUrl,
            productName: "Observed dress",
            category: "Dresses",
            priceAmount: "49.99",
            currency: "EUR",
            colorPatternIds: ["100", "200", "300", "400"],
            colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
            distinctVariationCount: 4,
            thresholdMatch: false,
            sizes: ["36"],
            lengths: null,
            imageUrl: null,
            observedAt: HISTORICAL_COMPLETED,
            variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }],
          },
        ],
      });
      const finished = await service.finishMonitorCompanionCollection({
        token: issued.token,
        jobId: job.id,
        report: {
          outcome: "interrupted",
          categories: [
            {
              categoryUrl: retailer.categoryUrl,
              reason: "unconfirmed_natural_end",
              pagesRead: 1,
              declaredListingCount: 10,
              enumeratedProductLinks: 1,
              naturalEnd: false,
              safetyBoundHit: false,
              accessDenied: false,
            },
          ],
        },
      });
      assert.equal(finished.status, "partial");
      assert.equal(finished.progress.familiesAnalyzed > 0, true);
      const categoryKey = categoryKeyFromUrl(retailer.categoryUrl);
      await store.saveWeeklyIndicator(
        observedProduct({
          sourceId,
          registeredSourceId: retailer.sourceId,
          familyId: "later-browser-family",
          canonicalUrl: retailer.productUrl.replace(retailer.familyId, "later-browser-family"),
          cycleKey: isoWeekCycleKey(HISTORICAL_COMPLETED),
          at: FUTURE,
          categoryKey,
          price: "12.00",
          organizationId: ORG_A,
        }),
      );
      const readings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, finished.id);
      assert.equal(readings.some((item) => item.familyId === "later-browser-family"), false);
      assert.equal(
        readings.find((item) => item.reading.productUrl === retailer.productUrl)?.reading.price.amount,
        "49.99",
      );
    });
  }
});
