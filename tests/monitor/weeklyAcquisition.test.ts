/**
 * WSI-4B weekly acquisition.
 * Memory store only. The network double is the fixture fetch below.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { planSharedObservationReuse } from "../../services/monitor/monitorReuse";
import {
  MONITOR_ADAPTER_VERSION,
  MONITOR_PUBLIC_SCHEMA_VERSION,
  type SharedMonitorSource,
  type SharedPublicObservation,
} from "../../services/monitor/monitorTypes";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  buildWeeklyManifest,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B, USER_A, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-09T06:12:04.000Z";
const PRIOR = "2026-12-02T06:00:00.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const JUPES = "https://www.toscane-boutique.fr/fr/jupes-c-5.htm";
const FREE_ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab";
const PAGE_2 = "https://www.toscane-boutique.fr/fr/pantalons-c-6-page-2.htm";
const PRODUCT_100 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm";
const PRODUCT_200 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm";
const PRODUCT_300 = "https://www.toscane-boutique.fr/fr/robes/toscane/c-p-300-coul-3.htm";

function productHtml(familyId: string, colorId: string): string {
  return `<html><head><script type="application/ld+json">{"@type":"Product","name":"Family ${familyId}","offers":{"price":"59.95","priceCurrency":"EUR"}}</script></head><body><ul>
<li id="p${familyId}-${colorId}" data-params="{ colorID: ${colorId}, colorLbl: 'Noir' }">Noir</li>
<li id="p${familyId}-2" data-params="{ colorID: 2, colorLbl: 'Blanc' }">Blanc</li>
<li data-cID="${colorId}" class="btn btn-default" data-params="{ optionID: 10, ref: 'R10' }">38</li>
<li data-cID="${colorId}" class="btn btn-default no_stock" data-params="{ optionID: 11, ref: 'R11' }">40</li>
</ul></body></html>`;
}

function sortMarkup(selected: "ventes" | "ordre"): string {
  return `<ul id="tri"><li id="t-best" class="${selected === "ventes" ? "selected " : ""}filter" data-value="${selected}">Popularité</li></ul><input type="hidden" name="tri" value="${selected}">`;
}

function ok(url: string, bodyText: string) {
  return { ok: true as const, finalUrl: url, status: 200, bodyText };
}

function catalogFetch(requested: string[]): MonitorPageFetch {
  return async ({ url }) => {
    requested.push(url);
    const parsed = new URL(url);
    const path = parsed.pathname;
    const tri = parsed.searchParams.get("tri");
    if (path.endsWith("/pantalons-c-6-page-2.htm")) {
      return ok(
        url,
        `${sortMarkup("ventes")}<a href="${PRODUCT_200}">card</a>`,
      );
    }
    if (path.endsWith("/pantalons-c-6.htm") && tri === "ventes") {
      return ok(
        url,
        `${sortMarkup("ventes")}<a href="${PRODUCT_100}">card</a><link rel="next" href="${PAGE_2}">`,
      );
    }
    if (path.endsWith("/pantalons-c-6.htm")) {
      return ok(url, `<a href="${PRODUCT_100}">a</a><a href="${PRODUCT_200}">b</a>`);
    }
    if (path.endsWith("/robes-c-4.htm") && tri === "ventes") {
      return ok(url, `${sortMarkup("ventes")}<a href="${PRODUCT_300}">card</a>`);
    }
    if (path.endsWith("/robes-c-4.htm")) {
      return ok(url, `<a href="${PRODUCT_300}">c</a>`);
    }
    if (path.endsWith("-p-100-coul-1.htm")) return ok(url, productHtml("100", "1"));
    if (path.endsWith("-p-200-coul-2.htm")) return ok(url, productHtml("200", "2"));
    if (path.endsWith("-p-300-coul-3.htm")) return ok(url, productHtml("300", "3"));
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "FETCH_FAILED" };
  };
}

async function sharedSource(store: ReturnType<typeof createMemoryMonitorStore>, accessStatus: SharedMonitorSource["accessStatus"] = "feasible") {
  const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
  return store.ensureSharedSource({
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
    accessStatus,
    retryAfter: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

async function insertMonitor(
  store: ReturnType<typeof createMemoryMonitorStore>,
  input: { id: string; organizationId: string; configuration: ReturnType<typeof toscaneConfiguration> },
) {
  await store.insertMonitor({
    id: input.id,
    organizationId: input.organizationId,
    name: input.configuration.name,
    configurationVersion: 1,
    configuration: input.configuration,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

describe("weekly acquisition path", () => {
  it("acquires the category union once, ignores a fresh V1 cache, and reuses the V2 cycle", async () => {
    const requested: string[] = [];
    const store = createMemoryMonitorStore({
      weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "full", [FREE_ORG]: "free" },
    });
    const source = await sharedSource(store);
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888881",
      organizationId: ORG_A,
      configuration: toscaneConfiguration({
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888882",
      organizationId: ORG_B,
      configuration: toscaneConfiguration({
        name: "Robes",
        selection: { mode: "categories", categoryUrls: [ROBES] },
      }),
    });
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888883",
      organizationId: ORG_A,
      configuration: toscaneConfiguration({
        name: "Catalog",
        selection: { mode: "whole_catalog" },
      }),
    });
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888884",
      organizationId: FREE_ORG,
      configuration: toscaneConfiguration({
        name: "Free",
        selection: { mode: "categories", categoryUrls: [JUPES] },
      }),
    });
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888885",
      organizationId: ORG_A,
      configuration: {
        ...toscaneConfiguration({ name: "Breal" }),
        sources: [
          {
            sourceId: "breal",
            websiteUrl: "https://www.breal.net/",
            selection: { mode: "categories", categoryUrls: ["https://www.breal.net/jeans-femme-sc_010300"] },
          },
        ],
      },
    });
    const observation: SharedPublicObservation = {
      id: "12121212-1212-4121-8121-121212121212",
      sourceId: source.id,
      registeredSourceId: "toscane",
      familyId: "100",
      adapterId: source.adapterId,
      adapterVersion: MONITOR_ADAPTER_VERSION,
      schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
      productName: "Cached",
      canonicalUrl: PRODUCT_100,
      priceAmount: "1.00",
      currency: "EUR",
      colorPatternIds: ["9"],
      colorPatternNames: ["Cached"],
      distinctVariationCount: 1,
      sizes: ["38"],
      lengths: null,
      imageUrl: null,
      categoryName: "Pantalons",
      observedAt: NOW,
      provenance: {
        version: 1,
        adapterId: source.adapterId,
        adapterVersion: MONITOR_ADAPTER_VERSION,
        schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
        categoryIds: [categoryKeyFromUrl(PANTALONS)],
        channel: "server",
      },
      contentKey: "v1-fresh-100",
      createdAt: NOW,
    };
    await store.savePublicObservation(observation);
    const reusable = planSharedObservationReuse({
      source,
      selection: { mode: "categories", categoryUrls: [PANTALONS], categoryIds: [categoryKeyFromUrl(PANTALONS)] },
      categories: [],
      coverage: [],
      observations: [observation],
      now: new Date(NOW),
    });
    assert.equal(reusable.reusable.some((item) => item.familyId === "100"), true);
    await store.saveWeeklyIndicator(
      weeklyProductFromCachedV1({
        id: "55555555-5555-4555-8555-555555555510",
        sourceId: source.id,
        registeredSourceId: "toscane",
        familyId: "100",
        canonicalUrl: PRODUCT_100,
        cycleKey: "2026-W50",
        observedAt: PRIOR,
        reusedAt: NOW,
        categoryKeys: [categoryKeyFromUrl(PANTALONS)],
        coverageStatus: "partial",
        colorIds: ["9"],
        priceAmount: "1.00",
        currency: "EUR",
        createdAt: PRIOR,
      }),
    );

    const first = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(requested),
      now: NOW,
      registeredSourceId: "toscane",
    });
    assert.equal(first.action, "acquired");
    assert.equal(first.coverageStatus, "complete");
    assert.equal(first.familiesAcquired, 3);
    assert.equal(first.availabilityCovered, 3);
    assert.equal(first.popularityCovered, 3);
    assert.equal(first.popularityScopesComplete, 2);
    assert.equal(first.publicObservationInserts, 0);
    assert.equal((await store.listPublicObservations(source.id)).length, 1);
    assert.equal(requested.length, 8);
    assert.equal(requested.filter((url) => url.includes("-p-100-")).length, 1);
    assert.equal(requested.some((url) => url.includes("sitemap") || url.includes("jupes") || url.includes("breal")), false);
    const family100 = (await store.listWeeklyProductIndicators(source.id, "2026-W50")).find(
      (record): record is WeeklyProductRecord => record.recordKind === "product" && record.familyId === "100",
    );
    assert.equal(family100?.observationOutcome, "observed");
    assert.equal(family100?.acquiredAt, NOW);
    assert.equal(family100?.payload.price?.amount, "59.95");
    assert.deepEqual(family100?.payload.colors?.ids, ["1", "2"]);
    assert.equal(family100?.payload.variants?.find((variant) => variant.optionId === "11")?.state, "UNAVAILABLE");
    assert.equal(family100?.payload.assortment.comparable, false);
    assert.equal(family100?.payload.popularity?.[0]?.position, 1);
    assert.equal(family100?.payload.popularity?.[0]?.denominator, 2);
    assert.equal(family100?.payload.defaultPosition?.position, 1);
    assert.equal(family100?.payload.defaultPosition?.denominator, 2);
    assert.equal(family100?.payload.defaultPosition?.complete, true);
    assert.equal(family100?.payload.price?.referenceAmount, undefined);
    const family200 = (await store.listWeeklyProductIndicators(source.id, "2026-W50")).find(
      (record) => record.recordKind === "product" && record.familyId === "200",
    );
    assert.equal(family200?.recordKind === "product" ? family200.payload.popularity?.[0]?.position : null, 2);
    assert.equal(family200?.recordKind === "product" ? family200.payload.defaultPosition?.position : null, 2);
    assert.ok(first.payloadBytes != null && first.payloadBytes < WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(JSON.stringify(first.representative?.payload).includes("stock"), false);

    const againRequested: string[] = [];
    const second = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(againRequested),
      now: NOW,
      registeredSourceId: "toscane",
    });
    assert.equal(second.action, "reused");
    assert.equal(second.reason, "reused_v2");
    assert.equal(againRequested.length, 0);
    assert.equal(second.familiesAcquired, 3);
    assert.equal((await store.listPublicObservations(source.id)).length, 1);

    const inactive = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(againRequested),
      now: NOW,
      registeredSourceId: "breal",
    });
    assert.equal(inactive.action, "skipped");
    assert.equal(inactive.reason, "inactive_source");
    assert.equal(againRequested.length, 0);
  });

  it("keeps a partial listing partial, then retries an open cycle and locks the finalized manifest", async () => {
    const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
    const source = await sharedSource(store);
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888886",
      organizationId: ORG_A,
      configuration: toscaneConfiguration({ selection: { mode: "categories", categoryUrls: [PANTALONS] } }),
    });
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "55555555-5555-4555-8555-555555555599",
        sourceId: source.id,
        registeredSourceId: "toscane",
        familyId: "999",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/old-p-999-coul-1.htm",
        cycleKey: "2026-W49",
        acquiredAt: PRIOR,
        categoryKeys: [categoryKeyFromUrl(PANTALONS)],
        coverageStatus: "complete",
        colorIds: ["1"],
        priceAmount: "10.00",
        currency: "EUR",
        variantRows: [
          { optionId: "1", ref: "R1", colorId: "1", explicitUnavailable: false, hidden: false },
        ],
        popularity: null,
        prior: null,
        createdAt: PRIOR,
        finalizedAt: PRIOR,
      }),
    );
    const requested: string[] = [];
    const partial = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async ({ url }) => {
        requested.push(url);
        if (url.includes("page-2") && !url.includes("tri=ventes")) {
          return { ok: false, finalUrl: url, status: 500, bodyText: null, errorCode: "FETCH_FAILED" };
        }
        if (url.includes("tri=ventes")) {
          return ok(url, `${sortMarkup("ventes")}<a href="${PRODUCT_100}">card</a>`);
        }
        if (url.includes("-p-100-")) return ok(url, productHtml("100", "1"));
        return ok(url, `<a href="${PRODUCT_100}">a</a><link rel="next" href="${PAGE_2}">`);
      },
    });
    assert.equal(partial.coverageStatus, "partial");
    assert.equal(partial.familiesAcquired, 1);
    assert.equal(partial.representative?.payload.assortment.comparable, false);
    assert.equal(partial.representative?.payload.assortment.removed, null);
    assert.equal(partial.representative?.payload.price?.direction, null);
    const rows = await store.listWeeklyProductIndicators(source.id, "2026-W50");
    assert.equal(rows.some((record) => record.familyId === "999"), false);
    const replay: string[] = [];
    const reused = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async ({ url }) => {
        replay.push(url);
        return { ok: false, finalUrl: url, status: 500, bodyText: null };
      },
    });
    assert.equal(reused.action, "reused");
    assert.equal(replay.length, 0);
    await assert.rejects(
      () =>
        store.saveWeeklyIndicator(
          buildWeeklyManifest({
            id: "66666666-6666-4666-8666-666666666661",
            sourceId: source.id,
            registeredSourceId: "toscane",
            cycleKey: "2026-W50",
            coverageStatus: "complete",
            categoryKeys: [categoryKeyFromUrl(PANTALONS)],
            acquiredAt: NOW,
            finalizedAt: NOW,
            createdAt: NOW,
          }),
        ),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CONSTRAINT_VIOLATION",
    );
    assert.equal((await store.getWeeklyManifest(source.id, "2026-W50"))?.coverageStatus, "partial");

    const retryStore = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
    const retrySource = await sharedSource(retryStore);
    await insertMonitor(retryStore, {
      id: "88888888-8888-4888-8888-888888888887",
      organizationId: ORG_A,
      configuration: toscaneConfiguration({ selection: { mode: "categories", categoryUrls: [PANTALONS] } }),
    });
    let failProduct = true;
    await assert.rejects(() =>
      acquireWeeklySource({
        store: retryStore,
        now: NOW,
        registeredSourceId: "toscane",
        fetchPage: async ({ url }) => {
          if (url.includes("-p-")) {
            if (failProduct) throw new Error("product fetch interrupted");
            return ok(url, productHtml("100", "1"));
          }
          if (url.includes("tri=ventes")) return ok(url, `${sortMarkup("ventes")}<a href="${PRODUCT_100}">card</a>`);
          return ok(url, `<a href="${PRODUCT_100}">a</a>`);
        },
      }),
    );
    const open = await retryStore.getWeeklyManifest(retrySource.id, "2026-W50");
    assert.equal(open?.coverageStatus, "open");
    assert.equal(open?.finalizedAt, null);
    failProduct = false;
    const closed = await acquireWeeklySource({
      store: retryStore,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async ({ url }) => {
        if (url.includes("-p-")) return ok(url, productHtml("100", "1"));
        if (url.includes("tri=ventes")) return ok(url, `${sortMarkup("ventes")}<a href="${PRODUCT_100}">card</a>`);
        return ok(url, `<a href="${PRODUCT_100}">a</a>`);
      },
    });
    assert.equal(closed.coverageStatus, "complete");
    assert.equal((await retryStore.getWeeklyManifest(retrySource.id, "2026-W50"))?.id, open?.id);
  });

  it("does not acquire a cooled source and keeps weekly acquisition disabled by default", async () => {
    const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
    await sharedSource(store, "cooldown");
    await insertMonitor(store, {
      id: "88888888-8888-4888-8888-888888888888",
      organizationId: ORG_A,
      configuration: toscaneConfiguration({ selection: { mode: "categories", categoryUrls: [PANTALONS] } }),
    });
    const requested: string[] = [];
    const cooled = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async ({ url }) => {
        requested.push(url);
        return { ok: false, finalUrl: url, status: 500, bodyText: null };
      },
    });
    assert.equal(cooled.reason, "inactive_source");
    assert.equal(requested.length, 0);
    const worker = readFileSync("workers/athenaMonitorWorker.ts", "utf8");
    assert.match(worker, /weeklyAcquisitionGate\(\)/);
    assert.match(worker, /weeklyScheduleEnabled\(\)/);
    assert.match(worker, /deferredAutonomousWeeklyAcquisition/);
    assert.match(worker, /requestedMonitor/);
    assert.match(worker, /await deferredAutonomousWeeklyAcquisition/);
    assert.match(worker, /weeklyScheduledAcquisitionDue/);
    assert.doesNotMatch(worker, /registeredSourceId: "toscane"/);
    assert.doesNotMatch(worker, /openrouter|COLOR_EXPANSION|tri=news/i);
    assert.doesNotMatch(readFileSync("services/monitor/monitorEngine.ts", "utf8"), /acquireWeeklySource|weeklyAcquisition/);
    assert.doesNotMatch(readFileSync("ecosystem.monitor-worker.config.cjs", "utf8"), /ATHENA_MONITOR_WEEKLY_ACQUISITION/);
    assert.doesNotMatch(readFileSync("ecosystem.config.cjs", "utf8"), /ATHENA_MONITOR_WEEKLY_ACQUISITION/);
    assert.doesNotMatch(readFileSync("ecosystem.monitor-worker.config.cjs", "utf8"), /ATHENA_MONITOR_WEEKLY_SCHEDULE/);
    assert.doesNotMatch(readFileSync("ecosystem.config.cjs", "utf8"), /ATHENA_MONITOR_WEEKLY_SCHEDULE/);
    const sql = readFileSync("supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql", "utf8");
    const capacitySql = readFileSync("supabase/migrations/20261230143000_increase_weekly_payload_limit.sql", "utf8");
    assert.match(sql, /revoke all on table athena_monitor_weekly_indicators from authenticated/);
    assert.match(sql, /p_payload is not null/);
    assert.match(sql, /grant select, insert, update on table athena_monitor_weekly_indicators to service_role/);
    assert.doesNotMatch(sql, /grant all on table athena_monitor_weekly_indicators/i);
    assert.match(sql, /weekly indicator records are not deleted/);
    assert.match(sql, /octet_length\(p_payload::text\) <= 12288/);
    assert.match(capacitySql, /octet_length\(p_payload::text\) <= 32768/);
    assert.doesNotMatch(capacitySql, /octet_length\(p_payload::text\) <= 12288/);
    assert.match(sql, /athena_monitor_weekly_indicators_manifest_uidx/);
    assert.match(sql, /athena_monitor_weekly_indicators_product_uidx/);
    assert.match(sql, /finalized weekly indicator records are immutable/);
    assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
    assert.doesNotMatch(
      sql,
      /\balter\s+table\s+(public\.)?athena_monitor_(sources|source_categories|public_observations|discovery_coverage|jobs|observations|monitors)\b/i,
    );
    assert.doesNotMatch(sql, /create or replace function public\.(?!athena_monitor_weekly_payload_ok|reject_finalized_weekly_indicator_change)/);
  });
});
