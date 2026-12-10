/**
 * Private browser weekly writes stay off unless the process value is exactly "on".
 * Synthetic fixtures only. No retailer requests and no database.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import type { MonitorObservation } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import {
  ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV,
  persistBrowserWeeklyBaseline,
  pointInTimeBrowserProducts,
  privateWeeklyWritesEnabled,
} from "../../services/monitor/wsi/browserWeeklyPersistence";
import { weeklyAcquisitionGate } from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { isoWeekCycleKey, weeklyProductFromObserved, weeklyRecordOrganization } from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const NOW = "2026-12-10T12:00:00.000Z";
const TOSCANE = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";

const DISABLED = ["", "1", "true", "yes", "ON", "On", " on ", "off", "toscane"] as const;

function browserObservation(): MonitorObservation {
  return {
    id: "55555555-5555-4555-8555-555555555555",
    organizationId: ORG_A,
    monitorId: "66666666-6666-4666-8666-666666666666",
    jobId: "77777777-7777-4777-8777-777777777777",
    sourceId: "bonobo",
    familyId: "3612527282036",
    productUrl: "https://www.bonoboplanet.com/robe-36125272820365260.html",
    observedAt: NOW,
    thresholdMatch: true,
    payloadVersion: 1,
    payload: {
      version: 1,
      productName: "Robe",
      category: "Robes",
      price: { amount: "49.99", currency: "EUR" },
      colorPatternIds: ["5260"],
      colorPatternNames: ["Noir"],
      distinctVariationCount: 1,
      sizes: ["36"],
      lengths: null,
      imageUrl: null,
      thresholdMatch: true,
      browserEvidence: {
        v: 1,
        variants: [{ optionId: "36", ref: null, colorId: "5260", state: "AVAILABLE" }],
        popularity: null,
      },
    } as MonitorObservation["payload"],
    publicObservationId: "",
    sharedSourceId: "",
    reused: false,
    adapterId: "sfra",
    adapterVersion: "1",
    schemaVersion: 1,
    contentKey: "browser:test",
    categoryIds: [categoryKeyFromUrl(CATEGORY)],
    discoveryCoverageId: null,
    createdAt: NOW,
    acquisitionChannel: "browser_companion",
    parserVersion: "1",
    provenance: { version: 1, channel: "browser_companion", adapterId: "sfra", adapterVersion: "1", parserVersion: "1" },
  };
}

function completeInput(store: Parameters<typeof persistBrowserWeeklyBaseline>[0]["store"]) {
  return {
    store,
    organizationId: ORG_A,
    registeredSourceId: "bonobo",
    selection: { mode: "categories" as const, categoryUrls: [CATEGORY], categoryIds: [categoryKeyFromUrl(CATEGORY)] },
    observations: [browserObservation()],
    reports: [
      {
        categoryUrl: CATEGORY,
        reason: "natural_end",
        pagesRead: 1,
        declaredListingCount: 1,
        enumeratedProductLinks: 1,
        naturalEnd: true,
      },
    ],
    now: NOW,
    complete: true,
  };
}

async function withPrivateWrites<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
  const previous = process.env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV];
  if (value === undefined) delete process.env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV];
  else process.env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV] = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV];
    else process.env[ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV] = previous;
  }
}

async function bonoboSource(store: Parameters<typeof persistBrowserWeeklyBaseline>[0]["store"]) {
  const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
  await store.ensureSharedSource({
    id: SOURCE,
    normalizedHost: identity.normalizedHost,
    canonicalUrl: identity.canonicalUrl,
    registeredSourceId: identity.registeredSourceId,
    platform: identity.platform,
    adapterId: identity.adapterId,
    adapterVersion: identity.adapterVersion,
    extractionConfig: identity.extractionConfig,
    discoveryStatus: "pending",
    lastDiscoveredAt: NOW,
    accessStatus: "feasible",
    retryAfter: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

describe("private weekly write guard", { concurrency: false }, () => {
  it("accepts only the exact value on", () => {
    assert.equal(privateWeeklyWritesEnabled({}), false);
    assert.equal(privateWeeklyWritesEnabled({ [ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV]: undefined }), false);
    for (const value of DISABLED) {
      assert.equal(privateWeeklyWritesEnabled({ [ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV]: value }), false, value);
    }
    assert.equal(privateWeeklyWritesEnabled({ [ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV]: "on" }), true);
  });

  it("skips private persistence for every value other than on and still writes when the value is on", async () => {
    const { store } = createFoundation({ clock: createClock(NOW), plans: { [ORG_A]: "full" } });
    await bonoboSource(store);
    for (const value of [undefined, ...DISABLED]) {
      const result = await withPrivateWrites(value, () => persistBrowserWeeklyBaseline(completeInput(store)));
      assert.equal(result.action, "skipped", String(value));
    }
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), ORG_A)).length, 0);
    const enabled = await withPrivateWrites("on", () => persistBrowserWeeklyBaseline(completeInput(store)));
    assert.equal(enabled.action, "established");
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), ORG_A)).length, 1);
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), null)).length, 0);
  });

  it("does not throw before a browser execution can finish when writes are off", async () => {
    const { store } = createFoundation({ clock: createClock(NOW), plans: { [ORG_A]: "full" } });
    const skipped = await withPrivateWrites(undefined, () =>
      persistBrowserWeeklyBaseline({ ...completeInput(store), organizationId: "not-a-uuid" }),
    );
    assert.equal(skipped.action, "skipped");
    await withPrivateWrites("on", async () => {
      await assert.rejects(
        () => persistBrowserWeeklyBaseline({ ...completeInput(store), organizationId: "not-a-uuid" }),
        (error: unknown) => error instanceof MonitorOperationError,
      );
    });
  });

  it("completes a browser execution and keeps ordinary observations while private writes are off", async () => {
    await withPrivateWrites(undefined, async () => {
      const { service, store, monitor, token } = await bonoboCollection();
      await bonoboSource(store);
      let weeklySaves = 0;
      const saveWeeklyIndicator = store.saveWeeklyIndicator.bind(store);
      store.saveWeeklyIndicator = async (record) => {
        weeklySaves += 1;
        return saveWeeklyIndicator(record);
      };
      const finished = await service.finishMonitorCompanionCollection({
        token,
        jobId: monitor.jobId,
        report: {
          outcome: "completed_category",
          categories: [
            {
              categoryUrl: CATEGORY,
              reason: "natural_end",
              pagesRead: 1,
              declaredListingCount: 1,
              enumeratedProductLinks: 1,
              naturalEnd: true,
              safetyBoundHit: false,
              accessDenied: false,
            },
          ],
        },
      });
      assert.equal(finished.status, "completed");
      const observations = await store.listObservations(ORG_A, monitor.jobId);
      assert.equal(observations.length, 1);
      assert.equal(observations[0]?.productUrl, "https://www.bonoboplanet.com/robe-36125272820365260.html");
      assert.equal(weeklySaves, 0);
      assert.equal((await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), ORG_A)).length, 0);
      const projected = pointInTimeBrowserProducts({
        registeredSourceId: "bonobo",
        organizationId: ORG_A,
        observations,
        now: NOW,
      });
      assert.equal(projected.length, 1);
      assert.equal(projected[0]?.coverageStatus, "partial");
      assert.equal(projected[0]?.finalizedAt, null);
    });
  });

  it("enables the existing private baseline through the browser finish path when the value is on", async () => {
    await withPrivateWrites("on", async () => {
      const { service, store, monitor, token } = await bonoboCollection();
      await bonoboSource(store);
      const finished = await service.finishMonitorCompanionCollection({
        token,
        jobId: monitor.jobId,
        report: {
          outcome: "completed_category",
          categories: [
            {
              categoryUrl: CATEGORY,
              reason: "natural_end",
              pagesRead: 1,
              declaredListingCount: 1,
              enumeratedProductLinks: 1,
              naturalEnd: true,
              safetyBoundHit: false,
              accessDenied: false,
            },
          ],
        },
      });
      assert.equal(finished.status, "completed");
      assert.equal((await store.listObservations(ORG_A, monitor.jobId)).length, 1);
      const rows = await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), ORG_A);
      assert.equal(rows.length, 1);
      assert.equal(weeklyRecordOrganization(rows[0]!), ORG_A);
      assert.equal((await store.listWeeklyProductIndicators(SOURCE, isoWeekCycleKey(NOW), null)).length, 0);
    });
  });

  it("keeps public weekly reads and leaves V1 and Toscane acquisition ungated", async () => {
    await withPrivateWrites(undefined, async () => {
      const { store } = createFoundation({ clock: createClock(NOW), plans: { [ORG_A]: "full" } });
      const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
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
        lastDiscoveredAt: NOW,
        accessStatus: "feasible",
        retryAfter: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await store.saveWeeklyIndicator(
        weeklyProductFromObserved({
          id: "99999999-9999-4999-8999-999999999999",
          sourceId,
          registeredSourceId: "toscane",
          organizationId: null,
          familyId: "3612528222200",
          canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/modele-p-3612528222200.htm",
          cycleKey: isoWeekCycleKey(NOW),
          acquiredAt: NOW,
          categoryKeys: [categoryKeyFromUrl(TOSCANE)],
          coverageStatus: "complete",
          colorIds: ["100"],
          priceAmount: "49.00",
          currency: "EUR",
          variantRows: null,
          popularity: null,
          prior: null,
          finalizedAt: NOW,
          createdAt: NOW,
        }),
      );
      const publicRows = await store.listWeeklyProductIndicators(sourceId, isoWeekCycleKey(NOW), null);
      assert.equal(publicRows.length, 1);
      assert.equal(weeklyRecordOrganization(publicRows[0]!), null);
    });
    assert.deepEqual(weeklyAcquisitionGate({ [ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV]: "on" }), {
      enabled: false,
      registeredSourceId: null,
      registeredSourceIds: [],
    });
    assert.deepEqual(
      weeklyAcquisitionGate({
        ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane",
        [ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV]: "off",
      }),
      { enabled: true, registeredSourceId: "toscane", registeredSourceIds: ["toscane"] },
    );
    for (const relativePath of [
      "services/monitor/wsi/weeklyAcquisition.ts",
      "services/monitor/wsi/weeklyAcquisitionGate.ts",
      "workers/athenaMonitorWorker.ts",
      "workers/athenaWorker.ts",
      "ecosystem.config.cjs",
      "ecosystem.monitor-worker.config.cjs",
    ]) {
      assert.equal(readFileSync(relativePath, "utf8").includes(ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES_ENV), false, relativePath);
    }
    assert.equal(readFileSync("services/monitor/wsi/weeklyAcquisition.ts", "utf8").includes("persistBrowserWeeklyBaseline"), false);
  });
});

async function bonoboCollection() {
  const clock = createClock(NOW);
  const built = createFoundation({ clock, plans: { [ORG_A]: "full" } });
  const monitor = await built.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: {
      version: 1,
      name: "Bonobo guard",
      objective: "Find families with several distinct colors.",
      sources: [
        {
          sourceId: "bonobo",
          websiteUrl: "https://www.bonoboplanet.com/",
          selection: { mode: "categories", categoryUrls: [CATEGORY] },
        },
      ],
      criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 4 },
    },
  });
  const issued = await built.service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
  const job = await built.service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
  await built.service.ingestMonitorCompanionBatch({
    token: issued.token,
    jobId: job.id,
    batchId: "batch-guard",
    observations: [
      {
        sourceId: "bonobo",
        familyId: "3612527282036",
        productUrl: "https://www.bonoboplanet.com/robe-36125272820365260.html",
        categoryUrl: CATEGORY,
        productName: "Robe",
        category: "Robes",
        priceAmount: "49.99",
        currency: "EUR",
        colorPatternIds: ["5260"],
        colorPatternNames: ["Noir"],
        distinctVariationCount: 1,
        thresholdMatch: false,
        sizes: ["36"],
        lengths: null,
        imageUrl: null,
        observedAt: NOW,
        variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }],
      },
    ],
  });
  return { ...built, monitor: { ...monitor, jobId: job.id }, token: issued.token };
}
