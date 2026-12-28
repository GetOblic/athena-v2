/**
 * M9.6 consolidated commercial evidence retention.
 * C01 default catalogue position, D01 reference price, D07 full-price persistence.
 * No extra HTTP requests. Historical rows stay readable. Reuse is not a new observation.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CataloguePositionIndicators } from "../../components/monitor/CataloguePositionIndicators";
import { PricingIntelligenceIndicators } from "../../components/monitor/PricingIntelligenceIndicators";
import { en } from "../../lib/tenantI18n/messages/en";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import {
  customerCataloguePositionReading,
  evaluateCustomerCataloguePositionBatch,
  cataloguePositionFamilyKey,
} from "../../services/monitor/cataloguePosition";
import { customerPricingIntelligenceReading } from "../../services/monitor/pricingIntelligence";
import type { WeeklyCycleGroup } from "../../services/monitor/wsi/commercialProjection";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B, USER_A, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-09T06:12:04.000Z";
const CUTOFF = "2026-12-21T18:00:00.000Z";
const PREVIOUS = "2026-12-14T08:00:00.000Z";
const CURRENT = "2026-12-21T08:00:00.000Z";
const AFTER = "2026-12-22T08:00:00.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const PRODUCT_100 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm";
const PRODUCT_200 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm";
const TOSCANE_CATEGORY = categoryKeyFromUrl(PANTALONS);
const FAMILY = "price-01";
const SOURCE_UUID = "55555555-5555-4555-8555-555555555555";

function productHtml(familyId: string, colorId: string, oldPrice?: string): string {
  const selected = oldPrice
    ? `<li id="p${familyId}-${colorId}" class="selected" data-params="{ colorID: ${colorId}, colorLbl: 'Noir', oldPrice: ${oldPrice} }">Noir</li>`
    : `<li id="p${familyId}-${colorId}" data-params="{ colorID: ${colorId}, colorLbl: 'Noir' }">Noir</li>`;
  return `<html><head>
<meta property="product:price:amount" content="59.95">
<meta property="product:price:currency" content="EUR">
<script type="application/ld+json">{"@type":"Product","name":"Family ${familyId}","offers":{"price":"59.95","priceCurrency":"EUR"}}</script>
</head><body><ul>
${selected}
<li id="p${familyId}-2" data-params="{ colorID: 2, colorLbl: 'Blanc' }">Blanc</li>
<li data-cID="${colorId}" class="btn btn-default" data-params="{ optionID: 10, ref: 'R10' }">38</li>
</ul></body></html>`;
}

function sortMarkup(selected: "ventes" | "ordre"): string {
  return `<ul id="tri"><li id="t-best" class="${selected === "ventes" ? "selected " : ""}filter" data-value="${selected}">Sort</li></ul><input type="hidden" name="tri" value="${selected}">`;
}

function ok(url: string, bodyText: string) {
  return { ok: true as const, finalUrl: url, status: 200, bodyText };
}

function catalogFetch(requested: string[], options?: { defaultSort?: "ventes" | "ordre"; oldPrice?: string }): MonitorPageFetch {
  return async ({ url }) => {
    requested.push(url);
    const parsed = new URL(url);
    const path = parsed.pathname;
    const tri = parsed.searchParams.get("tri");
    if (path.endsWith("/pantalons-c-6.htm") && tri === "ventes") {
      return ok(url, `${sortMarkup("ventes")}<a href="${PRODUCT_100}">card</a><a href="${PRODUCT_200}">card</a>`);
    }
    if (path.endsWith("/pantalons-c-6.htm")) {
      const sort = options?.defaultSort ? sortMarkup(options.defaultSort) : "";
      return ok(url, `${sort}<a href="${PRODUCT_200}">b</a><a href="${PRODUCT_100}">a</a>`);
    }
    if (path.endsWith("-p-100-coul-1.htm")) return ok(url, productHtml("100", "1", options?.oldPrice));
    if (path.endsWith("-p-200-coul-2.htm")) return ok(url, productHtml("200", "2", options?.oldPrice));
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "FETCH_FAILED" };
  };
}

async function sharedSource(store: ReturnType<typeof createMemoryMonitorStore>) {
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
    accessStatus: "feasible" as SharedMonitorSource["accessStatus"],
    retryAfter: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

async function insertMonitor(store: ReturnType<typeof createMemoryMonitorStore>) {
  await store.insertMonitor({
    id: "88888888-8888-4888-8888-888888888891",
    organizationId: ORG_A,
    name: "Pantalons",
    configurationVersion: 1,
    configuration: toscaneConfiguration({
      selection: { mode: "categories", categoryUrls: [PANTALONS] },
    }),
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
}

function observedWeekly(input: {
  acquiredAt: string;
  amount?: string | null;
  familyId?: string;
  organizationId?: string | null;
  registeredSourceId?: string;
  prior?: ReturnType<typeof weeklyProductFromObserved> | null;
  referenceAmount?: string | null;
  referenceMeaning?: "compare_at" | "previous_price" | "list_price" | null;
  defaultPosition?: WeeklyProductRecord["payload"]["defaultPosition"];
  coverageStatus?: "complete" | "partial";
}) {
  const familyId = input.familyId ?? FAMILY;
  return weeklyProductFromObserved({
    id: `weekly-${familyId}-${input.acquiredAt}`,
    sourceId: SOURCE_UUID,
    registeredSourceId: input.registeredSourceId ?? "toscane",
    familyId,
    canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${familyId}-coul-1.htm`,
    cycleKey: isoWeekCycleKey(input.acquiredAt),
    acquiredAt: input.acquiredAt,
    categoryKeys: [TOSCANE_CATEGORY],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: ["c1"],
    priceAmount: input.amount === undefined ? "59.95" : input.amount,
    currency: "EUR",
    variantRows: null,
    variants: null,
    organizationId: input.organizationId ?? null,
    popularity: null,
    referenceAmount: input.referenceAmount ?? null,
    referenceMeaning: input.referenceMeaning ?? null,
    defaultPosition: input.defaultPosition ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

function group(overrides: Partial<WeeklyCycleGroup> = {}): WeeklyCycleGroup {
  return {
    registeredSourceId: "toscane",
    retailer: "Toscane",
    allowedCategoryKeys: [TOSCANE_CATEGORY],
    current: [],
    previous: [],
    earlier: [],
    catalogRows: new Map(),
    ...overrides,
  };
}

function defaultFact(position: number, denominator: number | null, acquiredAt = CURRENT) {
  return {
    scopeKey: TOSCANE_CATEGORY,
    position,
    denominator,
    complete: denominator != null,
    acquiredAt,
    defaultSortValidated: true as const,
    representsVerifiedSales: false as const,
  };
}

describe("C01 default catalogue retention", () => {
  it("retains first-seen unique family order from the existing Toscane default walk", async () => {
    const requested: string[] = [];
    const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
    await sharedSource(store);
    await insertMonitor(store);
    const acquired = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(requested, { oldPrice: "79.95" }),
      now: NOW,
      registeredSourceId: "toscane",
    });
    assert.equal(acquired.action, "acquired");
    assert.equal(requested.length, 4);
    assert.equal(requested.filter((url) => url.includes("tri=ventes")).length, 1);
    const rows = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).filter(
      (record): record is WeeklyProductRecord => record.recordKind === "product",
    );
    const family200 = rows.find((record) => record.familyId === "200");
    const family100 = rows.find((record) => record.familyId === "100");
    assert.equal(family200?.payload.defaultPosition?.position, 1);
    assert.equal(family200?.payload.defaultPosition?.denominator, 2);
    assert.equal(family100?.payload.defaultPosition?.position, 2);
    assert.equal(family100?.payload.popularity?.[0]?.position, 1);
    assert.equal(family200?.payload.popularity?.[0]?.position, 2);
    assert.equal(family100?.payload.price?.amount, "59.95");
    assert.equal(family100?.payload.price?.referenceAmount, "79.95");
    assert.equal(family100?.payload.price?.referenceMeaning, "previous_price");
    assert.ok((acquired.maxPayloadBytes ?? 0) <= WEEKLY_PAYLOAD_MAX_BYTES);

    const reused: string[] = [];
    const second = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(reused, { oldPrice: "79.95" }),
      now: NOW,
      registeredSourceId: "toscane",
    });
    assert.equal(second.action, "reused");
    assert.equal(reused.length, 0);
  });

  it("withholds C01 when the default listing is actually popularity order", async () => {
    const requested: string[] = [];
    const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
    await sharedSource(store);
    await insertMonitor(store);
    const acquired = await acquireWeeklySource({
      store,
      fetchPage: catalogFetch(requested, { defaultSort: "ventes" }),
      now: NOW,
      registeredSourceId: "toscane",
    });
    assert.equal(acquired.action, "acquired");
    assert.equal(requested.length, 4);
    const family100 = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).find(
      (record): record is WeeklyProductRecord => record.recordKind === "product" && record.familyId === "100",
    );
    assert.equal(family100?.payload.defaultPosition, undefined);
    assert.equal(family100?.payload.popularity?.[0]?.position, 1);
  });
});

describe("payload compatibility and bounds", () => {
  it("accepts a historical weekly payload that has no retained C01 or reference fields", () => {
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "59.95" });
    const historical: WeeklyProductRecord = {
      ...current,
      payload: {
        v: current.payload.v,
        kind: "product",
        observation: current.payload.observation,
        acquiredAt: current.payload.acquiredAt,
        reusedAt: current.payload.reusedAt,
        coverage: current.payload.coverage,
        colors: current.payload.colors,
        assortment: current.payload.assortment,
        variants: current.payload.variants,
        popularity: current.payload.popularity,
        price: current.payload.price
          ? {
              amount: current.payload.price.amount,
              currency: current.payload.price.currency,
              acquiredAt: current.payload.price.acquiredAt,
              origin: current.payload.price.origin,
              priorAmount: current.payload.price.priorAmount,
              priorAcquiredAt: current.payload.price.priorAcquiredAt,
              comparable: current.payload.price.comparable,
              direction: current.payload.price.direction,
            }
          : null,
      },
    };
    assert.doesNotThrow(() => assertWeeklyRecord(historical));
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ current: [historical] })],
    });
    assert.equal(reading.reference, null);
    assert.equal(reading.fullPricePersistence, null);
    const catalogue = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      groups: [group({ current: [historical] })],
    });
    assert.deepEqual(catalogue.positions, []);
  });

  it("keeps a large representative payload under the weekly bound after optional fields are added", () => {
    const variants = Array.from({ length: 80 }, (_, index) => ({
      optionId: `opt-${index + 1}`,
      ref: `REF-${index + 1}`,
      colorId: `c${(index % 8) + 1}`,
      state: "AVAILABLE" as const,
    }));
    const record = weeklyProductFromObserved({
      id: "large-1",
      sourceId: SOURCE_UUID,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${FAMILY}-coul-1.htm`,
      cycleKey: isoWeekCycleKey(CURRENT),
      acquiredAt: CURRENT,
      categoryKeys: [TOSCANE_CATEGORY],
      coverageStatus: "complete",
      colorIds: ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"],
      priceAmount: "59.95",
      currency: "EUR",
      variantRows: null,
      variants,
      popularity: [
        {
          scopeKey: TOSCANE_CATEGORY,
          position: 12,
          denominator: 148,
          granularity: "color_card",
          sortValidated: true,
          complete: true,
          acquiredAt: CURRENT,
          representsUniqueFamilyRank: false,
          representsVerifiedSales: false,
        },
      ],
      referenceAmount: "79.95",
      referenceMeaning: "previous_price",
      defaultPosition: defaultFact(12, 148),
      prior: null,
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    const bytes = Buffer.byteLength(JSON.stringify(record.payload));
    assert.ok(bytes > 2000, `expected a representative payload, got ${bytes} bytes`);
    assert.ok(bytes <= WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(record.payload.price?.amount, "59.95");
    assert.equal(record.payload.variants?.length, 80);
    assert.doesNotThrow(() => assertWeeklyRecord(record));
  });

  it("does not invent a reference price on a range or a cached reuse", () => {
    const ranged = weeklyProductFromObserved({
      id: "range-1",
      sourceId: SOURCE_UUID,
      registeredSourceId: "pamela-scott",
      familyId: "102",
      canonicalUrl: "https://www.pamelascott.com/products/example",
      cycleKey: isoWeekCycleKey(CURRENT),
      acquiredAt: CURRENT,
      categoryKeys: [TOSCANE_CATEGORY],
      coverageStatus: "complete",
      colorIds: ["c1"],
      priceAmount: null,
      currency: "EUR",
      variantRows: null,
      variants: null,
      popularity: null,
      priceSpan: { minAmount: "49.99", maxAmount: "59.99" },
      referenceAmount: "79.99",
      referenceMeaning: "compare_at",
      prior: null,
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.equal(ranged.payload.price?.minAmount, "49.99");
    assert.equal(ranged.payload.price?.referenceAmount, undefined);
    const cached = weeklyProductFromCachedV1({
      id: "cached-1",
      sourceId: SOURCE_UUID,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${FAMILY}-coul-1.htm`,
      cycleKey: isoWeekCycleKey(CURRENT),
      observedAt: PREVIOUS,
      reusedAt: CURRENT,
      categoryKeys: [TOSCANE_CATEGORY],
      coverageStatus: "complete",
      colorIds: ["c1"],
      priceAmount: "59.95",
      currency: "EUR",
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.equal(cached.payload.price?.referenceAmount, undefined);
    assert.equal(cached.payload.defaultPosition, undefined);
  });
});

describe("C01 / D01 / D07 customer readings", () => {
  it("publishes a retained default position and withholds the denominator until it is established", () => {
    const complete = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      groups: [group({ current: [observedWeekly({ acquiredAt: CURRENT, defaultPosition: defaultFact(12, 148) })] })],
    });
    assert.equal(complete.positions[0]?.position, 12);
    assert.equal(complete.positions[0]?.denominator, 148);
    const partial = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      groups: [
        group({
          current: [
            observedWeekly({
              acquiredAt: CURRENT,
              coverageStatus: "partial",
              defaultPosition: defaultFact(12, null),
            }),
          ],
        }),
      ],
    });
    assert.equal(partial.positions[0]?.position, 12);
    assert.equal(partial.positions[0]?.denominator, null);
  });

  it("keeps unsupported retailers, foreign organizations, reuse and later cutoffs unknown", () => {
    const shopify = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "pamela-scott",
      familyId: FAMILY,
      groups: [
        group({
          registeredSourceId: "pamela-scott",
          current: [observedWeekly({ acquiredAt: CURRENT, registeredSourceId: "pamela-scott" })],
        }),
      ],
    });
    assert.deepEqual(shopify.positions, []);
    const foreign = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      groups: [
        group({
          current: [observedWeekly({ acquiredAt: CURRENT, organizationId: ORG_B, defaultPosition: defaultFact(3, 10) })],
        }),
      ],
    });
    assert.deepEqual(foreign.positions, []);
    const late = customerCataloguePositionReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      groups: [group({ current: [observedWeekly({ acquiredAt: AFTER, defaultPosition: defaultFact(3, 10, AFTER) })] })],
    });
    assert.deepEqual(late.positions, []);
    const reused = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [
        group({
          previous: [
            observedWeekly({
              acquiredAt: PREVIOUS,
              amount: "79.00",
              referenceAmount: "79.00",
              referenceMeaning: "previous_price",
            }),
          ],
          current: [
            weeklyProductFromCachedV1({
              id: "cached-current",
              sourceId: SOURCE_UUID,
              registeredSourceId: "toscane",
              familyId: FAMILY,
              canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${FAMILY}-coul-1.htm`,
              cycleKey: isoWeekCycleKey(CURRENT),
              observedAt: PREVIOUS,
              reusedAt: CURRENT,
              categoryKeys: [TOSCANE_CATEGORY],
              coverageStatus: "complete",
              colorIds: ["c1"],
              priceAmount: "79.00",
              currency: "EUR",
              finalizedAt: CURRENT,
              createdAt: CURRENT,
            }),
          ],
        }),
      ],
    });
    assert.equal(reused.fullPricePersistence, null);
  });

  it("does not treat a markdown against a retained reference as full-price persistence", () => {
    const previous = observedWeekly({
      acquiredAt: PREVIOUS,
      amount: "79.00",
      referenceAmount: "79.00",
      referenceMeaning: "compare_at",
    });
    const current = observedWeekly({
      acquiredAt: CURRENT,
      amount: "59.00",
      referenceAmount: "79.00",
      referenceMeaning: "compare_at",
      prior: previous,
    });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [previous], current: [current] })],
    });
    assert.deepEqual(reading.reference, { kind: "single", amount: "79.00", currency: "EUR" });
    assert.equal(reading.referenceMeaning, "compare_at");
    assert.equal(reading.fullPricePersistence, null);
  });

  it("batches one reading per family and presents C01 without substituting popularity", () => {
    const readings = evaluateCustomerCataloguePositionBatch({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      groups: [group({ current: [observedWeekly({ acquiredAt: CURRENT, defaultPosition: defaultFact(4, 20) })] })],
      families: [
        { sourceId: "toscane", familyId: FAMILY },
        { sourceId: "toscane", familyId: FAMILY },
      ],
    });
    assert.equal(readings.size, 1);
    const html = renderToStaticMarkup(
      createElement(CataloguePositionIndicators, {
        reading: readings.get(cataloguePositionFamilyKey("toscane", FAMILY))!,
        copy: en.monitor.intelligence.catalogue,
      }),
    );
    assert.match(html, /Default catalogue position/);
    assert.match(html, /4 of 20/);
    assert.match(html, /data-catalogue-rank="4"/);
    assert.doesNotMatch(html, /data-popularity/);
    const pricing = renderToStaticMarkup(
      createElement(PricingIntelligenceIndicators, {
        reading: {
          selling: { kind: "single", amount: "59.95", currency: "EUR" },
          sellingObservedAt: CURRENT,
          sellingOrigin: "observed",
          reference: { kind: "single", amount: "79.95", currency: "EUR" },
          referenceMeaning: "previous_price",
          reduction: null,
          restoration: null,
          fullPricePersistence: null,
        },
        copy: en.monitor.intelligence.pricing,
      }),
    );
    assert.match(pricing, /Previous price/);
    assert.match(pricing, /79.95 EUR/);
    assert.doesNotMatch(pricing, /59.95 EUR/);
  });

  it("keeps catalogue and reference-price copy in every tenant language", () => {
    for (const copy of [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt]) {
      assert.equal(copy.intelligence.catalogue.details.trim().length > 0, true);
      assert.equal(copy.intelligence.pricing.compareAtPrice.trim().length > 0, true);
      assert.equal(copy.intelligence.pricing.previousPrice.trim().length > 0, true);
      assert.equal(copy.intelligence.pricing.listPrice.trim().length > 0, true);
    }
    assert.equal(monitorCopyEn.intelligence.catalogue.details, "Catalogue position");
    assert.notEqual(monitorCopyFr.intelligence.catalogue.details, monitorCopyEn.intelligence.catalogue.details);
  });
});
