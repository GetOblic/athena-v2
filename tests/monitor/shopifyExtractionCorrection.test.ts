/**
 * M6.5D11 Shopify extraction correction.
 * A completed collection walk keeps product URLs for identities inherited from
 * a previous partial discovery, and a fresh completed coverage record still
 * rebuilds listing-hydrated evidence. Absent identities are not invented.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { executeMonitorJob } from "../../services/monitor/monitorEngine";
import { ATHENA_MONITOR_WORKER_DEFAULTS } from "../../services/monitor/monitorRuntime";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource } from "../../services/monitor/monitorSources";
import {
  MONITOR_ADAPTER_VERSION,
  MONITOR_PUBLIC_SCHEMA_VERSION,
  type MonitorJob,
  type SharedDiscoveryCoverage,
} from "../../services/monitor/monitorTypes";
import {
  clearShopifyProductEvidence,
  shopifyAssignedCategoryLabel,
  shopifyProductionAdapter,
} from "../../services/monitor/shopifyAdapter";
import { resetShopifyRequestPacing } from "../../services/monitor/shopifyAcquisition";
import { buildWeeklyManifest, isoWeekCycleKey, weeklyProductFromObserved } from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const ORIGIN = "https://www.pamelascott.com";
const DRESSES = `${ORIGIN}/collections/dresses`;
const TOPS = `${ORIGIN}/collections/tops`;
const SCOPE = "collections/dresses";

function shopifyProduct(id: number) {
  return {
    id,
    handle: `dress-${id}`,
    title: `Dress ${id}`,
    options: [{ name: "Color" }, { name: "Size" }],
    image: { src: `https://cdn.shopify.com/s/files/dress-${id}.jpg` },
    variants: [
      {
        id: id * 10 + 1,
        sku: `S-${id}`,
        option1: "Black",
        option2: "8",
        available: true,
        price: "49.99",
        compare_at_price: "0.00",
      },
      {
        id: id * 10 + 2,
        sku: `W-${id}`,
        option1: "Wine",
        option2: "10",
        available: false,
        price: "49.99",
        compare_at_price: "0.00",
      },
    ],
  };
}

function collectionBody(count: number) {
  return JSON.stringify({
    collection: { id: 450071920959, handle: "dresses", title: "Dresses", products_count: count },
  });
}

function completedFetch(ids: readonly number[]): MonitorPageFetch {
  const products = ids.map((id) => shopifyProduct(id));
  return async ({ url }) => {
    if (url.endsWith("/collections/dresses.json")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(ids.length) };
    }
    if (url.includes("/products.json")) {
      const page = new URL(url).searchParams.get("page");
      const body = page === "1" ? products : [];
      return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: body }) };
    }
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
  };
}

function gapFetch(): MonitorPageFetch {
  const first = [shopifyProduct(8101), shopifyProduct(8102)];
  const extra = [shopifyProduct(8103)];
  return async ({ url }) => {
    if (url.endsWith("/collections/dresses.json")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(30) };
    }
    if (url.includes("/products.json")) {
      const page = new URL(url).searchParams.get("page");
      const body = page === "2" ? extra : first;
      return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: body }) };
    }
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
  };
}

function coverage(input: {
  id: string;
  sourceId: string;
  status: SharedDiscoveryCoverage["status"];
  familyIds: readonly string[];
  discoveredAt: string;
}): SharedDiscoveryCoverage {
  return {
    id: input.id,
    sourceId: input.sourceId,
    scopeKind: "category",
    categoryId: null,
    scopeKey: SCOPE,
    status: input.status,
    adapterId: "shopify",
    adapterVersion: MONITOR_ADAPTER_VERSION,
    schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
    discoveredAt: input.discoveredAt,
    familyIds: [...input.familyIds],
    familyCount: input.familyIds.length,
    createdAt: input.discoveredAt,
  };
}

async function runPamela(fetchPage: MonitorPageFetch, clock = createClock("2026-12-11T12:00:00.000Z")) {
  resetShopifyRequestPacing();
  clearShopifyProductEvidence();
  const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
  const monitor = await foundation.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: {
      version: 1,
      name: "Pamela extraction correction",
      objective: "Find families with several distinct color patterns.",
      sources: [
        {
          sourceId: "pamela-scott",
          websiteUrl: `${ORIGIN}/`,
          selection: { mode: "categories", categoryUrls: [DRESSES] },
        },
      ],
      criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 2 },
    },
  });
  await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
  let claimed = await foundation.service.claimNextMonitorJob();
  assert.equal(claimed?.disposition, "claimed");
  let job = claimed?.job;
  let outcome = "claimed";
  for (let pass = 0; pass < 8 && job; pass += 1) {
    const result = await executeMonitorJob({
      service: foundation.service,
      store: foundation.store,
      job,
      fetchPage,
      now: clock.now,
    });
    job = result.job;
    outcome = result.outcome;
    if (result.outcome !== "yielded") break;
    claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.job.id, job.id);
    job = claimed.job;
  }
  return { foundation, job: job as MonitorJob, outcome };
}

describe("M6.5D11 Shopify extraction correction", () => {
  it("keeps the worker batch size and the other retailer adapters", () => {
    assert.equal(ATHENA_MONITOR_WORKER_DEFAULTS.batchSize, 20);
    assert.equal(productionAdapterFor("toscane")?.id, "solusquare");
    assert.equal(productionAdapterFor("armand-thiery")?.id, "solusquare");
    assert.equal(productionAdapterFor("breal")?.id, "sfra");
    assert.equal(getMonitorSource("pamela-scott")?.adapter, "shopify");
  });

  it("persists every assigned collection through the category label contract", () => {
    assert.equal(
      shopifyAssignedCategoryLabel(
        [
          {
            categoryKey: SCOPE,
            displayName: "dresses",
            canonicalUrl: DRESSES,
            discoveryStatus: "current",
          },
          {
            categoryKey: "collections/tops",
            displayName: "tops",
            canonicalUrl: TOPS,
            discoveryStatus: "current",
          },
        ],
        ["collections/tops", SCOPE],
      ),
      "Dresses > Tops",
    );
    assert.equal(
      shopifyAssignedCategoryLabel(
        [
          {
            categoryKey: SCOPE,
            displayName: "{display:none}",
            canonicalUrl: DRESSES,
            discoveryStatus: "current",
          },
        ],
        [SCOPE],
      ),
      "Dresses",
    );
    assert.equal(shopifyAssignedCategoryLabel([], [SCOPE]), null);
  });

  it("returns current completed URLs, including inherited ids, and drops identities the walk does not contain", async () => {
    resetShopifyRequestPacing();
    const inherited = Array.from({ length: 20 }, (_, index) => 7001 + index);
    const added = [7021, 7022];
    const ghost = "7999";
    const enumerated = await shopifyProductionAdapter.enumerateScope({
      scope: { kind: "category", canonicalUrl: DRESSES, categoryKey: SCOPE },
      registrableDomain: "pamelascott.com",
      fetchPage: completedFetch([...inherited, ...added]),
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set([...inherited.map(String), ghost]),
    });
    assert.equal(enumerated.ok, true);
    if (!enumerated.ok) return;
    assert.equal(enumerated.value.done, true);
    const ids = enumerated.value.families.map((family) => family.familyId).sort();
    assert.deepEqual(ids, [...inherited, ...added].map(String).sort());
    assert.equal(ids.includes(ghost), false);
    for (const family of enumerated.value.families) {
      assert.equal(family.productUrl, `${ORIGIN}/products/dress-${family.familyId}`);
    }
    const partial = await shopifyProductionAdapter.enumerateScope({
      scope: { kind: "category", canonicalUrl: DRESSES, categoryKey: SCOPE },
      registrableDomain: "pamelascott.com",
      fetchPage: gapFetch(),
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set(["8101", ghost]),
    });
    assert.equal(partial.ok, true);
    if (!partial.ok) return;
    assert.equal(partial.value.done, false);
    assert.deepEqual(
      partial.value.families.map((family) => family.familyId).sort(),
      ["8102", "8103"],
    );
    clearShopifyProductEvidence();
  });

  it("extracts a completed walk once, with inherited URLs, and leaves a missing prior identity out", async () => {
    const inherited = Array.from({ length: 20 }, (_, index) => 7001 + index);
    const added = [7021, 7022];
    const current = [...inherited, ...added].map(String);
    const ghost = "7999";
    const clock = createClock("2026-12-11T12:00:00.000Z");
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const listed = await foundation.service.listDiscoveredCategories(ORG_A, `${ORIGIN}/`);
    await foundation.store.saveDiscoveryCoverage(
      coverage({
        id: "11111111-1111-4111-8111-1111111111aa",
        sourceId: listed.source.id,
        status: "partial",
        familyIds: [...inherited.map(String), ghost],
        discoveredAt: clock.now().toISOString(),
      }),
    );
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Inherited Shopify identities",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "pamela-scott",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [DRESSES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 2 },
      },
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    let claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    let job = claimed?.job;
    let outcome = "claimed";
    for (let pass = 0; pass < 8 && job; pass += 1) {
      const result = await executeMonitorJob({
        service: foundation.service,
        store: foundation.store,
        job,
        fetchPage: completedFetch([...inherited, ...added]),
        now: clock.now,
      });
      job = result.job;
      outcome = result.outcome;
      if (result.outcome !== "yielded") break;
      claimed = await foundation.service.claimNextMonitorJob();
      assert.equal(claimed?.job.id, job.id);
      job = claimed.job;
    }
    assert.equal(outcome, "completed");
    const source = job?.sourceCoverage[0];
    assert.equal(source?.discoveryStatus, "completed");
    assert.equal(source?.familiesDiscovered, 22);
    assert.equal(source?.familiesExtracted, 22);
    assert.equal(source?.familiesAnalyzed, 22);
    assert.equal(source?.familiesFailed, 0);
    assert.equal(source?.errorCode, null);
    const rows = await foundation.store.listObservations(ORG_A, job?.id ?? "");
    assert.equal(rows.length, 22);
    assert.deepEqual(rows.map((row) => row.familyId).sort(), [...current].sort());
    assert.equal(new Set(rows.map((row) => row.familyId)).size, 22);
    for (const row of rows) {
      assert.equal(row.productUrl, `${ORIGIN}/products/dress-${row.familyId}`);
      assert.equal(row.payload.category, "Dresses");
      assert.deepEqual(row.categoryIds, [SCOPE]);
      assert.equal(row.reused, false);
    }
    const cursor = job?.executionCursor.sources.find((item) => item.sourceId === "pamela-scott");
    for (const familyId of current) {
      assert.equal(cursor?.familyUrls?.[familyId], `${ORIGIN}/products/dress-${familyId}`);
    }
    assert.equal(cursor?.familyUrls?.[ghost], undefined);
    const latest = await foundation.store.latestDiscoveryCoverageForScope(listed.source.id, SCOPE);
    assert.equal(latest?.status, "completed");
    assert.deepEqual([...(latest?.familyIds ?? [])].sort(), [...current].sort());
    assert.equal(latest?.familyIds.includes(ghost), false);
    const stored = await foundation.store.listDiscoveryCoverage(listed.source.id);
    assert.equal(stored.length, 2);
    clearShopifyProductEvidence();
  });

  it("rehydrates a completed coverage record without replacing it or the weekly evidence", async () => {
    const ids = [8101, 8102];
    const clock = createClock("2026-12-11T12:00:00.000Z");
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const listed = await foundation.service.listDiscoveredCategories(ORG_A, `${ORIGIN}/`);
    const coverageId = "22222222-2222-4222-8222-2222222222aa";
    await foundation.store.saveDiscoveryCoverage(
      coverage({
        id: coverageId,
        sourceId: listed.source.id,
        status: "completed",
        familyIds: ids.map(String),
        discoveredAt: clock.now().toISOString(),
      }),
    );
    const cycle = isoWeekCycleKey(clock.now().toISOString());
    const manifest = buildWeeklyManifest({
      id: "33333333-3333-4333-8333-3333333333aa",
      sourceId: listed.source.id,
      registeredSourceId: "pamela-scott",
      cycleKey: cycle,
      coverageStatus: "complete",
      categoryKeys: [SCOPE],
      acquiredAt: clock.now().toISOString(),
      finalizedAt: clock.now().toISOString(),
      createdAt: clock.now().toISOString(),
    });
    const product = weeklyProductFromObserved({
      id: "44444444-4444-4444-8444-4444444444aa",
      sourceId: listed.source.id,
      registeredSourceId: "pamela-scott",
      familyId: "8101",
      canonicalUrl: `${ORIGIN}/products/dress-8101`,
      cycleKey: cycle,
      acquiredAt: clock.now().toISOString(),
      categoryKeys: [SCOPE],
      coverageStatus: "complete",
      colorIds: ["Black", "Wine"],
      priceAmount: "49.99",
      currency: "EUR",
      variantRows: null,
      popularity: null,
      prior: null,
      finalizedAt: clock.now().toISOString(),
      createdAt: clock.now().toISOString(),
    });
    await foundation.store.saveWeeklyIndicator(manifest);
    await foundation.store.saveWeeklyIndicator(product);
    const manifestBefore = JSON.stringify(await foundation.store.getWeeklyManifest(listed.source.id, cycle, SCOPE));
    const productsBefore = JSON.stringify(await foundation.store.listWeeklyProductIndicators(listed.source.id, cycle));
    const urls: string[] = [];
    const fetchPage: MonitorPageFetch = async (input) => {
      urls.push(input.url);
      return completedFetch(ids)(input);
    };
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Reuse completed Shopify coverage",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "pamela-scott",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [DRESSES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 2 },
      },
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    let claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    let job = claimed?.job;
    let outcome = "claimed";
    for (let pass = 0; pass < 8 && job; pass += 1) {
      const result = await executeMonitorJob({
        service: foundation.service,
        store: foundation.store,
        job,
        fetchPage,
        now: clock.now,
      });
      job = result.job;
      outcome = result.outcome;
      if (result.outcome !== "yielded") break;
      claimed = await foundation.service.claimNextMonitorJob();
      assert.equal(claimed?.job.id, job.id);
      job = claimed.job;
    }
    assert.equal(outcome, "completed");
    assert.equal(job?.sourceCoverage[0]?.familiesExtracted, 2);
    assert.equal(job?.sourceCoverage[0]?.discoveryCoverageId, coverageId);
    const stored = await foundation.store.listDiscoveryCoverage(listed.source.id);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.id, coverageId);
    const rows = await foundation.store.listObservations(ORG_A, job?.id ?? "");
    assert.deepEqual(rows.map((row) => row.familyId).sort(), ["8101", "8102"]);
    assert.equal(rows.every((row) => row.payload.category === "Dresses"), true);
    assert.equal(rows.every((row) => row.categoryIds?.[0] === SCOPE), true);
    assert.equal(urls.some((url) => url.includes("/products.json")), true);
    assert.equal(urls.some((url) => url.includes("sort_by=")), false);
    assert.equal(JSON.stringify(await foundation.store.getWeeklyManifest(listed.source.id, cycle, SCOPE)), manifestBefore);
    assert.equal(JSON.stringify(await foundation.store.listWeeklyProductIndicators(listed.source.id, cycle)), productsBefore);
    clearShopifyProductEvidence();
  });

  it("keeps a genuinely incomplete Shopify walk partial", async () => {
    const { foundation, job, outcome } = await runPamela(gapFetch());
    assert.equal(outcome, "partial");
    const source = job.sourceCoverage[0];
    assert.equal(source?.status, "partial");
    assert.equal(source?.discoveryStatus, "partial");
    assert.equal(source?.errorCode, "UNEXPLAINED_GAP");
    assert.notEqual(source?.discoveryStatus, "completed");
    const rows = await foundation.store.listObservations(ORG_A, job.id);
    assert.equal(rows.length, 3);
    clearShopifyProductEvidence();
  });
});
