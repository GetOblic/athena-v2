/**
 * M10.3B controlled weekly scheduled acquisition.
 * Memory store only. Fixture fetches only. No live retailer requests.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { MonitorJob, SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  weeklyAcquisitionGate,
  weeklyScheduledAcquisitionDue,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import {
  isoWeekCycleKey,
  WEEKLY_OWNERSHIP_LEASE_MS,
  weeklyRecordOrganization,
} from "../../services/monitor/wsi/weeklyIndicator";
import { runAthenaMonitorWorker } from "../../workers/athenaMonitorWorker";
import { ORG_A, ORG_B, USER_A, toscaneConfiguration } from "./helpers";

const TOSCENE_SOURCE = "44444444-4444-4444-8444-444444444444";
const ARMAND_SOURCE = "44444444-4444-4444-8444-44444444444a";
const MONITOR_A = "88888888-8888-4888-8888-888888888881";
const MONITOR_B = "88888888-8888-4888-8888-888888888882";
const MONITOR_C = "88888888-8888-4888-8888-888888888883";
const MONITOR_ARMAND = "88888888-8888-4888-8888-88888888888a";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const PAGE_2 = "https://www.toscane-boutique.fr/fr/pantalons-c-6-page-2.htm";
const PRODUCT_100 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm";
const PRODUCT_200 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm";
const PRODUCT_300 = "https://www.toscane-boutique.fr/fr/robes/toscane/c-p-300-coul-3.htm";
const ARMAND_HOME = "https://www.armandthiery.fr/";
const ARMAND_ROBES = "https://www.armandthiery.fr/fr/femme/robes-c-18.htm";
const ARMAND_PRODUCT = "https://www.armandthiery.fr/fr/robes/armand-thiery-femme/robe-courte-col-mao-p-3490-coul-14.htm";
const PANTS_KEY = categoryKeyFromUrl(PANTALONS);
const ROBES_KEY = categoryKeyFromUrl(ROBES);
const ARMAND_KEY = categoryKeyFromUrl(ARMAND_ROBES);

const WINTER_BEFORE = "2026-01-12T12:59:00.000Z";
const WINTER_DUE = "2026-01-12T13:00:00.000Z";
const SUMMER_BEFORE = "2026-07-13T11:59:00.000Z";
const SUMMER_DUE = "2026-07-13T12:00:00.000Z";
const PARIS_MONDAY_BOUNDARY = "2026-01-11T23:30:00.000Z";
const CATCH_UP = "2026-01-14T10:00:00.000Z";
const NEXT_MONDAY_BEFORE = "2026-01-19T12:00:00.000Z";
const CYCLE = isoWeekCycleKey(WINTER_DUE);
const ALLOWLIST = weeklyAcquisitionGate({
  ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott",
});

function productHtml(familyId: string, colorId: string): string {
  return `<html><head><script type="application/ld+json">{"@type":"Product","name":"Family ${familyId}","offers":{"price":"59.95","priceCurrency":"EUR"}}</script></head><body><ul>
<li id="p${familyId}-${colorId}" data-params="{ colorID: ${colorId}, colorLbl: 'Noir' }">Noir</li>
<li data-cID="${colorId}" class="btn btn-default" data-params="{ optionID: 10, ref: 'R10' }">38</li>
</ul></body></html>`;
}

function sortMarkup(): string {
  return `<ul id="tri"><li id="t-best" class="selected filter" data-value="ventes">Popularité</li></ul><input type="hidden" name="tri" value="ventes">`;
}

function armandListing(): string {
  return `<ul id="tri"><li id="t-best" class="selected filter" data-value="ventes">Popularité</li></ul>
<input type="hidden" name="tri" value="">
<input id="currentList" value="robes/armand-thiery-femme/robe-courte-col-mao-p-3490">
<li class="prod" data-params="{ prodid: 3490, colorid: '14' }"><a href="${ARMAND_PRODUCT}">card</a></li>`;
}

function catalog(requested: string[]): MonitorPageFetch {
  return async ({ url }) => {
    requested.push(url);
    if (url.includes("armandthiery.fr")) {
      if (url.includes("-p-3490-")) {
        return {
          ok: true,
          finalUrl: ARMAND_PRODUCT,
          status: 200,
          bodyText: readFileSync("tests/monitor/fixtures/armand-thiery/product-3490.html", "utf8"),
        };
      }
      return { ok: true, finalUrl: url, status: 200, bodyText: armandListing() };
    }
    const path = new URL(url).pathname;
    const tri = new URL(url).searchParams.get("tri");
    if (path.endsWith("/pantalons-c-6-page-2.htm")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: `${sortMarkup()}<a href="${PRODUCT_200}">card</a>` };
    }
    if (path.endsWith("/pantalons-c-6.htm") && tri === "ventes") {
      return {
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: `${sortMarkup()}<a href="${PRODUCT_100}">card</a><link rel="next" href="${PAGE_2}">`,
      };
    }
    if (path.endsWith("/pantalons-c-6.htm")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: `<a href="${PRODUCT_100}">a</a><a href="${PRODUCT_200}">b</a>` };
    }
    if (path.endsWith("/robes-c-4.htm") && tri === "ventes") {
      return { ok: true, finalUrl: url, status: 200, bodyText: `${sortMarkup()}<a href="${PRODUCT_300}">card</a>` };
    }
    if (path.endsWith("/robes-c-4.htm")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: `<a href="${PRODUCT_300}">c</a>` };
    }
    if (path.endsWith("-p-100-coul-1.htm")) return { ok: true, finalUrl: url, status: 200, bodyText: productHtml("100", "1") };
    if (path.endsWith("-p-200-coul-2.htm")) return { ok: true, finalUrl: url, status: 200, bodyText: productHtml("200", "2") };
    if (path.endsWith("-p-300-coul-3.htm")) return { ok: true, finalUrl: url, status: 200, bodyText: productHtml("300", "3") };
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "FETCH_FAILED" };
  };
}

async function ensureSource(
  store: ReturnType<typeof createMemoryMonitorStore>,
  website: string,
  id: string,
  now: string,
) {
  const identity = normalizeSupportedWebsite(website);
  const source: SharedMonitorSource = {
    id,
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
    createdAt: now,
    updatedAt: now,
  };
  await store.ensureSharedSource(source);
  return source;
}

async function insertMonitor(
  store: ReturnType<typeof createMemoryMonitorStore>,
  input: {
    id: string;
    organizationId: string;
    name: string;
    configuration: MonitorJob["configurationSnapshot"];
    now: string;
  },
) {
  await store.insertMonitor({
    id: input.id,
    organizationId: input.organizationId,
    name: input.name,
    configurationVersion: 1,
    configuration: input.configuration!,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: input.now,
    updatedAt: input.now,
  });
}

function armandConfiguration() {
  return {
    version: 1 as const,
    name: "Armand Thiery robes",
    objective: "Find families with several distinct color patterns.",
    sources: [
      {
        sourceId: "armand-thiery",
        websiteUrl: ARMAND_HOME,
        selection: { mode: "categories" as const, categoryUrls: [ARMAND_ROBES] },
      },
    ],
    criterion: { id: "distinctColorPatternCount", operator: "gte" as const, minimum: 2 },
  };
}

async function seeded(now = WINTER_DUE) {
  const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "full" } });
  await ensureSource(store, "https://www.toscane-boutique.fr/", TOSCENE_SOURCE, now);
  await ensureSource(store, ARMAND_HOME, ARMAND_SOURCE, now);
  const pants = toscaneConfiguration({ selection: { mode: "categories", categoryUrls: [PANTALONS] } });
  const robes = toscaneConfiguration({
    name: "Robes",
    selection: { mode: "categories", categoryUrls: [ROBES] },
  });
  await insertMonitor(store, { id: MONITOR_A, organizationId: ORG_A, name: pants.name, configuration: pants, now });
  await insertMonitor(store, { id: MONITOR_B, organizationId: ORG_B, name: robes.name, configuration: robes, now });
  await insertMonitor(store, {
    id: MONITOR_C,
    organizationId: ORG_A,
    name: "Pants again",
    configuration: pants,
    now,
  });
  await insertMonitor(store, {
    id: MONITOR_ARMAND,
    organizationId: ORG_A,
    name: "Armand Thiery robes",
    configuration: armandConfiguration(),
    now,
  });
  return { store, pants };
}

function deliveredJob(configuration: MonitorJob["configurationSnapshot"], now: string): MonitorJob {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    organizationId: ORG_A,
    monitorId: MONITOR_A,
    status: "completed",
    configurationVersion: 1,
    configurationSnapshot: configuration,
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
    progress: { version: 1, familiesDiscovered: 0, familiesAnalyzed: 0, familiesPersisted: 0 },
    sourceCoverage: [],
    executionCursor: { version: 1, sources: [] },
    errorCode: null,
    errorMessage: null,
    errorMetadata: null,
    attemptCount: 1,
    startedAt: now,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function watchStore(store: ReturnType<typeof createMemoryMonitorStore>) {
  const originalDemand = store.listWeeklyDemandMonitors.bind(store);
  const originalManifest = store.getWeeklyManifest.bind(store);
  const counts = { demand: 0, manifests: 0 };
  store.listWeeklyDemandMonitors = async () => {
    counts.demand += 1;
    return originalDemand();
  };
  store.getWeeklyManifest = async (sourceId, cycleKey, categoryKey) => {
    counts.manifests += 1;
    return originalManifest(sourceId, cycleKey, categoryKey);
  };
  return counts;
}

async function runWorker(input: {
  store: ReturnType<typeof createMemoryMonitorStore>;
  now: () => Date;
  fetchPage: MonitorPageFetch;
  weekly?: typeof ALLOWLIST | { enabled: false; registeredSourceId: null };
  schedule?: boolean;
  maxPolls: number;
  claim?: (polls: number) => { disposition: "claimed"; job: MonitorJob } | null;
}) {
  let polls = 0;
  let stopping = false;
  await runAthenaMonitorWorker({
    service: {
      async claimNextMonitorJob() {
        polls += 1;
        if (polls >= input.maxPolls) stopping = true;
        return input.claim?.(polls) ?? null;
      },
      async yieldMonitorJob() {
        return null;
      },
    } as never,
    store: input.store,
    weeklyAcquisition: input.weekly ?? ALLOWLIST,
    weeklySchedule: input.schedule === true,
    shouldStop: () => stopping,
    sleep: async () => undefined,
    pollIntervalMs: 1,
    now: input.now,
    fetchPage: input.fetchPage,
    resources: { close() {} } as never,
    closeOnStop: false,
  });
  return polls;
}

describe("weekly scheduled acquisition", () => {
  it("keeps idle acquisition silent when the schedule is off and preserves manual acquisition", async () => {
    const { store, pants } = await seeded();
    const counts = watchStore(store);
    const idleRequests: string[] = [];
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: catalog(idleRequests),
      schedule: false,
      maxPolls: 3,
    });
    assert.equal(counts.demand, 0);
    assert.equal(idleRequests.length, 0);

    const job = deliveredJob(pants, WINTER_DUE);
    await store.insertJob(job);
    const requested: string[] = [];
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: catalog(requested),
      schedule: false,
      maxPolls: 2,
      claim: (polls) => (polls === 1 ? { disposition: "claimed", job: { ...job, status: "processing" } } : null),
    });
    assert.equal(requested.some((url) => url.includes("-p-100-")), true);
    assert.equal(requested.some((url) => url.includes("robes") || url.includes("armandthiery")), false);
    assert.deepEqual((await store.getWeeklyManifest(TOSCENE_SOURCE, CYCLE, PANTS_KEY))?.categoryKeys, [PANTS_KEY]);
  });

  it("does not schedule when the allowlist is disabled", async () => {
    const { store } = await seeded();
    const counts = watchStore(store);
    const requested: string[] = [];
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: catalog(requested),
      weekly: weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_SCHEDULE: "on" }),
      schedule: true,
      maxPolls: 3,
    });
    assert.equal(ALLOWLIST.enabled, true);
    assert.equal(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,breal" }).enabled, false);
    assert.equal(counts.demand, 0);
    assert.equal(requested.length, 0);
  });

  it("does not read demand or fetch before Monday 14:00 Paris, including the UTC boundary", async () => {
    for (const instant of [WINTER_BEFORE, SUMMER_BEFORE, PARIS_MONDAY_BOUNDARY, NEXT_MONDAY_BEFORE]) {
      const { store } = await seeded(instant);
      const counts = watchStore(store);
      const requested: string[] = [];
      assert.equal(weeklyScheduledAcquisitionDue(new Date(instant)), false, instant);
      await runWorker({
        store,
        now: () => new Date(instant),
        fetchPage: catalog(requested),
        schedule: true,
        maxPolls: 3,
      });
      assert.equal(counts.demand, 0, instant);
      assert.equal(counts.manifests, 0, instant);
      assert.equal(requested.length, 0, instant);
      assert.equal(await store.getWeeklyManifest(TOSCENE_SOURCE, isoWeekCycleKey(WINTER_DUE)), null);
    }
  });

  it("acquires the public demand union at Monday 14:00 Paris in winter and summer", async () => {
    for (const instant of [WINTER_DUE, SUMMER_DUE]) {
      const { store } = await seeded(instant);
      const requested: string[] = [];
      const cycleKey = isoWeekCycleKey(instant);
      assert.equal(weeklyScheduledAcquisitionDue(new Date(instant)), true, instant);
      await runWorker({
        store,
        now: () => new Date(instant),
        fetchPage: catalog(requested),
        schedule: true,
        maxPolls: 6,
      });
      assert.equal(requested.filter((url) => url.includes("pantalons") && url.includes("-p-100-")).length, 1);
      assert.equal(requested.some((url) => url.includes("robes-c-4")), true);
      assert.equal(requested.some((url) => url.includes("armandthiery.fr")), true);
      assert.equal(requested.some((url) => url.includes("pamelascott") || url.includes("breal")), false);
      assert.deepEqual((await store.getWeeklyManifest(TOSCENE_SOURCE, cycleKey, PANTS_KEY))?.categoryKeys, [PANTS_KEY]);
      assert.deepEqual((await store.getWeeklyManifest(TOSCENE_SOURCE, cycleKey, ROBES_KEY))?.categoryKeys, [ROBES_KEY]);
      assert.deepEqual((await store.getWeeklyManifest(ARMAND_SOURCE, cycleKey, ARMAND_KEY))?.categoryKeys, [ARMAND_KEY]);
      const publicRows = await store.listWeeklyProductIndicators(TOSCENE_SOURCE, cycleKey, null);
      assert.equal(publicRows.length > 0, true);
      assert.equal(publicRows.every((record) => weeklyRecordOrganization(record) == null), true);
      assert.equal((await store.listWeeklyProductIndicators(TOSCENE_SOURCE, cycleKey, ORG_A)).length, 0);
    }
  });

  it("catches up later in the same Paris week and does not backfill the previous cycle", async () => {
    const { store } = await seeded(CATCH_UP);
    const requested: string[] = [];
    await runWorker({
      store,
      now: () => new Date(CATCH_UP),
      fetchPage: catalog(requested),
      schedule: true,
      maxPolls: 6,
    });
    assert.equal(isoWeekCycleKey(CATCH_UP), CYCLE);
    assert.equal(requested.some((url) => url.includes("-p-100-")), true);
    assert.equal((await store.getWeeklyManifest(TOSCENE_SOURCE, CYCLE, PANTS_KEY))?.finalizedAt != null, true);

    const nextWeek = await seeded(NEXT_MONDAY_BEFORE);
    const later: string[] = [];
    await runWorker({
      store: nextWeek.store,
      now: () => new Date(NEXT_MONDAY_BEFORE),
      fetchPage: catalog(later),
      schedule: true,
      maxPolls: 3,
    });
    assert.equal(later.length, 0);
    assert.equal(await nextWeek.store.getWeeklyManifest(TOSCENE_SOURCE, CYCLE), null);
    assert.equal(await nextWeek.store.getWeeklyManifest(TOSCENE_SOURCE, isoWeekCycleKey(NEXT_MONDAY_BEFORE)), null);
  });

  it("does not reread demand or manifests after a scheduled pass has settled", async () => {
    const { store } = await seeded();
    const counts = watchStore(store);
    const requested: string[] = [];
    let settledDemand = -1;
    let settledManifests = -1;
    let settledFetches = -1;
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: catalog(requested),
      schedule: true,
      maxPolls: 8,
      claim: (polls) => {
        if (polls === 5) {
          settledDemand = counts.demand;
          settledManifests = counts.manifests;
          settledFetches = requested.length;
        }
        return null;
      },
    });
    assert.equal(settledDemand > 0, true);
    assert.equal(settledFetches > 0, true);
    assert.equal(counts.demand, settledDemand);
    assert.equal(counts.manifests, settledManifests);
    assert.equal(requested.length, settledFetches);
  });

  it("reuses finalized evidence after restart with zero duplicate fetches", async () => {
    const { store } = await seeded();
    const first: string[] = [];
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: catalog(first),
      schedule: true,
      maxPolls: 6,
    });
    assert.equal(first.length > 0, true);
    const restarted: string[] = [];
    await runWorker({
      store,
      now: () => new Date(CATCH_UP),
      fetchPage: async ({ url }) => {
        restarted.push(url);
        return { ok: false, finalUrl: url, status: 500, bodyText: null };
      },
      schedule: true,
      maxPolls: 6,
    });
    assert.equal(restarted.length, 0);
    assert.equal((await store.getWeeklyManifest(TOSCENE_SOURCE, CYCLE, PANTS_KEY))?.coverageStatus, "complete");
  });

  it("does not scrape twice when a manual owner holds the category", async () => {
    const { store, pants } = await seeded();
    let releaseOwner: () => void = () => undefined;
    const holdOwner = new Promise<void>((resolve) => {
      releaseOwner = resolve;
    });
    let markOpened: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => {
      markOpened = resolve;
    });
    let paused = false;
    const ownerRequests: string[] = [];
    const owner = acquireWeeklySource({
      store,
      now: WINTER_DUE,
      registeredSourceId: "toscane",
      fetchPage: async (page) => {
        if (!paused) {
          paused = true;
          markOpened();
          await holdOwner;
        }
        return catalog(ownerRequests)(page);
      },
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    await opened;
    const scheduledRequests: string[] = [];
    const counts = watchStore(store);
    let current = Date.parse(WINTER_DUE);
    let heldDemand = -1;
    await runWorker({
      store,
      now: () => new Date(current),
      fetchPage: catalog(scheduledRequests),
      schedule: true,
      maxPolls: 8,
      claim: (polls) => {
        if (polls === 5) heldDemand = counts.demand;
        return null;
      },
    });
    assert.equal(scheduledRequests.some((url) => url.includes("pantalons")), false);
    assert.equal(heldDemand > 0, true);
    assert.equal(counts.demand, heldDemand);
    releaseOwner();
    const owned = await owner;
    assert.equal(owned.action, "acquired");
    current += WEEKLY_OWNERSHIP_LEASE_MS;
    const reused: string[] = [];
    await runWorker({
      store,
      now: () => new Date(current),
      fetchPage: catalog(reused),
      schedule: true,
      maxPolls: 6,
    });
    assert.equal(reused.some((url) => url.includes("pantalons")), false);
    assert.equal(ownerRequests.filter((url) => url.includes("-p-100-")).length, 1);
  });

  it("lets a claimed customer job run between scheduled retailers", async () => {
    const { store, pants } = await seeded();
    const job = deliveredJob(pants, WINTER_DUE);
    await store.insertJob(job);
    const requested: string[] = [];
    const order: string[] = [];
    await runWorker({
      store,
      now: () => new Date(WINTER_DUE),
      fetchPage: async (page) => {
        if (page.url.includes("toscane-boutique.fr") && !order.includes("toscane")) order.push("toscane");
        if (page.url.includes("armandthiery.fr") && !order.includes("armand-thiery")) order.push("armand-thiery");
        return catalog(requested)(page);
      },
      schedule: true,
      maxPolls: 8,
      claim: (polls) => {
        if (polls === 2) {
          order.push("job");
          return { disposition: "claimed", job: { ...job, status: "processing" } };
        }
        return null;
      },
    });
    assert.deepEqual(order.slice(0, 3), ["toscane", "job", "armand-thiery"]);
    assert.equal((await store.getJobById(job.id))?.status, "completed");
    assert.equal((await store.getWeeklyManifest(ARMAND_SOURCE, CYCLE, ARMAND_KEY))?.finalizedAt != null, true);
  });
});
