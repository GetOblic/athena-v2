/**
 * Historical browser V2 evidence and durable coverage diagnostics.
 * Synthetic fixtures only. No retailer requests.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { companionVersionAccepted, COMPANION_VERSION } from "../../lib/monitor/companionCommandProtocol";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { readResults } from "../../services/monitor/monitorCustomerApi";
import { createMonitorService } from "../../services/monitor/monitorService";
import type { MonitorStore } from "../../services/monitor/monitorStore";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { pointInTimeBrowserProducts } from "../../services/monitor/wsi/browserWeeklyPersistence";
import { isoWeekCycleKey, weeklyProductFromObserved } from "../../services/monitor/wsi/weeklyIndicator";
import type { MonitorObservation } from "../../services/monitor/monitorTypes";
import { createClock, createFoundation, ORG_A, ORG_B, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const OLD_URL = "https://www.bonoboplanet.com/robe-longue-36125282222001111.html";
const NEW_URL = "https://www.bonoboplanet.com/robe-courte-36125282222012222.html";
const OLD_FAMILY = "3612528222200";
const NEW_FAMILY = "3612528222201";
const START = "2026-12-10T12:00:00.000Z";
const WEEKLY_AT = "2026-12-10T08:00:00.000Z";

function bonoboConfiguration() {
  return {
    version: 1 as const,
    name: "Bonobo history",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [CATEGORY] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function observation(input: { url: string; familyId: string; observedAt: string; price?: string; variants?: boolean }) {
  return {
    sourceId: "bonobo",
    familyId: input.familyId,
    productUrl: input.url,
    categoryUrl: CATEGORY,
    productName: "Robe",
    category: "Robes",
    priceAmount: input.price ?? "49.99",
    currency: "EUR",
    colorPatternIds: ["100", "200", "300", "400"],
    colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
    distinctVariationCount: 4,
    thresholdMatch: false,
    sizes: ["36"],
    lengths: null,
    imageUrl: null,
    observedAt: input.observedAt,
    ...(input.variants === false
      ? {}
      : { variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }] }),
  };
}

function partialReport(reason: "unconfirmed_natural_end" | "access_denied" | "extraction_failure") {
  return {
    categoryUrl: CATEGORY,
    reason,
    pagesRead: 1,
    declaredListingCount: reason === "access_denied" ? null : 10,
    enumeratedProductLinks: reason === "access_denied" ? 0 : 1,
    naturalEnd: false,
    safetyBoundHit: false,
    accessDenied: reason === "access_denied",
  };
}

async function foundation() {
  const clock = createClock(START);
  const built = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
  const monitor = await built.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: bonoboConfiguration(),
  });
  const issued = await built.service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
  return { ...built, monitor, token: issued.token };
}

async function collect(input: {
  service: ReturnType<typeof createFoundation>["service"];
  monitorId: string;
  token: string;
  observedAt: string;
  url: string;
  familyId: string;
  batchId: string;
  reason: "unconfirmed_natural_end" | "access_denied" | "extraction_failure";
  outcome: string;
  variants?: boolean;
  price?: string;
}) {
  const job = await input.service.enqueueBrowserCompanionJob({
    organizationId: ORG_A,
    monitorId: input.monitorId,
  });
  await input.service.ingestMonitorCompanionBatch({
    token: input.token,
    jobId: job.id,
    batchId: input.batchId,
    observations: [
      observation({
        url: input.url,
        familyId: input.familyId,
        observedAt: input.observedAt,
        variants: input.variants,
        price: input.price,
      }),
    ],
  });
  const finished = await input.service.finishMonitorCompanionCollection({
    token: input.token,
    jobId: job.id,
    report: { outcome: input.outcome, categories: [partialReport(input.reason)] },
  });
  return finished;
}

function restartedService(store: MonitorStore, now: () => Date) {
  return createMonitorService({
    store,
    now,
    resolvePlan: async (organizationId) => {
      if (organizationId === ORG_A || organizationId === ORG_B) return "full";
      throw new Error(`missing plan ${organizationId}`);
    },
    requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
  });
}

describe("historical partial browser evidence", () => {
  it("keeps the selected older partial when a newer partial exists and the older job is outside the last eight", async () => {
    const { service, clock, monitor, token } = await foundation();
    const olderObserved = clock.now().toISOString();
    const older = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt: olderObserved,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-older",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
    });
    assert.equal(older.status, "partial");
    clock.advance(60_000);
    const newerObserved = clock.now().toISOString();
    await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt: newerObserved,
      url: NEW_URL,
      familyId: NEW_FAMILY,
      batchId: "batch-newer",
      reason: "extraction_failure",
      outcome: "interrupted",
      price: "12.00",
    });
    for (let index = 0; index < 7; index += 1) {
      clock.advance(60_000);
      const extra = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.finishMonitorCompanionCollection({
        token,
        jobId: extra.id,
        report: { outcome: "interrupted", categories: [partialReport("unconfirmed_natural_end")] },
      });
    }
    const jobs = await service.listMonitorJobs(ORG_A, monitor.id);
    const newestEight = [...jobs].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 8);
    assert.equal(newestEight.some((job) => job.id === older.id), false);

    const page = await readResults(service, older.id, new URLSearchParams());
    const card = page.results.find((result) => result.productUrl === OLD_URL);
    assert.ok(card);
    assert.equal(card.commercial?.observedAt, olderObserved);
    assert.equal(card.commercial?.price.amount, "49.99");
    assert.equal(card.commercial?.price.direction, null);
    assert.equal(card.commercial?.price.priorAmount, null);
    assert.equal(card.commercial?.cycle, "initial");
    assert.equal(card.commercial?.assortment.status, "initial");
    assert.equal(page.results.some((result) => result.productUrl === NEW_URL), false);
    assert.equal(JSON.stringify(page).includes("browserEvidence"), false);
    assert.equal(JSON.stringify(page).includes("optionId"), false);
    assert.equal(card.score.scoreType, "BESTSELLER_SCORE");
  });

  it("projects the selected partial when a complete weekly baseline exists, without a delta or a promotion", async () => {
    const { service, store, clock, monitor, token } = await foundation();
    const observedAt = clock.now().toISOString();
    const older = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-baseline-partial",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
    });
    const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
    const sourceId = "88888888-8888-4888-8888-888888888888";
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
      createdAt: START,
      updatedAt: START,
    });
    const before = await store.listWeeklyProductIndicators(sourceId, isoWeekCycleKey(WEEKLY_AT), ORG_A);
    assert.equal(before.length, 0);
    const categoryKey = categoryKeyFromUrl(CATEGORY);
    const baseline = weeklyProductFromObserved({
      id: "99999999-9999-4999-8999-999999999999",
      sourceId,
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      familyId: OLD_FAMILY,
      canonicalUrl: OLD_URL,
      cycleKey: isoWeekCycleKey(WEEKLY_AT),
      acquiredAt: WEEKLY_AT,
      categoryKeys: [categoryKey],
      coverageStatus: "complete",
      colorIds: ["100"],
      priceAmount: "10.00",
      currency: "EUR",
      variantRows: null,
      popularity: null,
      prior: null,
      finalizedAt: WEEKLY_AT,
      createdAt: WEEKLY_AT,
    });
    await store.saveWeeklyIndicator(baseline);
    const page = await readResults(service, older.id, new URLSearchParams());
    const card = page.results.find((result) => result.productUrl === OLD_URL);
    assert.equal(card?.commercial?.observedAt, observedAt);
    assert.equal(card?.commercial?.price.amount, "49.99");
    assert.equal(card?.commercial?.price.direction, null);
    assert.equal(card?.commercial?.cycle, "initial");
    assert.notEqual(card?.commercial?.observedAt, WEEKLY_AT);
    const stored = await store.listWeeklyProductIndicators(sourceId, isoWeekCycleKey(WEEKLY_AT), ORG_A);
    const storedProduct = stored.find((row) => row.recordKind === "product");
    assert.equal(stored.length, 1);
    assert.equal(storedProduct?.coverageStatus, "complete");
    assert.equal(storedProduct?.acquiredAt, WEEKLY_AT);
    assert.equal(storedProduct?.payload.price?.amount, "10.00");
    const partialRows = await store.listWeeklyProductIndicators(sourceId, isoWeekCycleKey(observedAt), ORG_A);
    assert.equal(partialRows.some((row) => row.coverageStatus === "partial"), false);
  });

  it("keeps a stable projection and isolates the other organization", async () => {
    const { service, store, clock, monitor, token } = await foundation();
    const observedAt = clock.now().toISOString();
    const older = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-stable",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
    });
    const first = await service.readCommercialFamilyReadings(ORG_A, monitor.id, older.id);
    const second = await service.readCommercialFamilyReadings(ORG_A, monitor.id, older.id);
    assert.deepEqual(second, first);
    assert.equal(first[0]?.reading.observedAt, observedAt);
    assert.equal(first[0]?.reading.productUrl, OLD_URL);

    const otherMonitor = await service.createMonitor({
      organizationId: ORG_B,
      userId: USER_B,
      configuration: bonoboConfiguration(),
    });
    const foreign = await service.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B });
    const otherJob = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_B,
      monitorId: otherMonitor.id,
    });
    await service.ingestMonitorCompanionBatch({
      token: foreign.token,
      jobId: otherJob.id,
      batchId: "batch-org-b",
      observations: [observation({ url: NEW_URL, familyId: NEW_FAMILY, observedAt, price: "15.00" })],
    });
    await service.finishMonitorCompanionCollection({
      token: foreign.token,
      jobId: otherJob.id,
      report: { outcome: "interrupted", categories: [partialReport("extraction_failure")] },
    });
    const otherReading = await service.readCommercialFamilyReadings(ORG_B, otherMonitor.id, otherJob.id);
    assert.equal(otherReading[0]?.reading.productUrl, NEW_URL);
    assert.equal(otherReading.some((item) => item.reading.productUrl === OLD_URL), false);
    await assert.rejects(
      () => service.readCommercialFamilyReadings(ORG_B, otherMonitor.id, older.id),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
    const observations = await store.listObservations(ORG_A, older.id);
    const projected = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations,
      now: "2026-12-20T00:00:00.000Z",
    });
    const again = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations,
      now: "2026-12-20T00:00:00.000Z",
    });
    assert.deepEqual(again, projected);
    assert.equal(projected[0]?.id, observations[0]?.id);
    assert.equal(projected[0]?.coverageStatus, "partial");
    const leaked = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_B,
      observations,
      now: START,
    });
    assert.equal(leaked.length, 0);
  });

  it("retains partial and failed coverage diagnostics and historical results after a new application service", async () => {
    const { service, store, clock, monitor, token } = await foundation();
    const observedAt = clock.now().toISOString();
    const partial = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-diagnostic",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
    });
    const failed = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt,
      url: NEW_URL,
      familyId: NEW_FAMILY,
      batchId: "batch-failed",
      reason: "access_denied",
      outcome: "access_denied",
      price: "15.00",
    });
    assert.equal(failed.status, "blocked");
    assert.deepEqual(partial.progress.categoryCoverageDiagnostics, [
      {
        categoryUrl: CATEGORY,
        reason: "unconfirmed_natural_end",
        pagesRead: 1,
        declaredListingCount: 10,
        enumeratedProductLinks: 1,
      },
    ]);
    assert.equal(failed.progress.categoryCoverageDiagnostics?.[0]?.reason, "access_denied");

    const restarted = restartedService(store, clock.now);
    const partialAgain = await restarted.getMonitorJob(ORG_A, partial.id);
    const failedAgain = await restarted.getMonitorJob(ORG_A, failed.id);
    assert.deepEqual(partialAgain.progress.categoryCoverageDiagnostics, partial.progress.categoryCoverageDiagnostics);
    assert.deepEqual(failedAgain.progress.categoryCoverageDiagnostics, failed.progress.categoryCoverageDiagnostics);
    const page = await readResults(restarted, partial.id, new URLSearchParams());
    const card = page.results.find((result) => result.productUrl === OLD_URL);
    assert.equal(card?.observedAt, observedAt);
    assert.equal(card?.commercial?.observedAt, observedAt);
    assert.equal(card?.commercial?.cycle, "initial");
    assert.equal(card?.commercial?.price.direction, null);
    assert.equal(page.results.length > 0, true);
  });

  it("accepts extension 0.4.0 and does not invent V2 deltas for an observation without browser evidence", async () => {
    assert.equal(COMPANION_VERSION, "0.4.2");
    assert.equal(companionVersionAccepted("0.4.1"), true);
    assert.equal(companionVersionAccepted("0.4.0"), true);
    const { service, clock, monitor, token } = await foundation();
    const observedAt = clock.now().toISOString();
    const job = await collect({
      service,
      monitorId: monitor.id,
      token,
      observedAt,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-040",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
      variants: false,
    });
    const page = await readResults(service, job.id, new URLSearchParams());
    const card = page.results.find((result) => result.productUrl === OLD_URL);
    assert.ok(card);
    assert.equal(card.observedAt, observedAt);
    assert.equal(card.commercial, null);
    assert.equal(card.score.scoreType, "BESTSELLER_SCORE");
  });

  it("keeps a selected Toscane execution on its public weekly evidence", async () => {
    const clock = createClock(START);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
    const sourceId = "12121212-1212-4121-8121-121212121212";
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
      createdAt: START,
      updatedAt: START,
    });
    const categoryKey = categoryKeyFromUrl(PANTALONS);
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "13131313-1313-4131-8131-131313131313",
        sourceId,
        registeredSourceId: "toscane",
        familyId: "toscane-family",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-toscane-family-coul-1.htm",
        cycleKey: isoWeekCycleKey(START),
        acquiredAt: START,
        categoryKeys: [categoryKey],
        coverageStatus: "complete",
        colorIds: ["noir"],
        priceAmount: "89.00",
        currency: "EUR",
        variantRows: null,
        popularity: null,
        prior: null,
        finalizedAt: START,
        createdAt: START,
      }),
    );
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1 as const,
        name: "Toscane history",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "categories" as const, categoryUrls: [PANTALONS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte" as const, minimum: 3 },
      },
    });
    const job = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const readings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
    assert.equal(readings.length, 1);
    assert.equal(readings[0]?.reading.observedAt, START);
    assert.equal(readings[0]?.reading.price.amount, "89.00");
    assert.equal(readings[0]?.reading.cycle, "initial");
    assert.equal(readings[0]?.reading.sourceId, "toscane");
    const bonobo = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await collect({
      service,
      monitorId: bonobo.id,
      token: issued.token,
      observedAt: START,
      url: OLD_URL,
      familyId: OLD_FAMILY,
      batchId: "batch-beside-toscane",
      reason: "unconfirmed_natural_end",
      outcome: "interrupted",
    });
    const again = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
    assert.deepEqual(again, readings);
  });
});

describe("point-in-time identity", () => {
  it("uses the observation timestamp and does not guess among several categories", () => {
    const observationRow = {
      id: "55555555-5555-4555-8555-555555555555",
      organizationId: ORG_A,
      sourceId: "bonobo",
      familyId: OLD_FAMILY,
      productUrl: OLD_URL,
      observedAt: START,
      categoryIds: [],
      payload: {
        price: { amount: "49.99", currency: "EUR" },
        colorPatternIds: ["5260"],
        browserEvidence: {
          v: 1,
          variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }],
          popularity: null,
        },
      },
    } as unknown as MonitorObservation;
    const oneCategory = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations: [observationRow],
      now: "2026-12-20T00:00:00.000Z",
      fallbackCategoryKeys: [categoryKeyFromUrl(CATEGORY)],
    });
    assert.equal(oneCategory[0]?.id, observationRow.id);
    assert.equal(oneCategory[0]?.acquiredAt, START);
    assert.equal(oneCategory[0]?.createdAt, START);
    assert.equal(oneCategory[0]?.coverageStatus, "partial");
    assert.equal(oneCategory[0]?.payload.price?.comparable, false);
    const several = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations: [observationRow],
      now: START,
      fallbackCategoryKeys: ["robes", "jeans"],
    });
    assert.equal(several.length, 0);
  });
});
