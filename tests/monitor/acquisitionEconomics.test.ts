/**
 * M6.7A acquisition economics and Shopify restart recovery.
 * Deterministic fixtures only. No retailer HTTP and no Pamela Scott reacquisition.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bindAcquisitionEconomics,
  classifyAcquisitionUrl,
  createAcquisitionEconomicsLedger,
  instrumentAcquisitionFetch,
  readAcquisitionTelemetry,
} from "../../services/monitor/acquisitionEconomics";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { executeMonitorJob } from "../../services/monitor/monitorEngine";
import { createMonitorPageFetch, createMonitorResources } from "../../services/monitor/monitorHttp";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { createMonitorService } from "../../services/monitor/monitorService";
import {
  clearShopifyProductEvidence,
  readShopifyCategory,
  shopifyProductionAdapter,
} from "../../services/monitor/shopifyAdapter";
import {
  paceShopifyFetch,
  resetShopifyRequestPacing,
  setShopifyRequestGapOverrideMs,
} from "../../services/monitor/shopifyAcquisition";
import { PAMELA_SCOTT_SHOPIFY } from "../../services/monitor/shopifyConfig";
import { shareFetchedProductPages } from "../../services/monitor/wsi/weeklyAcquisition";
import { runAthenaMonitorWorker } from "../../workers/athenaMonitorWorker";
import { createClock, ORG_A, ORG_B, USER_A } from "./helpers";

const ORIGIN = "https://www.pamelascott.com";
const DRESSES = `${ORIGIN}/collections/dresses`;
const TOPS = `${ORIGIN}/collections/tops`;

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

function completedFetch(ids: readonly number[], urls: string[] = []): MonitorPageFetch {
  const products = ids.map((id) => shopifyProduct(id));
  return async ({ url }) => {
    urls.push(url);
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

describe("M6.7A acquisition economics", () => {
  it("classifies acquisition requests and keeps popularity off the default listing", () => {
    assert.equal(classifyAcquisitionUrl(`${DRESSES}.json`), "collection_metadata");
    assert.equal(classifyAcquisitionUrl(`${DRESSES}/products.json?limit=50&page=1`), "listing");
    assert.equal(classifyAcquisitionUrl(DRESSES), "listing");
    assert.equal(
      classifyAcquisitionUrl(`${DRESSES}?section_id=template&sort_by=best-selling&page=1`),
      "popularity",
    );
    assert.equal(
      classifyAcquisitionUrl("https://www.toscane-boutique.fr/fr/pantalons-c-12.htm"),
      "listing",
    );
    assert.equal(
      classifyAcquisitionUrl("https://www.toscane-boutique.fr/fr/pantalons-c-12.htm?tri=ventes"),
      "popularity",
    );
    assert.equal(
      classifyAcquisitionUrl("https://www.toscane-boutique.fr/fr/pantalons/robe-p-10-coul-2.htm"),
      "product_detail",
    );
    assert.equal(classifyAcquisitionUrl("https://www.toscane-boutique.fr/sitemap.xml"), "other");
    assert.equal(readAcquisitionTelemetry(undefined).httpAttempts, "NOT_RECORDED");
    assert.equal(readAcquisitionTelemetry(undefined).aiCalls, "NOT_RECORDED");
    assert.equal(readAcquisitionTelemetry(undefined).browserHttp, "NOT_RECORDED");
  });

  it("counts attempts once, counts a retry once, and leaves an uninstrumented job unrecorded", async () => {
    const ledger = createAcquisitionEconomicsLedger();
    let calls = 0;
    const fetchPage = paceShopifyFetch(
      instrumentAcquisitionFetch(
        async () => {
          calls += 1;
          if (calls === 1) {
            return {
              ok: false,
              finalUrl: `${DRESSES}/products.json?limit=50&page=1`,
              status: 429,
              bodyText: null,
              errorCode: "HTTP_429",
              retryAfterSeconds: 0,
            };
          }
          return {
            ok: true,
            finalUrl: `${DRESSES}/products.json?limit=50&page=1`,
            status: 200,
            bodyText: "{}",
          };
        },
        ledger,
      ),
      { gapMs: 0, sleep: async () => undefined },
    );
    resetShopifyRequestPacing();
    const result = await fetchPage({
      url: `${DRESSES}/products.json?limit=50&page=1`,
      registrableDomain: "pamelascott.com",
      timeoutMs: 1000,
      purpose: "listing",
    });
    assert.equal(result.ok, true);
    assert.equal(calls, 2);
    const reading = readAcquisitionTelemetry(ledger.snapshot());
    assert.equal(reading.httpAttempts, 2);
    assert.equal(reading.httpSuccesses, 1);
    assert.equal(reading.httpFailures, 1);
    assert.equal(reading.retries, 1);
    assert.equal(reading.listingRequests, 2);
    assert.equal(reading.popularityRequests, "ZERO");
    assert.equal(reading.additionalColorRequests, "ZERO");
    assert.equal(reading.aiCalls, "ZERO");
    assert.equal(reading.browserHttp, "NOT_APPLICABLE");
    assert.equal(reading.serverHttp, "RECORDED");

    const redirected = createAcquisitionEconomicsLedger();
    const wrapped = instrumentAcquisitionFetch(async () => {
      return {
        ok: true,
        finalUrl: DRESSES,
        status: 200,
        bodyText: "ok",
        networkAttempts: 2,
        networkSuccesses: 2,
        networkFailures: 0,
      };
    }, redirected);
    await wrapped({
      url: DRESSES,
      registrableDomain: "pamelascott.com",
      timeoutMs: 1000,
      purpose: "listing",
    });
    const redirectReading = readAcquisitionTelemetry(redirected.snapshot());
    assert.equal(redirectReading.httpAttempts, 2);
    assert.equal(redirectReading.retries, "ZERO");
    assert.equal(redirectReading.listingRequests, 1);

    const resources = createMonitorResources();
    const transport = createMonitorPageFetch(resources);
    const denied = await transport({
      url: "https://example.com/search?q=dress",
      registrableDomain: "example.com",
      timeoutMs: 1000,
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.networkAttempts, 0);
    resources.close();
  });

  it("reuses a default listing response and still fetches popularity", async () => {
    let calls = 0;
    let reused = 0;
    const fetchPage = shareFetchedProductPages(
      async (page) => {
        calls += 1;
        return { ok: true, finalUrl: page.url, status: 200, bodyText: `body ${calls}` };
      },
      { onReuse: () => { reused += 1; } },
    );
    const listing = "https://www.toscane-boutique.fr/fr/pantalons-c-12.htm";
    const popularity = `${listing}?tri=ventes`;
    const product = "https://www.toscane-boutique.fr/fr/pantalons/robe-p-10-coul-2.htm";
    const request = { registrableDomain: "toscane-boutique.fr", timeoutMs: 1000 };
    const first = await fetchPage({ url: listing, ...request });
    const second = await fetchPage({ url: listing, ...request });
    const ranked = await fetchPage({ url: popularity, ...request });
    await fetchPage({ url: product, ...request });
    await fetchPage({ url: product, ...request });
    assert.equal(first.bodyText, second.bodyText);
    assert.notEqual(ranked.bodyText, first.bodyText);
    assert.equal(calls, 3);
    assert.equal(reused, 2);
  });

  it("reuses a completed Shopify JSON walk and still requests bestseller order", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    try {
      const ids = [101, 102];
      const urls: string[] = [];
      const fetchPage = completedFetch(ids, urls);
      const enumerated = await shopifyProductionAdapter.enumerateScope({
        scope: { kind: "category", canonicalUrl: DRESSES, categoryKey: "collections/dresses" },
        registrableDomain: "pamelascott.com",
        fetchPage,
        timeoutMs: 1000,
        resumeUrl: null,
        familyLimit: 20,
        alreadySeen: new Set<string>(),
      });
      assert.equal(enumerated.ok, true);
      const jsonBefore = urls.filter((url) => url.includes("/products.json")).length;
      assert.equal(jsonBefore, 1);
      const ledger = createAcquisitionEconomicsLedger();
      bindAcquisitionEconomics(ledger);
      const acquired = await readShopifyCategory({
        config: PAMELA_SCOTT_SHOPIFY,
        categoryUrl: DRESSES,
        scopeKey: "collections/dresses",
        acquiredAt: "2026-12-11T12:00:00.000Z",
        fetchPage: async (page) => fetchPage(page),
        timeoutMs: 1000,
        requestGapMs: 0,
        sleep: async () => undefined,
      });
      assert.equal(urls.filter((url) => url.includes("/products.json")).length, jsonBefore);
      assert.equal(urls.some((url) => url === DRESSES || url.startsWith(`${DRESSES}?`)), true);
      assert.equal(acquired.products.length, 2);
      assert.equal(acquired.json.complete, true);
      assert.equal(readAcquisitionTelemetry(ledger.snapshot()).reusedAcquisitionEvidence, 2);
      const tops = urls.length;
      await readShopifyCategory({
        config: PAMELA_SCOTT_SHOPIFY,
        categoryUrl: TOPS,
        scopeKey: "collections/tops",
        acquiredAt: "2026-12-11T12:00:00.000Z",
        fetchPage,
        timeoutMs: 1000,
        requestGapMs: 0,
        sleep: async () => undefined,
      });
      assert.ok(urls.length > tops);
    } finally {
      bindAcquisitionEconomics(null);
      resetShopifyRequestPacing();
      clearShopifyProductEvidence();
    }
  });

  it("recovers a restarted Shopify extraction once, without duplicate or invented rows", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    const clock = createClock("2026-12-11T12:00:00.000Z");
    const store = createMemoryMonitorStore({ now: clock.now });
    const service = createMonitorService({
      store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
    });
    const ids = Array.from({ length: 21 }, (_, index) => 9000 + index);
    const urls: string[] = [];
    const ledger = createAcquisitionEconomicsLedger();
    const fetchPage = instrumentAcquisitionFetch(completedFetch(ids, urls), ledger);
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Restart recovery",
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
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    bindAcquisitionEconomics(ledger);
    try {
      let claimed = await service.claimNextMonitorJob();
      assert.equal(claimed?.disposition, "claimed");
      let job = claimed!.job;
      const discovered = await executeMonitorJob({
        service,
        store,
        job,
        fetchPage,
        now: clock.now,
      });
      assert.equal(discovered.outcome, "yielded");
      const jsonAfterDiscovery = urls.filter((url) => url.includes("/products.json")).length;
      clearShopifyProductEvidence();
      setShopifyRequestGapOverrideMs(0);
      claimed = await service.claimNextMonitorJob();
      assert.equal(claimed?.job.id, job.id);
      job = claimed!.job;
      clock.advance(1500);
      let outcome = "claimed";
      for (let pass = 0; pass < 4 && job; pass += 1) {
        const result = await executeMonitorJob({
          service,
          store,
          job,
          fetchPage,
          now: clock.now,
        });
        job = result.job;
        outcome = result.outcome;
        if (result.outcome !== "yielded") break;
        claimed = await service.claimNextMonitorJob();
        assert.equal(claimed?.job.id, job.id);
        job = claimed!.job;
      }
      assert.equal(outcome, "completed");
      const rows = await store.listObservations(ORG_A, job.id);
      assert.equal(rows.length, 21);
      assert.equal(new Set(rows.map((row) => row.familyId)).size, 21);
      assert.equal(rows.every((row) => row.productUrl.startsWith(`${ORIGIN}/products/dress-`)), true);
      const recoveryJson = urls.filter((url) => url.includes("/products.json")).length - jsonAfterDiscovery;
      assert.equal(recoveryJson, 1);
      const reading = readAcquisitionTelemetry(job.progress.acquisitionEconomics);
      assert.equal(reading.serverHttp, "RECORDED");
      assert.notEqual(reading.httpAttempts, "NOT_RECORDED");
      assert.notEqual(reading.httpAttempts, "ZERO");
      assert.equal(reading.browserHttp, "NOT_APPLICABLE");
      assert.equal(reading.aiCalls, "ZERO");
      assert.equal(reading.freshPublicObservations, 21);
      assert.notEqual(reading.executionDurationMs, "NOT_RECORDED");
      assert.notEqual(reading.acquisitionDurationMs, "NOT_RECORDED");
      const historical = { version: 1 as const, familiesDiscovered: 3, familiesAnalyzed: 3, familiesPersisted: 3 };
      assert.equal(readAcquisitionTelemetry(historical).listingRequests, "NOT_RECORDED");
      const otherOrg = await store.listObservations(ORG_B, job.id);
      assert.equal(otherOrg.length, 0);
    } finally {
      bindAcquisitionEconomics(null);
      resetShopifyRequestPacing();
      clearShopifyProductEvidence();
    }
  });

  it("keeps an incomplete restart partial and does not invent the missing families", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    const clock = createClock("2026-12-11T12:00:00.000Z");
    const store = createMemoryMonitorStore({ now: clock.now });
    const service = createMonitorService({
      store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
    });
    const ids = Array.from({ length: 21 }, (_, index) => 9101 + index);
    const urls: string[] = [];
    let mode: "complete" | "partial" = "complete";
    const fetchPage: MonitorPageFetch = async ({ url }) => {
      urls.push(url);
      if (url.endsWith("/collections/dresses.json")) {
        return {
          ok: true,
          finalUrl: url,
          status: 200,
          bodyText: collectionBody(mode === "complete" ? ids.length : 30),
        };
      }
      if (url.includes("/products.json")) {
        const page = new URL(url).searchParams.get("page");
        const shown = mode === "complete" ? ids.map((id) => shopifyProduct(id)) : [shopifyProduct(ids[0]!)];
        const body = page === "1" ? shown : [];
        return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: body }) };
      }
      return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    };
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Partial recovery",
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
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    bindAcquisitionEconomics(createAcquisitionEconomicsLedger());
    try {
      let claimed = await service.claimNextMonitorJob();
      let job = claimed!.job;
      const discovered = await executeMonitorJob({ service, store, job, fetchPage, now: clock.now });
      assert.equal(discovered.outcome, "yielded");
      clearShopifyProductEvidence();
      setShopifyRequestGapOverrideMs(0);
      mode = "partial";
      const before = urls.length;
      claimed = await service.claimNextMonitorJob();
      job = claimed!.job;
      let extracted = await executeMonitorJob({ service, store, job, fetchPage, now: clock.now });
      for (let pass = 0; pass < 3 && extracted.outcome === "yielded"; pass += 1) {
        claimed = await service.claimNextMonitorJob();
        extracted = await executeMonitorJob({
          service,
          store,
          job: claimed!.job,
          fetchPage,
          now: clock.now,
        });
      }
      assert.notEqual(extracted.outcome, "completed");
      const rows = await store.listObservations(ORG_A, extracted.job.id);
      assert.deepEqual(rows.map((row) => row.familyId), ["9101"]);
      assert.equal(rows[0]?.payload.sizes?.includes("8"), true);
      assert.equal(rows.some((row) => row.familyId === "9102"), false);
      assert.ok(urls.length - before < 8);
      assert.ok((extracted.job.sourceCoverage[0]?.familiesFailed ?? 0) > 0);
    } finally {
      bindAcquisitionEconomics(null);
      resetShopifyRequestPacing();
      clearShopifyProductEvidence();
    }
  });

  it("does not recover after cancellation", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    const clock = createClock("2026-12-11T12:00:00.000Z");
    const store = createMemoryMonitorStore({ now: clock.now });
    const service = createMonitorService({
      store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
    });
    const urls: string[] = [];
    const fetchPage = completedFetch(
      Array.from({ length: 21 }, (_, index) => 9201 + index),
      urls,
    );
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Cancelled recovery",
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
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    try {
      const claimed = await service.claimNextMonitorJob();
      const discovered = await executeMonitorJob({
        service,
        store,
        job: claimed!.job,
        fetchPage,
        now: clock.now,
      });
      assert.equal(discovered.outcome, "yielded");
      clearShopifyProductEvidence();
      setShopifyRequestGapOverrideMs(0);
      const again = await service.claimNextMonitorJob();
      assert.ok(again && again.disposition === "claimed");
      await service.requestMonitorCancellation({ organizationId: ORG_A, jobId: again.job.id });
      const before = urls.length;
      const cancelled = await executeMonitorJob({
        service,
        store,
        job: again.job,
        fetchPage,
        now: clock.now,
      });
      assert.equal(cancelled.outcome, "cancelled");
      assert.equal(urls.length, before);
    } finally {
      resetShopifyRequestPacing();
      clearShopifyProductEvidence();
    }
  });

  it("skips a repeated weekly eligibility check after the cycle is settled", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    const clock = createClock("2026-12-11T12:00:00.000Z");
    const store = createMemoryMonitorStore({ now: clock.now, weeklyDemandPlans: { [ORG_A]: "full" } });
    let weeklyReads = 0;
    const original = store.listWeeklyDemandMonitors.bind(store);
    store.listWeeklyDemandMonitors = async () => {
      weeklyReads += 1;
      return original();
    };
    const service = createMonitorService({
      store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
    });
    const ids = Array.from({ length: 21 }, (_, index) => 9300 + index);
    const urls: string[] = [];
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Weekly reuse",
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
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    let stop = false;
    try {
      await runAthenaMonitorWorker({
        service,
        store,
        weeklyAcquisition: {
          enabled: true,
          registeredSourceId: "pamela-scott",
          registeredSourceIds: ["pamela-scott"],
        },
        shouldStop: () => stop,
        sleep: async () => {
          const jobs = await store.listJobs({ organizationId: ORG_A, monitorId: monitor.id, limit: 1 });
          const status = jobs[0]?.status;
          if (status && status !== "queued" && status !== "processing") stop = true;
        },
        pollIntervalMs: 1,
        now: clock.now,
        fetchPage: completedFetch(ids, urls),
        resources: createMonitorResources(),
        closeOnStop: false,
      });
      assert.equal(weeklyReads, 1);
      assert.equal(urls.filter((url) => url.includes("/products.json")).length, 1);
      assert.equal(urls.some((url) => url.includes("sort_by=best-selling")), false);
      const jobs = await store.listJobs({ organizationId: ORG_A, monitorId: monitor.id, limit: 1 });
      const finished = jobs[0];
      assert.equal(finished?.status, "completed");
      const rows = await store.listObservations(ORG_A, finished?.id ?? "");
      assert.equal(rows.length, 21);
      assert.equal(new Set(rows.map((row) => row.familyId)).size, 21);
      const reading = readAcquisitionTelemetry(finished?.progress.acquisitionEconomics);
      assert.equal(reading.freshPublicObservations, 21);
      assert.equal(reading.reusedAcquisitionEvidence, 21);
      assert.notEqual(reading.listingRequests, "NOT_RECORDED");
      assert.equal(reading.additionalColorRequests, "ZERO");
    } finally {
      bindAcquisitionEconomics(null);
      resetShopifyRequestPacing();
      clearShopifyProductEvidence();
    }
  });
});
