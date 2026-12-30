/**
 * M6.5B reusable Shopify adapter and Pamela Scott configuration.
 * Deterministic fixtures only. They do not represent a completed live walk
 * of the reconnaissance counts 182 and 179.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { alsoWorthWatching, athenaPicksShortlist, validatedPopularity, type PickEntry } from "../../lib/monitor/athenaPicks";
import { commercialSentences } from "../../lib/monitor/commercialLanguage";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult, CustomerIntelligenceScore } from "../../lib/monitor/intelligenceResult";
import { retailerName } from "../../lib/monitor/monitorWorkspaceModel";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { bestsellerScoreForDistinctColorPatternCount } from "../../services/monitor/bestsellerScoreContract";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import { executeMonitorJob } from "../../services/monitor/monitorEngine";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import {
  clearShopifyProductEvidence,
  shopifyProductionAdapter,
} from "../../services/monitor/shopifyAdapter";
import {
  acquireShopifyCategory,
  paceShopifyFetch,
  readProductGridSectionId,
  resetShopifyRequestPacing,
  shopifyCoverageDiagnostic,
  walkShopifyCollectionJson,
} from "../../services/monitor/shopifyAcquisition";
import {
  PAMELA_SCOTT_COLLECTION_HANDLES,
  PAMELA_SCOTT_SHOPIFY,
  shopifyConfigFor,
} from "../../services/monitor/shopifyConfig";
import { normalizeShopifyProduct, shopifyPositivePrice } from "../../services/monitor/shopifyProduct";
import { solusquareProductionAdapter } from "../../services/monitor/solusquareAdapter";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  weeklyAcquisitionGate,
  weeklyAcquisitionSourceIds,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  resolveSolusquareVariants,
  weeklyRecordOrganization,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, ORG_B, USER_A } from "./helpers";

const NOW = "2026-12-10T22:30:00.000Z";
const ORIGIN = "https://www.pamelascott.com";
const DRESSES = `${ORIGIN}/collections/dresses`;
const SECTION = "template--4242__product-grid";
const RECON_SECTION = "template--26727234273661__product-grid";

type VariantInput = {
  id: number;
  color?: string;
  size?: string;
  available?: boolean | null;
  price?: string;
  compareAt?: string;
  sku?: string;
  image?: string;
};

function shopifyProduct(input: {
  id: number;
  handle: string;
  title: string;
  tags?: string[];
  options?: Array<{ name: string }>;
  variants: VariantInput[];
  image?: string;
}) {
  return {
    id: input.id,
    handle: input.handle,
    title: input.title,
    tags: input.tags ?? [`p_code:P-${input.id}`],
    options: input.options ?? [{ name: "Color" }, { name: "Size" }],
    image: { src: input.image ?? `https://cdn.shopify.com/s/files/${input.handle}.jpg` },
    variants: input.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku ?? `SKU-${variant.id}`,
      option1: variant.color ?? null,
      option2: variant.size ?? null,
      available: variant.available === undefined ? true : variant.available,
      price: variant.price ?? "69.99",
      compare_at_price: variant.compareAt ?? "0.00",
      featured_image: variant.image ? { src: variant.image } : null,
    })),
  };
}

const ANNETTE = shopifyProduct({
  id: 101,
  handle: "annette-wrap-midi-dress",
  title: "Annette Wrap Midi Dress",
  variants: [
    { id: 1001, color: "Wine", size: "8", available: true, price: "69.99", image: "https://cdn.shopify.com/s/files/wine.jpg" },
    { id: 1002, color: "Wine", size: "10", available: false, price: "69.99" },
    { id: 1003, color: "Black", size: "8", available: true, price: "69.99" },
  ],
});
const JACQUARD = shopifyProduct({
  id: 102,
  handle: "jacquard-knit-midi-dress",
  title: "2 In 1 Jacquard Knit Midi Dress",
  tags: ["p_code:P-47968"],
  variants: [{ id: 2001, color: "Black/Silver", size: "12", available: true, price: "59.99", compareAt: "79.99" }],
});
const JACQUARD_OTHER = shopifyProduct({
  id: 103,
  handle: "jacquard-knit-midi-dress-1",
  title: "2 In 1 Jacquard Knit Midi Dress",
  tags: ["p_code:P-47969"],
  variants: [
    { id: 3001, color: "Black/Gold", size: "12", available: true, price: "59.99" },
    { id: 3002, color: "Black/Gold", size: "14", available: true, price: "49.99" },
  ],
});

function collectionBody(count: number, id = 450071920959) {
  return JSON.stringify({ collection: { id, handle: "dresses", title: "Women's Dresses", products_count: count } });
}

function gridCard(id: number, handle: string): string {
  return `<li class="grid__item" data-product-id="${id}"><a href="/products/${handle}">${handle}</a></li>`;
}

function collectionHtml(cards: string, selected: string, count: number, sectionId = SECTION): string {
  const options = ["manual", "best-selling", "created-descending"]
    .map((value) => `<option value="${value}"${value === selected ? " selected" : ""}>${value}</option>`)
    .join("");
  return `<html><head><script>Shopify.currency = {"active":"EUR","rate":"1.0"};</script></head><body>
<div id="shopify-section-${sectionId}">
<span id="ProductCount">${count} products</span>
<select id="SortBy" name="sort_by">${options}</select>
<ul id="product-grid">${cards}</ul>
</div></body></html>`;
}

function sectionHtml(cards: string, count: number): string {
  return collectionHtml(cards, "best-selling", count);
}

const DEFAULT_CARDS = [gridCard(101, ANNETTE.handle), gridCard(102, JACQUARD.handle), gridCard(999, "storefront-only-dress")].join("");
const SORTED_CARDS = [gridCard(102, JACQUARD.handle), gridCard(101, ANNETTE.handle), gridCard(999, "storefront-only-dress")].join("");

function router(overrides?: (url: string) => { ok: boolean; status: number; bodyText: string | null; errorCode?: string; retryAfterSeconds?: number | null } | null): MonitorPageFetch {
  return async ({ url }) => {
    const custom = overrides?.(url);
    if (custom) return { finalUrl: url, ...custom };
    if (url.endsWith("/collections/dresses.json")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(3) };
    }
    if (url.includes("/products.json")) {
      assert.equal(url.includes("sort_by"), false);
      const page = new URL(url).searchParams.get("page");
      if (page === "1") {
        return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: [ANNETTE, JACQUARD, JACQUARD_OTHER] }) };
      }
      return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: [] }) };
    }
    if (url === DRESSES) return { ok: true, finalUrl: url, status: 200, bodyText: collectionHtml(DEFAULT_CARDS, "created-descending", 3) };
    if (url.includes("section_id=")) {
      const page = new URL(url).searchParams.get("page");
      if (page === "2") return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml("", 3) };
      return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml(SORTED_CARDS, 3) };
    }
    throw new Error(`Unexpected Shopify request ${url}`);
  };
}

function score(value: 3 | 4 | 5): CustomerIntelligenceScore {
  return {
    scoreType: "BESTSELLER_SCORE",
    methodologyVersion: 1,
    score: value,
    maximumScore: 5,
    classificationKey: value === 5 ? "exceptional" : value === 4 ? "strong" : "emerging",
    derivation: "read_time_current_methodology",
  };
}

function reading(id: string, position: number, granularity: "color_card" | "product_card", categoryKey: string): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: `${ORIGIN}/products/${id}`,
    observedAt: NOW,
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 2 },
    assortment: { status: "initial", added: null, removed: null },
    availability: { confirmedInventory: false, state: "observed", available: 1, unavailable: 0, unknown: 0, conflicting: 0 },
    popularity: [
      {
        category: "Dresses",
        rankingCategory: categoryKey,
        rankingRule: "best-selling",
        position,
        denominator: 3,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: granularity === "product_card",
        granularity,
        state: "reported",
      },
    ],
    price: { status: "initial", amount: "69.99", currency: "EUR", priorAmount: null, direction: null, origin: "observed" },
  };
}

function pick(id: string, readingValue: CommercialReading, categoryIds: readonly string[], scoreValue: 3 | 4 | 5 = 5): PickEntry {
  const result: CustomerIntelligenceResult = {
    observationId: id,
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productName: id,
    category: "Dresses",
    priceAmount: "69.99",
    currency: "EUR",
    observedAt: NOW,
    productUrl: readingValue.productUrl,
    imageUrl: null,
    score: score(scoreValue),
    changes: [],
  };
  return { result, reading: readingValue, categoryIds };
}

describe("reusable Shopify adapter and Pamela Scott", () => {
  it("registers the source, the twenty handles, and no fabricated collection ids", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const source = getMonitorSource("pamela-scott");
    assert.equal(source?.displayName, "Pamela Scott");
    assert.equal(source?.adapter, "shopify");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.productionAccess, "feasible");
    assert.equal(source?.registrableDomain, "pamelascott.com");
    assert.equal(productionAdapterFor("pamela-scott")?.id, "shopify");
    assert.equal(shopifyProductionAdapter.recognizes("pamela-scott"), true);
    assert.equal(solusquareProductionAdapter.recognizes("pamela-scott"), false);
    assert.equal(sfraProductionAdapter.recognizes("pamela-scott"), false);
    assert.equal(productionAdapterFor("toscane")?.id, "solusquare");
    assert.equal(productionAdapterFor("armand-thiery")?.id, "solusquare");
    assert.equal(productionAdapterFor("breal")?.id, "sfra");
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "pamela-scott");
    assert.equal(identity.platform, "shopify");
    assert.equal(getIntelligenceSource("pamela-scott")?.displayName, "Pamela Scott");
    assert.equal(retailerName("pamela-scott"), "Pamela Scott");
    assert.equal(PAMELA_SCOTT_COLLECTION_HANDLES.length, 20);
    assert.equal(shopifyConfigFor("pamela-scott")?.familyIdentity, "shopify_product_id");
    assert.equal(shopifyConfigFor("pamela-scott")?.colorOptionName, "Color");
    assert.equal(shopifyConfigFor("pamela-scott")?.sizeOptionName, "Size");
    const configSource = readFileSync(new URL("../../services/monitor/shopifyConfig.ts", import.meta.url), "utf8");
    assert.equal(configSource.includes("450071920959"), false);
    assert.equal(configSource.includes(RECON_SECTION), false);
    const fetches: string[] = [];
    const discovered = await shopifyProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "pamelascott.com",
      timeoutMs: 1000,
      fetchPage: async ({ url }) => {
        fetches.push(url);
        throw new Error("discovery must not fetch");
      },
    });
    assert.equal(fetches.length, 0);
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      assert.equal(discovered.value.categories.length, 20);
      assert.deepEqual(
        discovered.value.categories.map((category) => category.canonicalUrl),
        PAMELA_SCOTT_COLLECTION_HANDLES.map((handle) => `${ORIGIN}/collections/${handle}`),
      );
      assert.equal(discovered.value.categories.every((category) => category.parentCategoryKey == null), true);
    }
    for (const handle of PAMELA_SCOTT_COLLECTION_HANDLES) {
      assert.equal(isMonitorCategoryUrl("pamela-scott", `${ORIGIN}/collections/${handle}`), true);
    }
    assert.equal(isMonitorCategoryUrl("pamela-scott", `${ORIGIN}/collections/all-sale-items`), false);
    assert.equal(isMonitorCategoryUrl("pamela-scott", `${ORIGIN}/collections/midi-dresses`), false);
    assert.equal(isMonitorCategoryUrl("pamela-scott", `${ORIGIN}/collections/new-in-fashion`), false);
    assert.equal(isMonitorCategoryUrl("toscane", DRESSES), false);
  });

  it("keeps distinct titles separate and normalizes the returned variant list", () => {
    const annette = normalizeShopifyProduct(ANNETTE, PAMELA_SCOTT_SHOPIFY);
    const silver = normalizeShopifyProduct(JACQUARD, PAMELA_SCOTT_SHOPIFY);
    const gold = normalizeShopifyProduct(JACQUARD_OTHER, PAMELA_SCOTT_SHOPIFY);
    assert.equal(annette?.productId, "101");
    assert.equal(annette?.title, "Annette Wrap Midi Dress");
    assert.equal(annette?.productUrl, `${ORIGIN}/products/annette-wrap-midi-dress`);
    assert.equal(annette?.imageUrl, "https://cdn.shopify.com/s/files/annette-wrap-midi-dress.jpg");
    assert.deepEqual(annette?.colorIds, ["Black", "Wine"]);
    assert.equal(annette?.variants.length, 3);
    assert.equal(annette?.variants.some((variant) => variant.colorName === "Black" && variant.size === "10"), false);
    assert.equal(annette?.sharedPriceAmount, "69.99");
    assert.equal(annette?.sharedCompareAtAmount, null);
    assert.equal(annette?.variants[0]?.imageUrl, "https://cdn.shopify.com/s/files/wine.jpg");
    assert.equal(silver?.title, gold?.title);
    assert.notEqual(silver?.productId, gold?.productId);
    assert.equal(silver?.sharedCompareAtAmount, "79.99");
    const states = resolveSolusquareVariants(annette?.variantRows ?? []);
    assert.equal(states.find((row) => row.optionId === "1001")?.state, "AVAILABLE");
    assert.equal(states.find((row) => row.optionId === "1002")?.state, "UNAVAILABLE");
    assert.equal(states.find((row) => row.optionId === "1003")?.state, "AVAILABLE");
    const missing = normalizeShopifyProduct(
      shopifyProduct({
        id: 104,
        handle: "unknown-availability",
        title: "Unknown Availability",
        variants: [{ id: 4001, color: "Red", size: "8", available: null }],
      }),
      PAMELA_SCOTT_SHOPIFY,
    );
    assert.equal(resolveSolusquareVariants(missing?.variantRows ?? [])[0]?.state, "UNKNOWN");
    const conflicted = normalizeShopifyProduct(
      {
        ...shopifyProduct({
          id: 105,
          handle: "conflicting-availability",
          title: "Conflicting Availability",
          variants: [
            { id: 5001, color: "Red", size: "8", available: true },
            { id: 5001, color: "Red", size: "8", available: false },
          ],
        }),
      },
      PAMELA_SCOTT_SHOPIFY,
    );
    assert.equal(resolveSolusquareVariants(conflicted?.variantRows ?? [])[0]?.state, "CONFLICTING");
    const split = normalizeShopifyProduct(
      shopifyProduct({
        id: 106,
        handle: "split-price",
        title: "Split Price",
        variants: [
          { id: 6001, color: "Black", size: "8", price: "30.00", compareAt: "59.99" },
          { id: 6002, color: "Red", size: "8", price: "59.99", compareAt: "0.00" },
        ],
      }),
      PAMELA_SCOTT_SHOPIFY,
    );
    assert.equal(split?.sharedPriceAmount, null);
    assert.deepEqual(split?.observedPrices, ["30.00", "59.99"]);
    assert.equal(split?.sharedCompareAtAmount, null);
    assert.equal(shopifyPositivePrice("69.99"), "69.99");
    assert.equal(shopifyPositivePrice(6999), null);
    assert.equal(shopifyPositivePrice("0.00"), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(annette?.colorIds?.length ?? 0)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(3)?.score, 4);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(4)?.score, 5);
    const colour = normalizeShopifyProduct(
      shopifyProduct({
        id: 107,
        handle: "colour-config",
        title: "Colour Config",
        options: [{ name: "Colour" }, { name: "Taille" }],
        variants: [{ id: 7001, color: "Navy", size: "M", price: "40.00" }],
      }),
      { ...PAMELA_SCOTT_SHOPIFY, colorOptionName: "Colour", sizeOptionName: "Taille" },
    );
    assert.deepEqual(colour?.colorIds, ["Navy"]);
    assert.deepEqual(colour?.sizes, ["M"]);
  });

  it("acquires listing-hydrated evidence and keeps the two universes independent", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const requested: string[] = [];
    const fetchPage: MonitorPageFetch = async (page) => {
      requested.push(page.url);
      return router()(page);
    };
    const acquired = await acquireWeeklySource({
      store: await preparedStore(),
      now: NOW,
      registeredSourceId: "pamela-scott",
      shopifyRequestGapMs: 0,
      shopifySleep: async () => undefined,
      requestedMonitor: {
        monitorId: "88888888-8888-4888-8888-88888888888b",
        sources: [{ sourceId: "pamela-scott", selection: { mode: "categories", categoryUrls: [DRESSES] } }],
      },
      fetchPage,
    });
    assert.equal(acquired.action, "acquired");
    assert.equal(acquired.coverageStatus, "complete");
    assert.equal(acquired.familiesAcquired, 3);
    assert.equal(requested.some((url) => /\/products\/[^/]+\.js(?:\?|$)/.test(url)), false);
    assert.equal(requested.some((url) => /\/products\/[^/]+\.json(?:\?|$)/.test(url)), false);
    assert.equal(requested.some((url) => url.includes("sort_by=best-selling") && url.includes(`section_id=${SECTION}`)), true);
    assert.equal(requested.some((url) => url.includes(RECON_SECTION)), false);
    assert.equal(readProductGridSectionId(collectionHtml(DEFAULT_CARDS, "created-descending", 3)), SECTION);
    const representative = acquired.representative;
    assert.equal(representative?.organizationId ?? null, null);
    assert.ok((acquired.payloadBytes ?? 0) <= WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(acquired.representative?.payload.defaultPosition ?? null, null);
    assert.equal(JSON.stringify(representative?.payload).includes("<"), false);
    const store = await lastStore();
    const publicRows = (await store.listWeeklyProductIndicators(sharedSourceId(), acquired.cycleKey, null)).filter(
      (row): row is WeeklyProductRecord => row.recordKind === "product",
    );
    const privateRows = await store.listWeeklyProductIndicators(sharedSourceId(), acquired.cycleKey, ORG_B);
    assert.equal(publicRows.length, 3);
    assert.equal(privateRows.length, 0);
    const manifest = await store.getWeeklyManifest(sharedSourceId(), acquired.cycleKey, categoryKeyFromUrl(DRESSES));
    assert.equal(manifest?.recordKind, "manifest");
    if (manifest?.recordKind === "manifest") {
      assert.equal(manifest.payload.coverageDiagnostic?.declaredListingCount, 3);
      assert.equal(manifest.payload.coverageDiagnostic?.enumeratedProductLinks, 3);
      assert.equal(manifest.payload.coverageDiagnostic?.completion?.clause, "declared_count");
      assert.equal(manifest.payload.coverageDiagnostic?.popularity?.sortConfirmed, true);
      assert.equal(manifest.payload.coverageDiagnostic?.popularity?.ranking, "accepted");
      assert.equal(manifest.payload.coverageDiagnostic?.reconciliation?.jsonOnlyCount, 1);
      assert.equal(manifest.payload.coverageDiagnostic?.reconciliation?.storefrontOnlyCount, 1);
      assert.equal(manifest.payload.coverageDiagnostic?.reconciliation?.matchedProductCount, 2);
    }
    assert.equal(publicRows.every((row) => weeklyRecordOrganization(row) == null), true);
    const annette = publicRows.find((row) => row.familyId === "101");
    const silver = publicRows.find((row) => row.familyId === "102");
    const gold = publicRows.find((row) => row.familyId === "103");
    assert.equal(annette?.payload.variants?.length, 3);
    assert.equal(annette?.payload.price?.amount, "69.99");
    assert.equal(silver?.payload.price?.amount, "59.99");
    assert.equal(silver?.payload.price?.referenceAmount, "79.99");
    assert.equal(silver?.payload.price?.referenceMeaning, "compare_at");
    assert.equal(silver?.payload.defaultPosition ?? null, null);
    assert.equal(gold?.payload.price?.referenceAmount, undefined);
    assert.equal(annette?.payload.price?.currency, "EUR");
    assert.equal(annette?.payload.price?.priorAmount, null);
    assert.equal(annette?.payload.colors?.count, 2);
    assert.equal(silver?.payload.price?.priorAmount, null);
    assert.equal(silver?.payload.price?.amount, "59.99");
    assert.equal(gold?.familyId, "103");
    assert.equal(gold?.payload.popularity, null);
    assert.equal(gold?.payload.price?.amount, null);
    assert.equal(gold?.payload.price?.priorAmount, null);
    assert.notEqual(gold?.payload.price?.amount, "49.99");
    assert.notEqual(gold?.payload.price?.amount, "59.99");
    assert.equal(publicRows.some((row) => row.familyId === "999"), false);
    const ranked = annette?.payload.popularity?.[0];
    assert.equal(ranked?.granularity, "product_card");
    assert.equal(ranked?.representsUniqueFamilyRank, true);
    assert.equal(ranked?.representsVerifiedSales, false);
    assert.equal(ranked?.denominator, 3);
    assert.equal(ranked?.position, 2);
    assert.equal(silver?.payload.popularity?.[0]?.position, 1);
    const [projected] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "pamela-scott",
        retailer: "Pamela Scott",
        allowedCategoryKeys: [categoryKeyFromUrl(DRESSES)],
        current: publicRows,
        previous: [],
        earlier: [],
        categoryNames: new Map([[categoryKeyFromUrl(DRESSES), "Dresses"]]),
      },
    ]);
    const annetteReading = projected && publicRows.length
      ? readingsFromWeeklyCycles([
          {
            registeredSourceId: "pamela-scott",
            retailer: "Pamela Scott",
            allowedCategoryKeys: [categoryKeyFromUrl(DRESSES)],
            current: publicRows.filter((row) => row.familyId === "101"),
            previous: [],
            earlier: [],
            categoryNames: new Map([[categoryKeyFromUrl(DRESSES), "Dresses"]]),
          },
        ])[0]
      : null;
    assert.equal(annetteReading?.popularity[0]?.granularity, "product_card");
    assert.equal(annetteReading?.popularity[0]?.uniqueFamilyRank, true);
    assert.equal(annetteReading?.popularity[0]?.rankingRule, "best-selling");
    assert.equal(annetteReading?.availability.knownColors, 2);
    assert.equal(annetteReading?.availability.observedColors, 2);
    assert.equal(alsoWorthWatching(annetteReading ? [annetteReading] : []).length, 1);
    const reusedRequests: string[] = [];
    const reused = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "pamela-scott",
      shopifyRequestGapMs: 0,
      shopifySleep: async () => undefined,
      requestedMonitor: {
        monitorId: "88888888-8888-4888-8888-88888888888b",
        sources: [{ sourceId: "pamela-scott", selection: { mode: "categories", categoryUrls: [DRESSES] } }],
      },
      fetchPage: async ({ url }) => {
        reusedRequests.push(url);
        return { ok: false, finalUrl: url, status: 500, bodyText: null };
      },
    });
    assert.equal(reused.action, "reused");
    assert.equal(reusedRequests.length, 0);
    const categoryKey = categoryKeyFromUrl(DRESSES);
    const ordered = athenaPicksShortlist([
      pick("later", reading("later", 2, "product_card", categoryKey), [categoryKey]),
      pick("earlier", reading("earlier", 1, "product_card", categoryKey), [categoryKey]),
      pick("color", reading("color", 1, "color_card", categoryKey), [categoryKey]),
    ]);
    assert.equal(ordered[0]?.result.observationId, "earlier");
    assert.equal(ordered[1]?.result.observationId, "later");
    assert.equal(validatedPopularity(reading("color", 1, "color_card", categoryKey))[0]?.granularity, "color_card");
    const fetches: string[] = [];
    const extracted = await shopifyProductionAdapter.extractFamily({
      familyId: "101",
      productUrl: `${ORIGIN}/products/annette-wrap-midi-dress`,
      registrableDomain: "pamelascott.com",
      timeoutMs: 1000,
      observedAt: NOW,
      fetchPage: async ({ url }) => {
        fetches.push(url);
        throw new Error("cached collection evidence must not fetch a product");
      },
    });
    assert.equal(fetches.length, 0);
    assert.equal(extracted.ok, true);
    if (extracted.ok) {
      assert.equal(extracted.value.productName, "Annette Wrap Midi Dress");
      assert.equal(extracted.value.imageUrl, "https://cdn.shopify.com/s/files/annette-wrap-midi-dress.jpg");
      assert.equal(extracted.value.distinctVariationCount, 2);
    }
    const direct = await acquireShopifyCategory({
      config: PAMELA_SCOTT_SHOPIFY,
      categoryUrl: DRESSES,
      scopeKey: categoryKeyFromUrl(DRESSES),
      acquiredAt: NOW,
      fetchPage: router(),
      timeoutMs: 1000,
      requestGapMs: 0,
      sleep: async () => undefined,
    });
    assert.equal(direct.json.complete, true);
    assert.equal(direct.storefront.complete, true);
    assert.equal(direct.reconciliation.jsonProductCount, 3);
    assert.equal(direct.reconciliation.storefrontRankingCount, 3);
    assert.equal(direct.reconciliation.matchedProductCount, 2);
    assert.equal(direct.reconciliation.jsonOnlyCount, 1);
    assert.equal(direct.reconciliation.storefrontOnlyCount, 1);
    assert.equal(direct.products.some((product) => product.productId === "999"), false);
    assert.equal(direct.products.find((product) => product.productId === "103")?.currency, "EUR");
  });

  it("does not treat a partial 182 or 179 fixture as a completed walk", async () => {
    resetShopifyRequestPacing();
    const walked = await acquireShopifyCategory({
      config: PAMELA_SCOTT_SHOPIFY,
      categoryUrl: DRESSES,
      scopeKey: categoryKeyFromUrl(DRESSES),
      acquiredAt: NOW,
      timeoutMs: 1000,
      requestGapMs: 0,
      sleep: async () => undefined,
      fetchPage: async ({ url }) => {
        if (url.endsWith("/collections/dresses.json")) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(182) };
        }
        if (url.includes("/products.json")) {
          const page = new URL(url).searchParams.get("page");
          const products = page === "2" ? [JACQUARD] : [ANNETTE];
          return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products }) };
        }
        if (url === DRESSES) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionHtml(gridCard(101, ANNETTE.handle), "created-descending", 179) };
        }
        const page = new URL(url).searchParams.get("page");
        if (page === "2") return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml("", 179) };
        return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml(gridCard(101, ANNETTE.handle), 179) };
      },
    });
    assert.equal(walked.json.complete, false);
    assert.equal(walked.json.identity?.productsCount, 182);
    assert.equal(walked.json.products.length, 2);
    assert.equal(walked.json.errorCode, "UNEXPLAINED_GAP");
    assert.equal(walked.json.completion, null);
    assert.equal(walked.storefront.complete, false);
    assert.equal(walked.storefront.declaredCount, 179);
    assert.equal(walked.storefront.popularity, null);
    assert.equal(walked.products[0]?.currency, "EUR");
    assert.equal(walked.products[0]?.variants.length, 3);
  });

  it("restarts a too-large page at a smaller limit and rejects a repeated page", async () => {
    resetShopifyRequestPacing();
    const requested: string[] = [];
    const products = Array.from({ length: 10 }, (_, index) =>
      shopifyProduct({
        id: 8000 + index,
        handle: `dress-${index}`,
        title: `Dress ${index}`,
        variants: [{ id: 9000 + index, color: "Black", size: "8", price: "40.00" }],
      }),
    );
    const walked = await walkShopifyCollectionJson({
      config: PAMELA_SCOTT_SHOPIFY,
      handle: "dresses",
      timeoutMs: 1000,
      fetchPage: paceShopifyFetch(
        async ({ url }) => {
          requested.push(url);
          if (url.endsWith("/collections/dresses.json")) {
            return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(10) };
          }
          const params = new URL(url).searchParams;
          const limit = params.get("limit");
          const page = params.get("page");
          if (limit === "50" || limit === "25") {
            return { ok: false, finalUrl: url, status: 200, bodyText: null, errorCode: "RESPONSE_TOO_LARGE" };
          }
          if (limit === "10" && page === "1") {
            return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products }) };
          }
          if (limit === "10" && page === "2") {
            return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: [] }) };
          }
          throw new Error(url);
        },
        { gapMs: 0, sleep: async () => undefined },
      ),
    });
    assert.equal(walked.complete, true);
    assert.equal(walked.pageLimit, 10);
    assert.equal(walked.products.length, 10);
    assert.equal(requested.filter((url) => url.includes("limit=50&page=2")).length, 0);
    assert.equal(requested.filter((url) => url.includes("limit=25&page=2")).length, 0);
    assert.equal(requested.some((url) => url.includes("limit=10&page=1")), true);
    const repeatedRequests: string[] = [];
    const fullPage = Array.from({ length: 50 }, (_, index) =>
      shopifyProduct({
        id: 8100 + index,
        handle: `repeat-${index}`,
        title: `Repeat ${index}`,
        variants: [{ id: 9100 + index, color: "Black", size: "8", price: "40.00" }],
      }),
    );
    const repeated = await walkShopifyCollectionJson({
      config: PAMELA_SCOTT_SHOPIFY,
      handle: "dresses",
      timeoutMs: 1000,
      fetchPage: async ({ url }) => {
        repeatedRequests.push(url);
        if (url.endsWith("/collections/dresses.json")) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(51) };
        }
        const page = new URL(url).searchParams.get("page");
        if (page === "1") return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: fullPage }) };
        return {
          ok: true,
          finalUrl: url,
          status: 200,
          bodyText: JSON.stringify({ products: [fullPage[0]] }),
        };
      },
    });
    assert.equal(repeated.complete, false);
    assert.equal(repeated.errorCode, "REPEATED_PAGE");
    assert.equal(repeatedRequests.some((url) => url.includes("page=3")), false);
  });

  it("paces one host, honors Retry-After, and stops after the retry budget", async () => {
    resetShopifyRequestPacing();
    const delays: number[] = [];
    let calls = 0;
    const paced = paceShopifyFetch(
      async () => {
        calls += 1;
        if (calls === 1) return { ok: false, finalUrl: DRESSES, status: 429, bodyText: null, errorCode: "HTTP_429", retryAfterSeconds: 3 };
        return { ok: true, finalUrl: DRESSES, status: 200, bodyText: "ok" };
      },
      { gapMs: 2000, maxRetries: 2, sleep: async (ms) => { delays.push(ms); } },
    );
    const result = await paced({ url: DRESSES, registrableDomain: "pamelascott.com", timeoutMs: 1000 });
    assert.equal(result.ok, true);
    assert.equal(calls, 2);
    assert.equal(delays.includes(3000), true);
    resetShopifyRequestPacing();
    let bareCalls = 0;
    const bare = paceShopifyFetch(
      async () => {
        bareCalls += 1;
        return { ok: false, finalUrl: DRESSES, status: 429, bodyText: null, errorCode: "HTTP_429", retryAfterSeconds: null };
      },
      { gapMs: 0, maxRetries: 2, sleep: async () => undefined },
    );
    const denied = await bare({ url: DRESSES, registrableDomain: "pamelascott.com", timeoutMs: 1000 });
    assert.equal(denied.ok, false);
    assert.equal(bareCalls, 1);
    resetShopifyRequestPacing();
    let budgetCalls = 0;
    const budget = paceShopifyFetch(
      async () => {
        budgetCalls += 1;
        return { ok: false, finalUrl: DRESSES, status: 429, bodyText: null, errorCode: "HTTP_429", retryAfterSeconds: 1 };
      },
      { gapMs: 0, maxRetries: 2, sleep: async () => undefined },
    );
    await budget({ url: DRESSES, registrableDomain: "pamelascott.com", timeoutMs: 1000 });
    assert.equal(budgetCalls, 3);
    resetShopifyRequestPacing();
    let active = 0;
    let peak = 0;
    const serial = paceShopifyFetch(
      async () => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return { ok: true, finalUrl: DRESSES, status: 200, bodyText: "ok" };
      },
      { gapMs: 0, sleep: async () => undefined },
    );
    await Promise.all([
      serial({ url: DRESSES, registrableDomain: "pamelascott.com", timeoutMs: 1000 }),
      serial({ url: `${DRESSES}?page=2`, registrableDomain: "pamelascott.com", timeoutMs: 1000 }),
    ]);
    assert.equal(peak, 1);
  });

  it("names the future acquisition setting and renders product cards in six languages", () => {
    assert.deepEqual(
      weeklyAcquisitionSourceIds(
        weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott" }),
      ),
      ["toscane", "armand-thiery", "pamela-scott"],
    );
    assert.equal(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,breal" }).enabled, false);
    assert.deepEqual(weeklyAcquisitionSourceIds(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane" })), ["toscane"]);
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const categoryKey = categoryKeyFromUrl(DRESSES);
    const productReading = reading("annette", 2, "product_card", categoryKey);
    const colorReading = reading("color", 2, "color_card", categoryKey);
    const productPhrases = [
      "product listings",
      "cartes produit",
      "fichas de producto",
      "schede prodotto",
      "Produktkarten",
      "cartões de produto",
    ];
    const colorPhrases = [
      "colour listings",
      "fiches couleur",
      "fichas de color",
      "schede colore",
      "farbbezogene Angebotszeilen",
      "fichas de cor",
    ];
    dictionaries.forEach((messages, index) => {
      const commercial = messages.monitor.commercial;
      assert.notEqual(commercial.popularityDisclaimerProduct, commercial.popularityDisclaimer);
      const productSentence = commercialSentences(productReading, validatedPopularity(productReading), commercial, "en").join(" ");
      const colorSentence = commercialSentences(colorReading, validatedPopularity(colorReading), commercial, "en").join(" ");
      assert.match(productSentence, new RegExp(productPhrases[index] ?? "product listings"));
      assert.doesNotMatch(colorSentence, new RegExp(productPhrases[index] ?? "product listings"));
      assert.match(colorSentence, new RegExp(colorPhrases[index] ?? "color-specific"));
    });
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, { reading: productReading, copy: en.monitor.commercial, locale: "en" }),
    );
    assert.match(html, /Product popularity rank 2 of 3/);
    assert.match(html, /Product popularity rank/);
    assert.doesNotMatch(html, /colour listings/);
    const colorHtml = renderToStaticMarkup(
      createElement(CommercialIndicators, { reading: colorReading, copy: en.monitor.commercial, locale: "en" }),
    );
    assert.match(colorHtml, /colour listings/);
    assert.doesNotMatch(colorHtml, /Product popularity rank 2 of 3/);
    const french = renderToStaticMarkup(
      createElement(CommercialIndicators, { reading: productReading, copy: fr.monitor.commercial, locale: "fr" }),
    );
    assert.match(french, /Position de popularité du produit 2 sur 3/);
    assert.match(french, /cartes produit/);
  });

  it("completes the accessible JSON universe when the next page is empty", async () => {
    resetShopifyRequestPacing();
    const walked = await acquireShopifyCategory({
      config: PAMELA_SCOTT_SHOPIFY,
      categoryUrl: DRESSES,
      scopeKey: categoryKeyFromUrl(DRESSES),
      acquiredAt: NOW,
      timeoutMs: 1000,
      requestGapMs: 0,
      sleep: async () => undefined,
      fetchPage: async ({ url }) => {
        if (url.endsWith("/collections/dresses.json")) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(182) };
        }
        if (url.includes("/products.json")) {
          const page = new URL(url).searchParams.get("page");
          const products = page === "1" ? [ANNETTE, JACQUARD] : [];
          return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products }) };
        }
        if (url === DRESSES) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionHtml(gridCard(101, ANNETTE.handle), "created-descending", 179) };
        }
        return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml("", 179) };
      },
    });
    assert.equal(walked.json.complete, true);
    assert.equal(walked.json.completion, "endpoint_exhausted");
    assert.equal(walked.json.identity?.productsCount, 182);
    assert.equal(walked.json.products.length, 2);
    assert.equal(walked.json.terminalPage, 1);
    assert.equal(walked.json.terminalPageSize, 2);
    assert.equal(walked.json.errorCode, null);
    assert.equal(walked.storefront.popularity, null);
    const diagnostic = shopifyCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: walked });
    assert.equal(diagnostic.declaredListingCount, 182);
    assert.equal(diagnostic.enumeratedProductLinks, 2);
    assert.equal(diagnostic.completion?.clause, "endpoint_exhausted");
    assert.equal(diagnostic.completion?.termination, "declared_count");
    assert.equal(diagnostic.completion?.terminalPage, 1);
    assert.equal(diagnostic.completion?.observedPageSize, 2);
    assert.equal(diagnostic.popularity?.ranking, "rejected");
    assert.equal(diagnostic.reconciliation?.matchedProductCount, 0);
    assert.equal(diagnostic.reason, "natural_end");
  });

  it("reads product-card handles and ignores duplicate grid fragments", async () => {
    resetShopifyRequestPacing();
    const noise = `<li class="promo"><span>Guide</span></li>`;
    const annette = `<li class="grid__item"><a href="/products/${ANNETTE.handle}?variant=9">${ANNETTE.handle}</a></li>`;
    const jacquard = `<li class="grid__item" data-product="102"><a href="/products/${JACQUARD.handle}">${JACQUARD.handle}</a></li>`;
    const walked = await acquireShopifyCategory({
      config: PAMELA_SCOTT_SHOPIFY,
      categoryUrl: DRESSES,
      scopeKey: categoryKeyFromUrl(DRESSES),
      acquiredAt: NOW,
      timeoutMs: 1000,
      requestGapMs: 0,
      sleep: async () => undefined,
      fetchPage: async ({ url }) => {
        if (url.endsWith("/collections/dresses.json")) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(2) };
        }
        if (url.includes("/products.json")) {
          const page = new URL(url).searchParams.get("page");
          const products = page === "1" ? [ANNETTE, JACQUARD] : [];
          return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products }) };
        }
        if (url === DRESSES) {
          return {
            ok: true,
            finalUrl: url,
            status: 200,
            bodyText: collectionHtml(`${noise}${jacquard}${annette}`, "created-descending", 2),
          };
        }
        const page = new URL(url).searchParams.get("page");
        if (page === "2") return { ok: true, finalUrl: url, status: 200, bodyText: sectionHtml("", 2) };
        return {
          ok: true,
          finalUrl: url,
          status: 200,
          bodyText: sectionHtml(`${noise}${annette}${annette}${jacquard}`, 2),
        };
      },
    });
    assert.equal(walked.json.complete, true);
    assert.equal(walked.storefront.complete, true);
    assert.equal(walked.storefront.sortValidated, true);
    assert.equal(walked.storefront.enumeratedCards, 2);
    assert.equal(walked.storefront.popularity?.cards[0]?.familyId, "101");
    assert.equal(walked.storefront.popularity?.cards[1]?.familyId, "102");
    assert.equal(walked.reconciliation.matchedProductCount, 2);
    assert.equal(walked.reconciliation.jsonOnlyCount, 0);
    assert.equal(walked.reconciliation.storefrontOnlyCount, 0);
    assert.equal(walked.products.length, 2);
  });

  it("publishes a partial Shopify universe across a worker yield without walking twice", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const clock = createClock("2026-12-10T23:20:00.000Z");
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const urls: string[] = [];
    const products = Array.from({ length: 23 }, (_, index) =>
      shopifyProduct({
        id: 5000 + index,
        handle: `partial-dress-${index}`,
        title: `Partial Dress ${index}`,
        variants: [{ id: 8000 + index, color: "Black", size: "8", price: "42.00" }],
      }),
    );
    const fetchPage: MonitorPageFetch = async ({ url }) => {
      urls.push(url);
      if (url.endsWith("/collections/dresses.json")) {
        return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(30) };
      }
      if (url.includes("/products.json")) {
        const page = new URL(url).searchParams.get("page");
        const body = page === "2" ? [products[22]] : products.slice(0, 22);
        return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: body }) };
      }
      return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    };
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        version: 1,
        name: "Pamela partial",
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
    assert.ok(job);
    let outcome = "claimed";
    for (let pass = 0; pass < 6 && job; pass += 1) {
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
    assert.equal(outcome, "partial");
    const source = job?.sourceCoverage[0];
    assert.equal(source?.status, "partial");
    assert.equal(source?.discoveryStatus, "partial");
    assert.equal(source?.errorCode, "UNEXPLAINED_GAP");
    assert.equal(source?.familiesAnalyzed, 23);
    assert.equal(source?.familiesDiscovered, 23);
    const rows = await foundation.store.listObservations(ORG_A, job?.id ?? "");
    assert.equal(rows.length, 23);
    assert.equal(urls.filter((url) => url.includes("/products.json")).length, 2);
    assert.equal(urls.filter((url) => url.endsWith("/collections/dresses.json")).length, 1);
    assert.equal(urls.some((url) => url.includes("sort_by=")), false);
    clearShopifyProductEvidence();
  });

  it("publishes a completed Shopify collection without inventing a rank", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const clock = createClock("2026-12-10T23:30:00.000Z");
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const urls: string[] = [];
    const fetchPage: MonitorPageFetch = async ({ url }) => {
      urls.push(url);
      if (url.endsWith("/collections/dresses.json")) {
        return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(2) };
      }
      if (url.includes("/products.json")) {
        const page = new URL(url).searchParams.get("page");
        const body = page === "1" ? [ANNETTE, JACQUARD] : [];
        return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products: body }) };
      }
      return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    };
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        version: 1,
        name: "Pamela complete",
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
    const claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    const finished = await executeMonitorJob({
      service: foundation.service,
      store: foundation.store,
      job: claimed!.job,
      fetchPage,
      now: clock.now,
    });
    assert.equal(finished.outcome, "completed");
    assert.equal(finished.job.sourceCoverage[0]?.discoveryStatus, "completed");
    assert.equal(finished.job.sourceCoverage[0]?.familiesAnalyzed, 2);
    assert.equal(finished.job.sourceCoverage[0]?.errorCode, null);
    const rows = await foundation.store.listObservations(ORG_A, finished.job.id);
    assert.deepEqual(rows.map((row) => row.familyId).sort(), ["101", "102"]);
    assert.equal(urls.some((url) => url.includes("sort_by=")), false);
    clearShopifyProductEvidence();
  });
});

let activeStore: Awaited<ReturnType<typeof preparedStore>> | null = null;
let activeSourceId = "";

async function preparedStore() {
  const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "full" } });
  const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
  const source = await store.ensureSharedSource({
    id: "55555555-5555-4555-8555-55555555555a",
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
  });
  await store.insertMonitor({
    id: "88888888-8888-4888-8888-88888888888b",
    organizationId: ORG_A,
    name: "Pamela Scott dresses",
    configurationVersion: 1,
    configuration: {
      version: 1,
      name: "Pamela Scott dresses",
      objective: "Find families with several distinct color patterns.",
      sources: [{ sourceId: "pamela-scott", websiteUrl: `${ORIGIN}/`, selection: { mode: "categories", categoryUrls: [DRESSES] } }],
      criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 2 },
    },
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
  activeStore = store;
  activeSourceId = source.id;
  return store;
}

async function lastStore() {
  if (!activeStore) throw new Error("missing store");
  return activeStore;
}

function sharedSourceId(): string {
  return activeSourceId;
}
