/**
 * M7.1D Carraig Donn Shopify source configuration.
 * Deterministic fixtures only. Live reconnaissance counts are not constants.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { presentCategoryLabel } from "../../lib/monitor/categoryLabel";
import { retainFinishCoverageDiagnostic } from "../../lib/monitor/coverageDiagnostic";
import { summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { bestsellerScoreForDistinctColorPatternCount } from "../../services/monitor/bestsellerScoreContract";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import {
  clearShopifyProductEvidence,
  shopifyProductionAdapter,
} from "../../services/monitor/shopifyAdapter";
import {
  acquireShopifyCategory,
  noteShopifyCollectionWalk,
  resetShopifyRequestPacing,
  reusableShopifyCollectionWalk,
  shopifyCoverageDiagnostic,
  walkShopifyCollectionJson,
} from "../../services/monitor/shopifyAcquisition";
import {
  CARRAIG_DONN_COLLECTION_HANDLES,
  CARRAIG_DONN_SHOPIFY,
  PAMELA_SCOTT_COLLECTION_HANDLES,
  PAMELA_SCOTT_SHOPIFY,
  shopifyCollectionCountAuthority,
  shopifyConfigFor,
  shopifyConfigForDomain,
  shopifyRankingAcquisition,
} from "../../services/monitor/shopifyConfig";
import { normalizeShopifyProduct, shopifyPositivePrice } from "../../services/monitor/shopifyProduct";
import { solusquareProductionAdapter } from "../../services/monitor/solusquareAdapter";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { sourceCapability } from "../../services/monitor/wsi/sourceCapabilities";
import {
  WEEKLY_ACQUISITION_SERVER_SOURCES,
  weeklyAcquisitionGate,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { weeklyProductFromObserved, type WeeklyProductRecord } from "../../services/monitor/wsi/weeklyIndicator";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";

const NOW = "2026-12-27T12:00:00.000Z";
const ORIGIN = "https://www.carraigdonn.com";
const DRESSES = `${ORIGIN}/collections/dresses-jumpsuits`;
const PAMELA_ORIGIN = "https://www.pamelascott.com";
const PAMELA_DRESSES = `${PAMELA_ORIGIN}/collections/dresses`;
const COLLECTION_ID = 88001;

type VariantInput = {
  id: number;
  colour?: string;
  size?: string;
  length?: string;
  style?: string;
  available?: boolean | null;
  price?: string | number;
  compareAt?: string | null;
  sku?: string;
};

function carraigProduct(input: {
  id: number;
  handle: string;
  title: string;
  tags?: string[];
  vendor?: string;
  options?: Array<{ name: string }>;
  variants: VariantInput[];
  image?: string | null;
  images?: Array<{ src: string }>;
}) {
  const options = input.options ?? [{ name: "Colour" }, { name: "Size" }];
  return {
    id: input.id,
    handle: input.handle,
    title: input.title,
    vendor: input.vendor ?? "Carraig Donn",
    tags: input.tags ?? [],
    options,
    image: input.image === undefined ? { src: `https://cdn.shopify.com/s/files/${input.handle}.jpg` } : input.image,
    images: input.images,
    variants: input.variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku ?? `SKU-${variant.id}`,
      option1: variant.colour ?? null,
      option2: variant.size ?? null,
      option3: variant.length ?? variant.style ?? null,
      available: variant.available === undefined ? true : variant.available,
      price: variant.price ?? "35.00",
      compare_at_price: variant.compareAt === undefined ? "0.00" : variant.compareAt,
    })),
  };
}

const MAEVE = carraigProduct({
  id: 201,
  handle: "maeve-midi-dress",
  title: "Maeve Midi Dress",
  tags: ["label-Bestseller", "YGroup_maeve"],
  variants: [
    { id: 2001, colour: "Navy", size: "8", available: true, price: "35.00" },
    { id: 2002, colour: "Navy", size: "10", available: true, price: "35.00" },
    { id: 2003, colour: "Navy", size: "12", available: false, price: "35.00" },
  ],
});
const MAEVE_TEAL = carraigProduct({
  id: 202,
  handle: "maeve-midi-dress-teal",
  title: "Maeve Midi Dress",
  tags: ["YGroup_maeve"],
  vendor: "Carraig Donn",
  variants: [{ id: 2101, colour: "Teal", size: "10", available: true, price: "35.00" }],
});
const UNAVAILABLE = carraigProduct({
  id: 203,
  handle: "green-sequin-mini-dress",
  title: "Green Sequin Mini Dress",
  tags: ["label-Bestseller"],
  variants: [
    { id: 2201, colour: "Green", size: "8", available: false, price: "49.00", compareAt: "69.00" },
    { id: 2202, colour: "Green", size: "10", available: false, price: "49.00", compareAt: "69.00" },
  ],
});

function collectionBody(count: number, extras?: { id?: number; handle?: string; title?: string }) {
  return JSON.stringify({
    collection: {
      id: extras?.id ?? COLLECTION_ID,
      handle: extras?.handle ?? "dresses-jumpsuits",
      title: extras?.title ?? "Dresses & Jumpsuits",
      products_count: count,
    },
  });
}

function currencyHtml(currency: string | null): string {
  const script = currency ? `<script>Shopify.currency = {"active":"${currency}","rate":"1.0"};</script>` : "";
  return `<html><head>${script}</head><body><h1>Dresses & Jumpsuits</h1></body></html>`;
}

function productsPage(products: unknown[]): string {
  return JSON.stringify({ products });
}

function acquireInput(fetchPage: MonitorPageFetch) {
  return {
    config: CARRAIG_DONN_SHOPIFY,
    categoryUrl: DRESSES,
    scopeKey: categoryKeyFromUrl(DRESSES),
    acquiredAt: NOW,
    fetchPage,
    timeoutMs: 1000,
    requestGapMs: 0,
    sleep: async () => undefined,
  };
}

function router(input?: {
  metadataCount?: number;
  pages?: Record<string, unknown[]>;
  html?: string;
  identity?: { id?: number; handle?: string; title?: string };
  confirmCount?: number;
  failUrl?: (url: string) => boolean;
  malformedUrl?: (url: string) => boolean;
}): { fetchPage: MonitorPageFetch; requested: string[] } {
  const requested: string[] = [];
  const pages = input?.pages ?? { "1": [MAEVE, MAEVE_TEAL], "2": [] };
  const metadataCount = input?.metadataCount ?? 12;
  let identityReads = 0;
  const fetchPage: MonitorPageFetch = async ({ url }) => {
    requested.push(url);
    if (input?.failUrl?.(url)) {
      return { ok: false, finalUrl: url, status: 503, bodyText: null, errorCode: "FETCH_FAILED" };
    }
    if (input?.malformedUrl?.(url)) {
      return { ok: true, finalUrl: url, status: 200, bodyText: "{not-json" };
    }
    if (url.endsWith("/collections/dresses-jumpsuits.json")) {
      identityReads += 1;
      const count = identityReads > 1 && input?.confirmCount != null ? input.confirmCount : metadataCount;
      return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(count, input?.identity) };
    }
    if (url.includes("/products.json")) {
      assert.equal(url.includes("sort_by"), false);
      const page = new URL(url).searchParams.get("page") ?? "1";
      return { ok: true, finalUrl: url, status: 200, bodyText: productsPage(pages[page] ?? []) };
    }
    if (url === DRESSES) {
      return { ok: true, finalUrl: url, status: 200, bodyText: input?.html ?? currencyHtml("EUR") };
    }
    throw new Error(`Unexpected Carraig Donn request ${url}`);
  };
  return { fetchPage, requested };
}

describe("Carraig Donn Shopify source", () => {
  it("registers identity, Colour and Size, the initial category, and discovery without fetches", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const source = getMonitorSource("carraig-donn");
    assert.equal(source?.displayName, "Carraig Donn");
    assert.equal(source?.adapter, "shopify");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.productionAccess, "feasible");
    assert.equal(source?.registrableDomain, "carraigdonn.com");
    assert.equal(productionAdapterFor("carraig-donn")?.id, "shopify");
    assert.equal(shopifyProductionAdapter.recognizes("carraig-donn"), true);
    assert.equal(solusquareProductionAdapter.recognizes("carraig-donn"), false);
    assert.equal(sfraProductionAdapter.recognizes("carraig-donn"), false);
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "carraig-donn");
    assert.equal(identity.platform, "shopify");
    assert.equal(getIntelligenceSource("carraig-donn")?.displayName, "Carraig Donn");
    assert.equal(shopifyConfigFor("carraig-donn")?.colorOptionName, "Colour");
    assert.equal(shopifyConfigFor("carraig-donn")?.sizeOptionName, "Size");
    assert.equal(shopifyConfigForDomain("carraigdonn.com")?.sourceId, "carraig-donn");
    assert.equal(shopifyCollectionCountAuthority(CARRAIG_DONN_SHOPIFY), "diagnostic_only");
    assert.equal(shopifyRankingAcquisition(CARRAIG_DONN_SHOPIFY), "not_provided");
    assert.deepEqual(
      [...CARRAIG_DONN_COLLECTION_HANDLES],
      [
        "dresses-jumpsuits",
        "womens-blazers",
        "womens-coats-jackets",
        "co-ord-collection",
        "the-denim-edit",
        "womens-jeans-trousers",
        "jumpers-cardigans",
        "shirts",
        "womens-skirts-shorts",
        "womens-hoodies-sweatshirts",
        "womens-tops-blouses",
        "athleisure",
      ],
    );
    assert.equal(isMonitorCategoryUrl("carraig-donn", DRESSES), true);
    assert.equal(isMonitorCategoryUrl("carraig-donn", `${ORIGIN}/collections/womens-blazers`), true);
    assert.equal(isMonitorCategoryUrl("carraig-donn", `${ORIGIN}/collections/athleisure`), true);
    assert.equal(isMonitorCategoryUrl("carraig-donn", `${ORIGIN}/collections/all-fashion`), false);
    assert.equal(isMonitorCategoryUrl("carraig-donn", `${ORIGIN}/collections/footwear`), false);
    assert.equal(isMonitorCategoryUrl("carraig-donn", `${ORIGIN}/collections/sale`), false);
    const fetches: string[] = [];
    const discovered = await shopifyProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "carraigdonn.com",
      timeoutMs: 1000,
      fetchPage: async ({ url }) => {
        fetches.push(url);
        throw new Error("discovery must not fetch");
      },
    });
    assert.equal(fetches.length, 0);
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      assert.equal(discovered.value.categories.length, 12);
      assert.equal(discovered.value.categories[0]?.displayName, "Dresses & Jumpsuits");
      assert.equal(discovered.value.categories[0]?.canonicalUrl, DRESSES);
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/womens-blazers"))?.displayName, "Blazers");
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/co-ord-collection"))?.displayName, "Co-ords");
    }
    assert.equal(presentCategoryLabel("dresses-jumpsuits"), "Dresses & Jumpsuits");
    assert.equal(presentCategoryLabel(`${ORIGIN}/collections/dresses-jumpsuits`), "Dresses & Jumpsuits");
    assert.equal(presentCategoryLabel("womens-hoodies-sweatshirts"), "Sweatshirts & Fleeces");
    assert.equal(presentCategoryLabel("dresses"), "Dresses");
    assert.equal(presentCategoryLabel("blouses-shirts"), "Blouses & Shirts");
    assert.equal(sourceCapability({ registeredSourceId: "carraig-donn", capabilityId: "family_identity" })?.availability, "NOT_TESTED");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("carraig-donn"), false);
    assert.equal(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,carraig-donn" }).enabled, false);
  });

  it("normalizes Colour, Size, extra options, prices, availability, and separate product identities", () => {
    const extra = carraigProduct({
      id: 204,
      handle: "length-style-dress",
      title: "Length Style Dress",
      options: [{ name: "Colour" }, { name: "Size" }, { name: "Length" }],
      variants: [
        { id: 2301, colour: "Black", size: "10", length: "Regular", price: "40.00", compareAt: "0.00" },
        { id: 2302, colour: "Black", size: "12", length: "Long", price: "40.00", compareAt: null },
      ],
    });
    const styled = {
      ...extra,
      options: [{ name: "Colour" }, { name: "Size" }, { name: "Style" }],
      variants: extra.variants.map((variant, index) => ({ ...variant, option3: index === 0 ? "Wrap" : "Shift" })),
    };
    const missingImage = carraigProduct({
      id: 205,
      handle: "image-fallback-dress",
      title: "Image Fallback Dress",
      image: null,
      images: [{ src: "https://cdn.shopify.com/s/files/fallback.jpg" }],
      variants: [{ id: 2401, colour: "Ivory", size: "8", price: "28.00" }],
    });
    const unknown = carraigProduct({
      id: 206,
      handle: "unknown-availability-dress",
      title: "Unknown Availability Dress",
      variants: [{ id: 2501, colour: "Red", size: "8", available: null, price: "22.00" }],
    });
    const cents = {
      ...MAEVE,
      variants: MAEVE.variants.map((variant) => ({ ...variant, price: 3500 })),
    };
    const colorNamed = normalizeShopifyProduct(MAEVE, { ...CARRAIG_DONN_SHOPIFY, colorOptionName: "Color" });
    const maeve = normalizeShopifyProduct(MAEVE, CARRAIG_DONN_SHOPIFY);
    const teal = normalizeShopifyProduct(MAEVE_TEAL, CARRAIG_DONN_SHOPIFY);
    const unavailable = normalizeShopifyProduct(UNAVAILABLE, CARRAIG_DONN_SHOPIFY);
    const length = normalizeShopifyProduct(extra, CARRAIG_DONN_SHOPIFY);
    const style = normalizeShopifyProduct(styled, CARRAIG_DONN_SHOPIFY);
    const fallback = normalizeShopifyProduct(missingImage, CARRAIG_DONN_SHOPIFY);
    const missingAvailable = normalizeShopifyProduct(unknown, CARRAIG_DONN_SHOPIFY);
    const rejectedCents = normalizeShopifyProduct(cents, CARRAIG_DONN_SHOPIFY);
    assert.equal(colorNamed?.colorIds, null);
    assert.deepEqual(maeve?.colorIds, ["Navy"]);
    assert.deepEqual(maeve?.sizes, ["10", "12", "8"]);
    assert.equal(maeve?.variants.length, 3);
    assert.deepEqual(
      maeve?.variants.map((variant) => variant.variantId),
      ["2001", "2002", "2003"],
    );
    assert.equal(maeve?.productId, "201");
    assert.equal(maeve?.productUrl, `${ORIGIN}/products/maeve-midi-dress`);
    assert.equal(teal?.productId, "202");
    assert.equal(maeve?.title, teal?.title);
    assert.equal(unavailable?.variants.every((variant) => variant.available === false), true);
    assert.equal(unavailable?.sharedCompareAtAmount, "69.00");
    assert.deepEqual(length?.colorIds, ["Black"]);
    assert.deepEqual(length?.sizes, ["10", "12"]);
    assert.equal(length?.variants[0]?.variantId, "2301");
    assert.equal(length?.variants[1]?.variantId, "2302");
    assert.equal(length?.variants[0]?.compareAtAmount, null);
    assert.equal(length?.variants[1]?.compareAtAmount, null);
    assert.deepEqual(style?.sizes, ["10", "12"]);
    assert.equal(style?.variants.length, 2);
    assert.equal(fallback?.imageUrl, "https://cdn.shopify.com/s/files/fallback.jpg");
    assert.equal(missingAvailable?.variants[0]?.available, null);
    assert.equal(rejectedCents?.variants[0]?.priceAmount, null);
    assert.equal(shopifyPositivePrice("35.00"), "35.00");
    assert.equal(shopifyPositivePrice(3500), null);
    assert.equal(shopifyPositivePrice("0.00"), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(maeve?.colorIds?.length ?? 0), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(2)?.score, 3);
    const taggedScore = bestsellerScoreForDistinctColorPatternCount(1);
    assert.equal(taggedScore, null);
    const twoColor = normalizeShopifyProduct(
      carraigProduct({
        id: 207,
        handle: "two-colour-dress",
        title: "Two Colour Dress",
        tags: ["label-Bestseller"],
        variants: [
          { id: 2601, colour: "Navy", size: "8" },
          { id: 2602, colour: "Ivory", size: "8" },
        ],
      }),
      CARRAIG_DONN_SHOPIFY,
    );
    assert.equal(bestsellerScoreForDistinctColorPatternCount(twoColor?.colorIds?.length ?? 0)?.score, 3);
  });

  it("completes on empty-successor exhaustion and keeps metadata diagnostic", async () => {
    resetShopifyRequestPacing();
    const larger = router({ metadataCount: 12, pages: { "1": [MAEVE, MAEVE_TEAL], "2": [] } });
    const walked = await acquireShopifyCategory(acquireInput(larger.fetchPage));
    assert.equal(walked.json.complete, true);
    assert.equal(walked.json.completion, "endpoint_exhausted");
    assert.equal(walked.json.identity?.productsCount, 12);
    assert.equal(walked.json.products.length, 2);
    assert.equal(walked.products.some((product) => product.productId === "203"), false);
    const diagnostic = shopifyCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: walked });
    assert.equal(diagnostic.declaredListingCount, 12);
    assert.equal(diagnostic.enumeratedProductLinks, 2);
    assert.equal(diagnostic.completion?.clause, "endpoint_exhausted");
    assert.equal(diagnostic.completion?.termination, "endpoint_exhausted");
    assert.equal(diagnostic.completion?.declaredTotal, 12);
    assert.equal(diagnostic.completion?.renderedCount, null);
    assert.equal(diagnostic.reason, "natural_end");
    const retained = retainFinishCoverageDiagnostic(diagnostic);
    assert.equal(retained?.completion?.clause, "endpoint_exhausted");
    assert.equal(retained?.completion?.termination, "endpoint_exhausted");
    assert.equal(retained?.declaredListingCount, 12);
    assert.equal(retained?.enumeratedProductLinks, 2);
    assert.equal(larger.requested.filter((url) => url === DRESSES).length, 1);
    assert.equal(larger.requested.some((url) => url.includes("sort_by")), false);
    assert.equal(larger.requested.some((url) => url.includes("section_id=")), false);

    resetShopifyRequestPacing();
    const smaller = router({ metadataCount: 1, pages: { "1": [MAEVE, MAEVE_TEAL, UNAVAILABLE], "2": [] } });
    const exceeded = await acquireShopifyCategory(acquireInput(smaller.fetchPage));
    assert.equal(exceeded.json.complete, true);
    assert.equal(exceeded.json.completion, "endpoint_exhausted");
    assert.equal(exceeded.json.identity?.productsCount, 1);
    assert.equal(exceeded.json.products.length, 3);
    assert.equal(exceeded.products.some((product) => product.productId === "203"), true);
    const exceededDiagnostic = shopifyCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: exceeded });
    assert.equal(exceededDiagnostic.declaredListingCount, 1);
    assert.equal(exceededDiagnostic.enumeratedProductLinks, 3);

    resetShopifyRequestPacing();
    const changed = router({
      metadataCount: 12,
      confirmCount: 9,
      pages: { "1": [MAEVE], "2": [] },
    });
    const confirmed = await acquireShopifyCategory(acquireInput(changed.fetchPage));
    assert.equal(confirmed.json.complete, true);
    assert.equal(confirmed.json.identity?.productsCount, 12);
    assert.equal(confirmed.json.completion, "endpoint_exhausted");
  });

  it("rejects incomplete walks, duplicates, failed pages, and page-bound exhaustion", async () => {
    resetShopifyRequestPacing();
    const duplicate = router({
      pages: { "1": [MAEVE, { ...MAEVE, handle: "maeve-copy" }] },
    });
    const duplicated = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: duplicate.fetchPage,
    });
    assert.equal(duplicated.complete, false);
    assert.equal(duplicated.errorCode, "REPEATED_PAGE");

    resetShopifyRequestPacing();
    const repeated = router({
      pages: { "1": Array.from({ length: 50 }, (_, index) => carraigProduct({
        id: 3000 + index,
        handle: `repeat-${index}`,
        title: `Repeat ${index}`,
        variants: [{ id: 4000 + index, colour: "Black", size: "8" }],
      })), "2": [carraigProduct({
        id: 3000,
        handle: "repeat-0",
        title: "Repeat 0",
        variants: [{ id: 4000, colour: "Black", size: "8" }],
      })] },
    });
    const repeatedWalk = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: repeated.fetchPage,
    });
    assert.equal(repeatedWalk.complete, false);
    assert.equal(repeatedWalk.errorCode, "REPEATED_PAGE");

    resetShopifyRequestPacing();
    const failed = router({
      pages: { "1": [MAEVE] },
      failUrl: (url) => url.includes("page=2"),
    });
    const failedWalk = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: failed.fetchPage,
    });
    assert.equal(failedWalk.complete, false);
    assert.equal(failedWalk.errorCode, "FETCH_FAILED");
    assert.equal(failedWalk.completion, null);

    resetShopifyRequestPacing();
    const malformed = router({
      malformedUrl: (url) => url.includes("/products.json"),
    });
    const malformedWalk = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: malformed.fetchPage,
    });
    assert.equal(malformedWalk.complete, false);
    assert.equal(malformedWalk.errorCode, "COLLECTION_PRODUCTS_UNREADABLE");

    resetShopifyRequestPacing();
    const gap = router({
      pages: { "1": [MAEVE], "2": [MAEVE_TEAL] },
    });
    const gapWalk = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: gap.fetchPage,
    });
    assert.equal(gapWalk.complete, false);
    assert.equal(gapWalk.errorCode, "UNEXPLAINED_GAP");

    resetShopifyRequestPacing();
    const empty = router({ metadataCount: 12, pages: { "1": [] } });
    const emptyWalk = await acquireShopifyCategory(acquireInput(empty.fetchPage));
    assert.equal(emptyWalk.json.complete, true);
    assert.equal(emptyWalk.json.completion, "endpoint_exhausted");
    assert.equal(emptyWalk.json.identity?.productsCount, 12);
    assert.equal(emptyWalk.json.products.length, 0);

    resetShopifyRequestPacing();
    const bound = await walkShopifyCollectionJson({
      config: CARRAIG_DONN_SHOPIFY,
      handle: "dresses-jumpsuits",
      timeoutMs: 1000,
      fetchPage: async ({ url }) => {
        if (url.endsWith("/collections/dresses-jumpsuits.json")) {
          return { ok: true, finalUrl: url, status: 200, bodyText: collectionBody(9000) };
        }
        const page = Number(new URL(url).searchParams.get("page") ?? "1");
        const products = Array.from({ length: 50 }, (_, index) =>
          carraigProduct({
            id: page * 1000 + index + 1,
            handle: `bound-${page}-${index}`,
            title: `Bound ${page}-${index}`,
            variants: [{ id: page * 2000 + index + 1, colour: "Black", size: "8" }],
          }),
        );
        return { ok: true, finalUrl: url, status: 200, bodyText: productsPage(products) };
      },
    });
    assert.equal(bound.complete, false);
    assert.equal(bound.errorCode, "LISTING_BOUND");
    assert.equal(bound.completion, null);
  });

  it("reuses a completed diagnostic walk and keeps Pamela Scott declared-count reuse", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const first = router({ metadataCount: 12, pages: { "1": [MAEVE, MAEVE_TEAL], "2": [] } });
    const walked = await acquireShopifyCategory(acquireInput(first.fetchPage));
    assert.equal(walked.json.complete, true);
    const remembered = reusableShopifyCollectionWalk("carraig-donn", "dresses-jumpsuits");
    assert.equal(remembered?.products.length, 2);
    assert.equal(remembered?.identity.productsCount, 12);
    const reusedRequests: string[] = [];
    const reused = await acquireShopifyCategory(
      acquireInput(async (page) => {
        reusedRequests.push(page.url);
        return first.fetchPage(page);
      }),
    );
    assert.equal(reused.json.complete, true);
    assert.equal(reusedRequests.some((url) => url.includes("/products.json")), false);
    assert.equal(reused.products[0]?.currency, "EUR");

    resetShopifyRequestPacing();
    noteShopifyCollectionWalk({
      sourceId: "pamela-scott",
      handle: "dresses",
      complete: true,
      identity: { id: "1", handle: "dresses", title: "Dresses", productsCount: 182 },
      products: [],
      pagesRead: 1,
      terminalPage: 1,
      terminalPageSize: 2,
      completion: "endpoint_exhausted",
    });
    assert.equal(reusableShopifyCollectionWalk("pamela-scott", "dresses"), null);

    resetShopifyRequestPacing();
    const incomplete = router({
      pages: { "1": [MAEVE] },
      failUrl: (url) => url.includes("page=2"),
    });
    await acquireShopifyCategory(acquireInput(incomplete.fetchPage));
    assert.equal(reusableShopifyCollectionWalk("carraig-donn", "dresses-jumpsuits"), null);
  });

  it("acquires currency without ranking and hydrates V1 extraction", async () => {
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const present = router({ html: currencyHtml("EUR") });
    const walked = await acquireShopifyCategory(acquireInput(present.fetchPage));
    assert.equal(walked.json.complete, true);
    assert.equal(walked.storefront.popularity, null);
    assert.equal(walked.storefront.declaredCount, null);
    assert.equal(walked.products.every((product) => product.currency === "EUR"), true);
    assert.equal(present.requested.filter((url) => url === DRESSES).length, 1);
    const diagnostic = shopifyCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: walked });
    assert.equal(diagnostic.popularity?.attempted, false);
    assert.equal(diagnostic.popularity?.terminalReason, "not_provided");
    assert.equal(diagnostic.popularity?.ranking, "rejected");
    assert.equal(diagnostic.popularity?.sortConfirmed, false);
    assert.equal(walked.products.every((product, index) => product.productId === walked.json.products[index]?.productId), true);

    resetShopifyRequestPacing();
    const missing = router({ html: currencyHtml(null) });
    const unknown = await acquireShopifyCategory(acquireInput(missing.fetchPage));
    assert.equal(unknown.json.complete, true);
    assert.equal(unknown.products.every((product) => product.currency == null), true);
    assert.equal(unknown.products.some((product) => product.currency === "EUR"), false);

    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    const v1 = router({ html: currencyHtml("GBP") });
    const enumerated = await shopifyProductionAdapter.enumerateScope({
      scope: { kind: "category", canonicalUrl: DRESSES, categoryKey: "collections/dresses-jumpsuits" },
      registrableDomain: "carraigdonn.com",
      fetchPage: v1.fetchPage,
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set<string>(),
    });
    assert.equal(enumerated.ok, true);
    assert.equal(v1.requested.filter((url) => url === DRESSES).length, 1);
    assert.equal(v1.requested.some((url) => url.includes("sort_by")), false);
    const extracted = await shopifyProductionAdapter.extractFamily({
      familyId: "201",
      productUrl: `${ORIGIN}/products/maeve-midi-dress`,
      registrableDomain: "carraigdonn.com",
      timeoutMs: 1000,
      observedAt: NOW,
      fetchPage: async ({ url }) => {
        throw new Error(`cached collection evidence must not fetch ${url}`);
      },
    });
    assert.equal(extracted.ok, true);
    if (extracted.ok) {
      assert.equal(extracted.value.currency, "GBP");
      assert.equal(extracted.value.productName, "Maeve Midi Dress");
    }
  });

  it("does not invent ranking, popularity, or a best-selling commercial rule", async () => {
    resetShopifyRequestPacing();
    const ranked = router();
    const walked = await acquireShopifyCategory(acquireInput(ranked.fetchPage));
    assert.equal(walked.json.complete, true);
    assert.equal(walked.storefront.complete, false);
    assert.equal(walked.storefront.popularity, null);
    assert.equal(ranked.requested.some((url) => url.includes("sort_by=best-selling")), false);
    const record = weeklyProductFromObserved({
      id: "11111111-1111-4111-8111-111111111111",
      sourceId: "shared-carraig",
      registeredSourceId: "carraig-donn",
      familyId: "201",
      canonicalUrl: `${ORIGIN}/products/maeve-midi-dress`,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(DRESSES)],
      coverageStatus: "complete",
      colorIds: ["Navy"],
      priceAmount: "35.00",
      currency: "EUR",
      variantRows: walked.products[0]?.variantRows ?? [],
      popularity: [
        {
          scopeKey: categoryKeyFromUrl(DRESSES),
          position: 1,
          denominator: 2,
          granularity: "product_card",
          sortValidated: true,
          complete: true,
          acquiredAt: NOW,
          representsUniqueFamilyRank: true,
          representsVerifiedSales: false,
        },
      ],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    }) as WeeklyProductRecord;
    const [reading] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "carraig-donn",
        retailer: "Carraig Donn",
        allowedCategoryKeys: [categoryKeyFromUrl(DRESSES)],
        current: [record],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(reading?.popularity[0]?.rankingRule, undefined);
    assert.equal(reading?.popularity[0]?.state, "unsupported");
    assert.equal(reading?.popularity[0]?.position, null);
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["carraig-donn"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["pamela-scott"], candidates: 0, observedStates: [] }), {
      state: "evaluated",
      candidates: 0,
    });
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["bonobo"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    const pamela = weeklyProductFromObserved({
      id: "22222222-2222-4222-8222-222222222222",
      sourceId: "shared-pamela",
      registeredSourceId: "pamela-scott",
      familyId: "101",
      canonicalUrl: `${PAMELA_ORIGIN}/products/annette-wrap-midi-dress`,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(PAMELA_DRESSES)],
      coverageStatus: "complete",
      colorIds: ["Wine"],
      priceAmount: "69.99",
      currency: "EUR",
      variantRows: [],
      popularity: [
        {
          scopeKey: categoryKeyFromUrl(PAMELA_DRESSES),
          position: 1,
          denominator: 2,
          granularity: "product_card",
          sortValidated: true,
          complete: true,
          acquiredAt: NOW,
          representsUniqueFamilyRank: true,
          representsVerifiedSales: false,
        },
      ],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    }) as WeeklyProductRecord;
    const [pamelaReading] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "pamela-scott",
        retailer: "Pamela Scott",
        allowedCategoryKeys: [categoryKeyFromUrl(PAMELA_DRESSES)],
        current: [pamela],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(pamelaReading?.popularity[0]?.rankingRule, "best-selling");
    assert.equal(pamelaReading?.popularity[0]?.state, "reported");
    assert.equal(pamelaReading?.popularity[0]?.position, 1);
    const acquisition = readFileSync(new URL("../../services/monitor/shopifyAcquisition.ts", import.meta.url), "utf8");
    const projection = readFileSync(new URL("../../services/monitor/wsi/commercialProjection.ts", import.meta.url), "utf8");
    const score = readFileSync(new URL("../../services/monitor/bestsellerScoreContract.ts", import.meta.url), "utf8");
    assert.equal(acquisition.includes("klevu"), false);
    assert.equal(projection.includes("label-Bestseller"), false);
    assert.equal(score.includes("label-Bestseller"), false);
    assert.equal(score.includes("WSI V2"), false);
  });

  it("preserves Pamela Scott configuration, handles, Color mapping, and ranking defaults", () => {
    assert.equal(shopifyConfigFor("pamela-scott")?.colorOptionName, "Color");
    assert.equal(shopifyConfigFor("pamela-scott")?.sizeOptionName, "Size");
    assert.equal(shopifyCollectionCountAuthority(PAMELA_SCOTT_SHOPIFY), "declared_count");
    assert.equal(shopifyRankingAcquisition(PAMELA_SCOTT_SHOPIFY), "best_selling");
    assert.equal(PAMELA_SCOTT_COLLECTION_HANDLES.length, 20);
    assert.equal(PAMELA_SCOTT_SHOPIFY.collectionHandles.includes("dresses-jumpsuits"), false);
    assert.equal(isMonitorCategoryUrl("pamela-scott", PAMELA_DRESSES), true);
    const labels = readFileSync(new URL("../../lib/monitor/categoryLabel.ts", import.meta.url), "utf8");
    assert.equal(labels.includes("dresses-jumpsuits"), false);
    assert.equal(labels.includes("womens-blazers"), false);
  });
});
