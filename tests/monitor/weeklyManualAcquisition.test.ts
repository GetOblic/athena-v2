/**
 * WSI-6E2 manual V2 execution.
 * Memory store only. The network double is the fixture fetch below.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { MonitorJob, SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { acquireWeeklySource, shareFetchedProductPages } from "../../services/monitor/wsi/weeklyAcquisition";
import { runAthenaMonitorWorker } from "../../workers/athenaMonitorWorker";
import { ORG_A, ORG_B, USER_A, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-09T06:12:04.000Z";
const MONITOR_A = "88888888-8888-4888-8888-888888888881";
const MONITOR_B = "88888888-8888-4888-8888-888888888882";
const MONITOR_CATALOG = "88888888-8888-4888-8888-888888888883";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const PAGE_2 = "https://www.toscane-boutique.fr/fr/pantalons-c-6-page-2.htm";
const PRODUCT_100 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm";
const PRODUCT_200 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm";
const PRODUCT_300 = "https://www.toscane-boutique.fr/fr/robes/toscane/c-p-300-coul-3.htm";
const PANTS_KEY = categoryKeyFromUrl(PANTALONS);
const ROBES_KEY = categoryKeyFromUrl(ROBES);

function productHtml(familyId: string, colorId: string): string {
  return `<html><head><script type="application/ld+json">{"@type":"Product","name":"Family ${familyId}","offers":{"price":"59.95","priceCurrency":"EUR"}}</script></head><body><ul>
<li id="p${familyId}-${colorId}" data-params="{ colorID: ${colorId}, colorLbl: 'Noir' }">Noir</li>
<li data-cID="${colorId}" class="btn btn-default" data-params="{ optionID: 10, ref: 'R10' }">38</li>
</ul></body></html>`;
}

function sortMarkup(): string {
  return `<ul id="tri"><li id="t-best" class="selected filter" data-value="ventes">Popularité</li></ul><input type="hidden" name="tri" value="ventes">`;
}

function catalog(requested: string[]): MonitorPageFetch {
  return async ({ url }) => {
    requested.push(url);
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

async function seeded() {
  const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "full" } });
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
  const pants = toscaneConfiguration({ selection: { mode: "categories", categoryUrls: [PANTALONS] } });
  const robes = toscaneConfiguration({
    name: "Robes",
    selection: { mode: "categories", categoryUrls: [ROBES] },
  });
  const catalogSelection = toscaneConfiguration({ name: "Catalog", selection: { mode: "whole_catalog" } });
  await store.insertMonitor({
    id: MONITOR_A,
    organizationId: ORG_A,
    name: pants.name,
    configurationVersion: 1,
    configuration: pants,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await store.insertMonitor({
    id: MONITOR_B,
    organizationId: ORG_B,
    name: robes.name,
    configurationVersion: 1,
    configuration: robes,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
  await store.insertMonitor({
    id: MONITOR_CATALOG,
    organizationId: ORG_A,
    name: catalogSelection.name,
    configurationVersion: 1,
    configuration: catalogSelection,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
  return { store, pants, robes, catalogSelection };
}

function deliveredJob(monitorId: string, configuration: MonitorJob["configurationSnapshot"]): MonitorJob {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    organizationId: monitorId === MONITOR_B ? ORG_B : ORG_A,
    monitorId,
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
    startedAt: NOW,
    completedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("manual weekly acquisition", () => {
  it("acquires only the requested monitor categories and reuses that shared evidence", async () => {
    const { store, pants } = await seeded();
    const requested: string[] = [];
    const first = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(requested),
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    assert.equal(first.action, "acquired");
    assert.equal(first.familiesAcquired, 2);
    assert.deepEqual(first.categoryKeys, [PANTS_KEY]);
    assert.equal(requested.some((url) => url.includes("robes") || url.includes("sitemap")), false);
    const again: string[] = [];
    const reused = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(again),
      requestedMonitor: { monitorId: MONITOR_B, sources: pants.sources },
    });
    assert.equal(reused.action, "reused");
    assert.equal(reused.reason, "reused_v2");
    assert.equal(again.length, 0);
  });

  it("does not walk the catalog or another customer's categories", async () => {
    const { store, catalogSelection } = await seeded();
    const requested: string[] = [];
    const skipped = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(requested),
      requestedMonitor: { monitorId: MONITOR_CATALOG, sources: catalogSelection.sources },
    });
    assert.equal(skipped.reason, "no_eligible_demand");
    assert.equal(requested.length, 0);
    assert.equal(await store.getWeeklyManifest(SOURCE, "2026-W50"), null);
  });

  it("reuses a V1 product page body and still fetches an uncached family", async () => {
    const { store, pants } = await seeded();
    const requested: string[] = [];
    const shared = shareFetchedProductPages(catalog(requested));
    await shared({ url: PRODUCT_100, registrableDomain: "toscane-boutique.fr", timeoutMs: 1000 });
    const report = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: shared,
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    assert.equal(report.action, "acquired");
    assert.equal(requested.filter((url) => url.includes("-p-100-")).length, 1);
    assert.equal(requested.filter((url) => url.includes("-p-200-")).length, 1);
  });

  it("acquires only a newly requested category and leaves the finalized category unchanged", async () => {
    const { store, pants, robes } = await seeded();
    const firstRequests: string[] = [];
    await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(firstRequests),
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    const beforeManifest = await store.getWeeklyManifest(SOURCE, "2026-W50", PANTS_KEY);
    const beforeProducts = JSON.stringify(
      (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).filter((record) =>
        record.categoryKeys.includes(PANTS_KEY),
      ),
    );
    const expansion: string[] = [];
    const added = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(expansion),
      requestedMonitor: { monitorId: MONITOR_B, sources: robes.sources },
    });
    assert.equal(added.action, "acquired");
    assert.deepEqual(added.categoryKeys, [ROBES_KEY]);
    assert.equal(expansion.some((url) => url.includes("pantalons")), false);
    assert.equal(expansion.some((url) => url.includes("robes")), true);
    const afterManifest = await store.getWeeklyManifest(SOURCE, "2026-W50", PANTS_KEY);
    assert.equal(afterManifest?.id, beforeManifest?.id);
    assert.deepEqual(afterManifest?.categoryKeys, [PANTS_KEY]);
    assert.equal(afterManifest?.finalizedAt, beforeManifest?.finalizedAt);
    assert.equal(
      JSON.stringify(
        (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).filter((record) =>
          record.categoryKeys.includes(PANTS_KEY),
        ),
      ),
      beforeProducts,
    );
    assert.deepEqual((await store.getWeeklyManifest(SOURCE, "2026-W50", ROBES_KEY))?.categoryKeys, [ROBES_KEY]);
    const original = readFileSync("supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql", "utf8");
    const identity = readFileSync("supabase/migrations/20261209214500_weekly_indicator_category_identity.sql", "utf8");
    assert.match(original, /athena_monitor_weekly_indicators_manifest_uidx/);
    assert.match(original, /finalized weekly indicator records are immutable/);
    assert.match(identity, /athena_monitor_weekly_indicators_manifest_category_uidx/);
    assert.match(identity, /cardinality\(category_keys\) = 1/);
    assert.doesNotMatch(identity, /create table/i);
  });

  it("reuses a shared product page and keeps each category's popularity", async () => {
    const { store, pants, robes } = await seeded();
    const first: string[] = [];
    await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(first),
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    const pantsRow = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).find(
      (record) => record.recordKind === "product" && record.familyId === "100",
    );
    assert.equal(pantsRow?.recordKind === "product" ? pantsRow.payload.popularity?.[0]?.scopeKey : null, PANTS_KEY);
    const expansion: string[] = [];
    const added = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async (page) => {
        expansion.push(page.url);
        const path = new URL(page.url).pathname;
        const tri = new URL(page.url).searchParams.get("tri");
        if (path.endsWith("/robes-c-4.htm") && tri === "ventes") {
          return {
            ok: true,
            finalUrl: page.url,
            status: 200,
            bodyText: `${sortMarkup()}<a href="${PRODUCT_100}">shared</a><a href="${PRODUCT_300}">card</a>`,
          };
        }
        if (path.endsWith("/robes-c-4.htm")) {
          return {
            ok: true,
            finalUrl: page.url,
            status: 200,
            bodyText: `<a href="${PRODUCT_100}">shared</a><a href="${PRODUCT_300}">c</a>`,
          };
        }
        return catalog([])(page);
      },
      requestedMonitor: { monitorId: MONITOR_B, sources: robes.sources },
    });
    assert.equal(added.action, "acquired");
    assert.equal(expansion.some((url) => url.includes("-p-100-")), false);
    assert.equal(expansion.some((url) => url.includes("-p-300-")), true);
    const rows = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).filter(
      (record) => record.recordKind === "product" && record.familyId === "100",
    );
    assert.equal(rows.length, 2);
    const pantsAfter = rows.find((record) => record.categoryKeys[0] === PANTS_KEY);
    const robesRow = rows.find((record) => record.categoryKeys[0] === ROBES_KEY);
    assert.equal(JSON.stringify(pantsAfter), JSON.stringify(pantsRow));
    assert.equal(robesRow?.recordKind === "product" ? robesRow.payload.popularity?.[0]?.scopeKey : null, ROBES_KEY);
    assert.equal(robesRow?.recordKind === "product" ? robesRow.payload.variants?.length : 0, 1);
    assert.equal(
      robesRow?.recordKind === "product" ? robesRow.payload.popularity?.some((fact) => fact.scopeKey === PANTS_KEY) : true,
      false,
    );
  });

  it("lets a different category proceed while the same category waits", async () => {
    const { store, pants, robes } = await seeded();
    let releaseOwner: () => void = () => undefined;
    const holdOwner = new Promise<void>((resolve) => {
      releaseOwner = resolve;
    });
    let markOpened: () => void = () => undefined;
    const opened = new Promise<void>((resolve) => {
      markOpened = resolve;
    });
    let paused = false;
    const owner = acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async (page) => {
        if (!paused) {
          paused = true;
          markOpened();
          await holdOwner;
        }
        return catalog([])(page);
      },
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    await opened;
    const loserRequests: string[] = [];
    const loser = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(loserRequests),
      requestedMonitor: { monitorId: MONITOR_A, sources: pants.sources },
    });
    assert.equal(loser.reason, "ownership_held");
    assert.equal(loser.retryable, true);
    assert.equal(loserRequests.length, 0);
    const robesRequests: string[] = [];
    const robesRun = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(robesRequests),
      requestedMonitor: { monitorId: MONITOR_B, sources: robes.sources },
    });
    assert.equal(robesRun.action, "acquired");
    assert.deepEqual(robesRun.categoryKeys, [ROBES_KEY]);
    assert.equal(robesRequests.some((url) => url.includes("pantalons")), false);
    releaseOwner();
    const owned = await owner;
    assert.equal(owned.action, "acquired");
    assert.deepEqual((await store.getWeeklyManifest(SOURCE, "2026-W50", PANTS_KEY))?.categoryKeys, [PANTS_KEY]);
    assert.deepEqual((await store.getWeeklyManifest(SOURCE, "2026-W50", ROBES_KEY))?.categoryKeys, [ROBES_KEY]);
  });

  it("runs V2 from the claimed intelligence job and leaves the delivered V1 job completed", async () => {
    const { store, pants } = await seeded();
    const job = deliveredJob(MONITOR_A, pants);
    await store.insertJob(job);
    const requested: string[] = [];
    let polls = 0;
    let stopping = false;
    await runAthenaMonitorWorker({
      service: {
        async claimNextMonitorJob() {
          polls += 1;
          if (polls > 1) {
            stopping = true;
            return null;
          }
          return { disposition: "claimed", job: { ...job, status: "processing" } };
        },
        async yieldMonitorJob() {
          return null;
        },
      } as never,
      store,
      weeklyAcquisition: { enabled: true, registeredSourceId: "toscane" },
      shouldStop: () => stopping,
      sleep: async () => undefined,
      pollIntervalMs: 1,
      now: () => new Date(NOW),
      fetchPage: catalog(requested),
      resources: { close() {} } as never,
      closeOnStop: false,
    });
    assert.equal((await store.getJobById(job.id))?.status, "completed");
    assert.equal(requested.some((url) => url.includes("robes")), false);
    assert.equal(requested.some((url) => url.includes("-p-100-")), true);
    assert.deepEqual((await store.getWeeklyManifest(SOURCE, "2026-W50"))?.categoryKeys, [PANTS_KEY]);
  });
});
