/**
 * M7.4C Dunnes Stores VTEX source configuration.
 * Deterministic fixtures derived from accepted M7.4A reconnaissance.
 * Live reconnaissance counts are not constants.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { presentCategoryLabel } from "../../lib/monitor/categoryLabel";
import { popularityUnsupportedCopy, summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import {
  bindAcquisitionEconomics,
  classifyAcquisitionUrl,
  createAcquisitionEconomicsLedger,
  instrumentAcquisitionFetch,
} from "../../services/monitor/acquisitionEconomics";
import { canonicalProductLink } from "../../services/monitor/canonicalProductUrl";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { executeMonitorJob } from "../../services/monitor/monitorEngine";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import {
  bindShopifyEvidenceExecution,
  clearShopifyProductEvidence,
  shopifyProductionAdapter,
} from "../../services/monitor/shopifyAdapter";
import { resetShopifyRequestPacing, setShopifyRequestGapOverrideMs } from "../../services/monitor/shopifyAcquisition";
import { PAMELA_SCOTT_SHOPIFY } from "../../services/monitor/shopifyConfig";
import { solusquareProductionAdapter } from "../../services/monitor/solusquareAdapter";
import {
  bindVtexEvidenceExecution,
  clearVtexProductEvidence,
  vtexProductionAdapter,
} from "../../services/monitor/vtexAdapter";
import {
  acquireVtexCategory,
  parseVtexCategoryIdentity,
  resetVtexRequestPacing,
  setVtexRequestGapOverrideMs,
  vtexCoverageDiagnostic,
  walkVtexCategorySearch,
} from "../../services/monitor/vtexAcquisition";
import {
  DUNNES_STORES_CATEGORIES,
  DUNNES_STORES_VTEX,
  vtexConfigFor,
  vtexConfigForDomain,
  vtexRankingAcquisition,
  vtexRankingPresentation,
} from "../../services/monitor/vtexConfig";
import { normalizeVtexProduct, vtexNumericPrice } from "../../services/monitor/vtexProduct";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { sourceCapability } from "../../services/monitor/wsi/sourceCapabilities";
import {
  WEEKLY_ACQUISITION_SERVER_SOURCES,
  weeklyAcquisitionGate,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { weeklyProductFromObserved, type WeeklyProductRecord } from "../../services/monitor/wsi/weeklyIndicator";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { createClock, createFoundation, ORG_A } from "./helpers";

const NOW = "2026-12-27T12:00:00.000Z";
const ORIGIN = "https://www.dunnesstores.com";
const DRESSES = `${ORIGIN}/women/clothing/dresses`;
const TOPS = `${ORIGIN}/women/clothing/tops-t-shirts-and-vests/tops`;
const ROOT = process.cwd();

type SellerInput = {
  sellerId?: string;
  sellerDefault?: boolean;
  price?: number | null;
  listPrice?: number | null;
  available?: boolean | null;
  offer?: Record<string, unknown> | null;
};

function seller(input: SellerInput = {}) {
  if (input.offer === null) {
    return {
      sellerId: input.sellerId ?? "1",
      sellerName: "Dunnes Stores - UK&I",
      sellerDefault: input.sellerDefault ?? true,
    };
  }
  return {
    sellerId: input.sellerId ?? "1",
    sellerName: "Dunnes Stores - UK&I",
    sellerDefault: input.sellerDefault ?? true,
    commertialOffer: input.offer ?? {
      Price: input.price === undefined ? 30 : input.price,
      ListPrice: input.listPrice === undefined ? 30 : input.listPrice,
      IsAvailable: input.available === undefined ? true : input.available,
      AvailableQuantity: 100,
    },
  };
}

function sku(input: {
  itemId: string;
  colour?: string[] | string;
  size?: string[] | string;
  sellers?: unknown[];
  available?: boolean | null;
  price?: number;
  listPrice?: number;
}) {
  return {
    itemId: input.itemId,
    colour: input.colour ?? ["Black"],
    Size: input.size ?? ["10"],
    images: [{ imageUrl: `https://dunnesstores.vteximg.com.br/arquivos/ids/${input.itemId}.jpg` }],
    sellers: input.sellers ?? [seller({ available: input.available, price: input.price, listPrice: input.listPrice })],
    Videos: [],
  };
}

function vtexProduct(input: {
  productId: string;
  name?: string;
  slug?: string;
  colours?: string[];
  items?: unknown[];
  extra?: Record<string, unknown>;
}) {
  const slug = input.slug ?? `dress-${input.productId}`;
  return {
    productId: input.productId,
    productName: input.name ?? `Dress ${input.productId}`,
    link: `${ORIGIN}/${slug}/p`,
    linkText: slug,
    brand: "Dunnes Stores",
    Colours: input.colours ?? ["Black"],
    "Style code": ["3821874"],
    items: input.items ?? [sku({ itemId: `${input.productId}1` })],
    ...input.extra,
  };
}

const SATIN = vtexProduct({
  productId: "41614",
  name: "Soft Knit Satin Layered Mini Dress",
  slug: "soft-knit-satin-layered-mini-dress-3821874",
  items: [
    sku({ itemId: "301266", colour: ["Black"], size: ["10"], available: true, price: 30, listPrice: 30 }),
    sku({ itemId: "301267", colour: ["Black"], size: ["12"], available: false, price: 30, listPrice: 30 }),
  ],
});

const PRINT = vtexProduct({
  productId: "30988",
  name: "Joanne Hynes Linen Blend Print Oversized Dress",
  slug: "joanne-hynes-linen-blend-print-oversized-dress-2910874",
  colours: ["Print"],
  items: [
    sku({ itemId: "224442", colour: ["Multi"], size: ["10"], available: false, price: 75, listPrice: 150 }),
    sku({ itemId: "224451", colour: ["Multi"], size: ["18"], available: true, price: 75, listPrice: 150 }),
  ],
});

const UNAVAILABLE = vtexProduct({
  productId: "30587",
  name: "Joanne Hynes Vacation Scarf Print Dress",
  slug: "joanne-hynes-vacation-scarf-print-dress-30587",
  colours: ["Print"],
  items: [
    sku({ itemId: "305871", colour: ["Multi"], size: ["10"], available: false, price: 45, listPrice: 45 }),
    sku({ itemId: "305872", colour: ["Multi"], size: ["12"], available: false, price: 45, listPrice: 45 }),
  ],
});

function facetLink(path: string): string {
  const segments = path.split("/").filter(Boolean);
  return `${path}?map=${segments.map(() => "c").join(",")}`;
}

function facetsBody(
  categoryId: string,
  quantity: number,
  name = "Dresses",
  path = "/women/clothing/dresses",
) {
  return JSON.stringify({
    CategoriesTrees: [
      {
        Id: 1,
        Name: "Women",
        Quantity: quantity,
        Link: facetLink("/women"),
        LinkEncoded: facetLink("/women"),
        Children: [
          {
            Id: 2,
            Name: "Clothing",
            Quantity: quantity,
            Link: facetLink("/women/clothing"),
            LinkEncoded: facetLink("/women/clothing"),
            Children: [
              {
                Id: Number(categoryId),
                Name: name,
                Quantity: quantity,
                Link: facetLink(path),
                LinkEncoded: facetLink(path),
                Children: [],
              },
            ],
          },
        ],
      },
    ],
  });
}

function parentFacetsBody(input: {
  categoryId: string;
  path: string;
  name: string;
  quantity: number;
  children: Array<{ id: string; name: string; path: string; quantity: number }>;
  siblings?: Array<{ id: string; name: string; path: string; quantity: number }>;
}) {
  return JSON.stringify({
    CategoriesTrees: [
      {
        Id: 1,
        Name: "Women",
        Quantity: input.quantity,
        Link: facetLink("/women"),
        Children: [
          {
            Id: 2,
            Name: "Clothing",
            Quantity: input.quantity,
            Link: facetLink("/women/clothing"),
            Children: [
              {
                Id: Number(input.categoryId),
                Name: input.name,
                Quantity: input.quantity,
                Link: facetLink(input.path),
                Children: input.children.map((child) => ({
                  Id: Number(child.id),
                  Name: child.name,
                  Quantity: child.quantity,
                  Link: facetLink(child.path),
                  Children: [],
                })),
              },
              ...(input.siblings ?? []).map((sibling) => ({
                Id: Number(sibling.id),
                Name: sibling.name,
                Quantity: sibling.quantity,
                Link: facetLink(sibling.path),
                Children: [],
              })),
            ],
          },
        ],
      },
    ],
  });
}

function nestedFacetsBody(input: {
  parentId: string;
  parentName: string;
  parentPath: string;
  categoryId: string;
  name: string;
  path: string;
  quantity: number;
}) {
  return JSON.stringify({
    CategoriesTrees: [
      {
        Id: 1,
        Name: "Women",
        Quantity: input.quantity,
        Link: facetLink("/women"),
        Children: [
          {
            Id: 2,
            Name: "Clothing",
            Quantity: input.quantity,
            Link: facetLink("/women/clothing"),
            Children: [
              {
                Id: Number(input.parentId),
                Name: input.parentName,
                Quantity: input.quantity,
                Link: facetLink(input.parentPath),
                Children: [
                  {
                    Id: Number(input.categoryId),
                    Name: input.name,
                    Quantity: input.quantity,
                    Link: facetLink(input.path),
                    Children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
}

function segmentsBody(currency = "EUR") {
  return JSON.stringify({
    currencyCode: currency,
    countryCode: "IRL",
    cultureInfo: "en-IE",
  });
}

function listingUrl(path: string, from: number, to: number) {
  return `${ORIGIN}/api/catalog_system/pub/products/search${path}?_from=${from}&_to=${to}`;
}

function catalogFetch(input: {
  pages: Record<string, { status?: number; body: string; errorCode?: string }>;
  urls?: string[];
  facetsQuantity?: number;
  categoryId?: string;
  facetsPath?: string;
  facetsBodyText?: string;
}): MonitorPageFetch {
  return async ({ url }) => {
    input.urls?.push(url);
    if (url.includes("/api/catalog_system/pub/facets/search")) {
      const path = input.facetsPath ?? "/women/clothing/dresses";
      if (!url.includes(path)) {
        return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
      }
      return {
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText:
          input.facetsBodyText ??
          facetsBody(input.categoryId ?? "84", input.facetsQuantity ?? 2, "Dresses", path),
      };
    }
    if (url.endsWith("/api/segments")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: segmentsBody() };
    }
    const page = input.pages[url];
    if (!page) return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    if (page.errorCode) {
      return { ok: false, finalUrl: url, status: page.status ?? 0, bodyText: null, errorCode: page.errorCode };
    }
    const status = page.status ?? 200;
    return { ok: status === 200 || status === 206, finalUrl: url, status, bodyText: page.body };
  };
}

function resetVtex() {
  resetVtexRequestPacing();
  clearVtexProductEvidence();
  setVtexRequestGapOverrideMs(0);
}

describe("Dunnes Stores VTEX source", () => {
  it("registers the VTEX source, approved categories, and unsupported ranking presentation", async () => {
    const source = getMonitorSource("dunnes-stores");
    assert.equal(source?.displayName, "Dunnes Stores");
    assert.equal(source?.adapter, "vtex");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.registrableDomain, "dunnesstores.com");
    assert.equal(productionAdapterFor("dunnes-stores")?.id, "vtex");
    assert.equal(vtexProductionAdapter.recognizes("dunnes-stores"), true);
    assert.equal(shopifyProductionAdapter.recognizes("dunnes-stores"), false);
    assert.equal(solusquareProductionAdapter.recognizes("dunnes-stores"), false);
    assert.equal(sfraProductionAdapter.recognizes("dunnes-stores"), false);
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "dunnes-stores");
    assert.equal(identity.platform, "vtex");
    assert.equal(identity.adapterId, "vtex");
    assert.equal(getIntelligenceSource("dunnes-stores")?.displayName, "Dunnes Stores");
    assert.equal(vtexConfigFor("dunnes-stores")?.vtexAccount, "dunnesstores");
    assert.equal(vtexConfigFor("dunnes-stores")?.familyIdentity, "vtex_product_id");
    assert.equal(vtexConfigFor("dunnes-stores")?.skuIdentity, "vtex_item_id");
    assert.equal(vtexConfigFor("dunnes-stores")?.expectedSellerId, "1");
    assert.equal(vtexConfigFor("dunnes-stores")?.pageSize, 10);
    assert.equal(vtexConfigForDomain("dunnesstores.com")?.sourceId, "dunnes-stores");
    assert.equal(vtexRankingAcquisition(DUNNES_STORES_VTEX), "not_provided");
    assert.equal(vtexRankingPresentation(DUNNES_STORES_VTEX), "unsupported");
    assert.equal(DUNNES_STORES_CATEGORIES.length, 12);
    assert.deepEqual(
      DUNNES_STORES_CATEGORIES.map((category) => [category.categoryId, category.path, category.label]),
      [
        ["84", "/women/clothing/dresses", "Dresses"],
        ["36", "/women/clothing/tops-t-shirts-and-vests/tops", "Tops"],
        ["135", "/women/clothing/blouses-and-shirts", "Blouses & Shirts"],
        ["137", "/women/clothing/jumpers-and-cardigans", "Jumpers & Cardigans"],
        ["132", "/women/clothing/jeans", "Jeans"],
        ["37", "/women/clothing/trousers", "Trousers"],
        ["131", "/women/clothing/skirts", "Skirts"],
        ["64", "/women/clothing/crop-trousers-and-shorts/shorts", "Shorts"],
        ["38", "/women/clothing/coats-and-jackets", "Coats & Jackets"],
        ["129", "/women/clothing/blazers", "Blazers"],
        ["66", "/women/clothing/fleece-hoodies-and-sweatshirts", "Fleece, Hoodies & Sweatshirts"],
        ["61", "/women/clothing/joggers-and-leggings", "Joggers & Leggings"],
      ],
    );
    for (const category of DUNNES_STORES_CATEGORIES) {
      assert.equal(isMonitorCategoryUrl("dunnes-stores", `${ORIGIN}${category.path}`), true);
    }
    assert.equal(isMonitorCategoryUrl("dunnes-stores", `${ORIGIN}/women/clothing`), false);
    assert.equal(isMonitorCategoryUrl("dunnes-stores", `${ORIGIN}/women/clothing/sale`), false);
    assert.equal(isMonitorCategoryUrl("dunnes-stores", `${ORIGIN}/grocery`), false);
    assert.equal(isMonitorCategoryUrl("dunnes-stores", `${ORIGIN}/women/clothing/dresses?map=c`), false);
    assert.equal(isMonitorCategoryUrl("dunnes-stores", TOPS), true);
    const discovered = await vtexProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "dunnesstores.com",
      fetchPage: async () => {
        throw new Error("discovery must not fetch");
      },
      timeoutMs: 1000,
    });
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      assert.equal(discovered.value.complete, true);
      assert.equal(discovered.value.categories.length, 12);
      assert.equal(discovered.value.categories[0]?.canonicalUrl, DRESSES);
      assert.equal(discovered.value.categories[0]?.displayName, "Dresses");
    }
    assert.equal(presentCategoryLabel(DRESSES), "Dresses");
    assert.equal(canonicalProductLink("dunnes-stores", SATIN.link).state, "product");
    assert.equal(canonicalProductLink("dunnes-stores", DRESSES).state, "rejected");
    assert.equal(sourceCapability({ registeredSourceId: "dunnes-stores", capabilityId: "family_identity" })?.availability, "NOT_TESTED");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("dunnes-stores"), false);
    assert.equal(
      weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,dunnes-stores" }).enabled,
      false,
    );
    assert.equal(classifyAcquisitionUrl(listingUrl("/women/clothing/dresses", 0, 9)), "listing");
    assert.equal(
      classifyAcquisitionUrl(`${ORIGIN}/api/catalog_system/pub/facets/search/women/clothing/dresses?map=c,c,c`),
      "collection_metadata",
    );
    assert.equal(classifyAcquisitionUrl(`${ORIGIN}/api/segments`), "collection_metadata");
  });

  it("normalizes productId, itemId, SKU colour, Size, numeric prices, and EUR markdown", () => {
    assert.equal(vtexNumericPrice(30), "30");
    assert.equal(vtexNumericPrice(75.5), "75.5");
    assert.equal(vtexNumericPrice(75.55), "75.55");
    assert.equal(vtexNumericPrice(75.555), null);
    const satin = normalizeVtexProduct(SATIN, DUNNES_STORES_VTEX);
    const print = normalizeVtexProduct(PRINT, DUNNES_STORES_VTEX);
    const unavailable = normalizeVtexProduct(UNAVAILABLE, DUNNES_STORES_VTEX);
    assert.equal(satin?.productId, "41614");
    assert.equal(satin?.productUrl, SATIN.link);
    assert.deepEqual(satin?.colorIds, ["Black"]);
    assert.deepEqual(satin?.sizes, ["10", "12"]);
    assert.equal(satin?.sharedPriceAmount, "30");
    assert.equal(satin?.skus[0]?.itemId, "301266");
    assert.equal(satin?.skus[0]?.available, true);
    assert.equal(satin?.skus[1]?.available, false);
    assert.equal(satin?.variantRows[0]?.optionId, "301266");
    assert.equal(print?.sharedPriceAmount, "75");
    assert.equal(print?.sharedCompareAtAmount, "150");
    assert.deepEqual(print?.colorIds, ["Multi"]);
    assert.deepEqual(print?.unknownAttributes.Colours, ["Print"]);
    assert.equal(unavailable?.productId, "30587");
    assert.equal(unavailable?.skus.every((item) => item.available === false), true);
    assert.equal(unavailable?.sharedPriceAmount, "45");
    const unknownAvailability = normalizeVtexProduct(
      vtexProduct({
        productId: "50001",
        items: [sku({ itemId: "500011", available: null, sellers: [seller({ offer: { Price: 20, ListPrice: 20 } })] })],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(unknownAvailability?.skus[0]?.available, null);
    const conflictingPrices = normalizeVtexProduct(
      vtexProduct({
        productId: "50002",
        items: [
          sku({ itemId: "500021", price: 30 }),
          sku({ itemId: "500022", price: 40 }),
        ],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(conflictingPrices?.sharedPriceAmount, null);
  });

  it("keeps explicit seller authority and does not fall back", () => {
    const missing = normalizeVtexProduct(
      vtexProduct({
        productId: "60001",
        items: [sku({ itemId: "600011", sellers: [seller({ sellerId: "9", price: 12, available: true })] })],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(missing?.skus[0]?.priceAmount, null);
    assert.equal(missing?.skus[0]?.available, null);
    assert.equal(missing?.skus[0]?.sellerId, null);

    const duplicated = normalizeVtexProduct(
      vtexProduct({
        productId: "60002",
        items: [
          sku({
            itemId: "600021",
            sellers: [
              seller({ sellerId: "1", price: 12, available: true }),
              seller({ sellerId: "1", sellerDefault: false, price: 99, available: false }),
            ],
          }),
        ],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(duplicated?.skus[0]?.priceAmount, null);
    assert.equal(duplicated?.skus[0]?.available, null);

    const matched = normalizeVtexProduct(
      vtexProduct({
        productId: "60003",
        items: [
          sku({
            itemId: "600031",
            sellers: [
              seller({ sellerId: "9", sellerDefault: true, price: 99, available: false }),
              seller({ sellerId: "1", sellerDefault: false, price: 18, available: true }),
            ],
          }),
        ],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(matched?.skus[0]?.sellerId, "1");
    assert.equal(matched?.skus[0]?.priceAmount, "18");
    assert.equal(matched?.skus[0]?.available, true);

    const malformedOffer = normalizeVtexProduct(
      vtexProduct({
        productId: "60004",
        items: [sku({ itemId: "600041", sellers: [seller({ offer: null })] })],
      }),
      DUNNES_STORES_VTEX,
    );
    assert.equal(malformedOffer?.skus[0]?.priceAmount, null);
    assert.equal(malformedOffer?.skus[0]?.available, null);

    const unconfigured = normalizeVtexProduct(
      vtexProduct({
        productId: "60005",
        items: [
          sku({
            itemId: "600051",
            sellers: [
              seller({ sellerId: "4", sellerDefault: false, price: 11, available: false }),
              seller({ sellerId: "8", sellerDefault: true, price: 22, available: true }),
            ],
          }),
        ],
      }),
      { ...DUNNES_STORES_VTEX, expectedSellerId: undefined },
    );
    assert.equal(unconfigured?.skus[0]?.sellerId, "8");
    assert.equal(unconfigured?.skus[0]?.priceAmount, "22");
    assert.equal(unconfigured?.skus[0]?.available, true);
  });

  it("confirms configured leaf, parent, and nested category identity from the matched tree node", () => {
    const leaf = parseVtexCategoryIdentity(facetsBody("84", 43), "84", "/women/clothing/dresses");
    assert.deepEqual(leaf, { categoryId: "84", path: "/women/clothing/dresses", quantity: 43 });

    const nested = parseVtexCategoryIdentity(
      nestedFacetsBody({
        parentId: "20",
        parentName: "Tops, T-shirts and Vests",
        parentPath: "/women/clothing/tops-t-shirts-and-vests",
        categoryId: "36",
        name: "Tops",
        path: "/women/clothing/tops-t-shirts-and-vests/tops",
        quantity: 181,
      }),
      "36",
      "/women/clothing/tops-t-shirts-and-vests/tops",
    );
    assert.deepEqual(nested, {
      categoryId: "36",
      path: "/women/clothing/tops-t-shirts-and-vests/tops",
      quantity: 181,
    });

    const parentBody = parentFacetsBody({
      categoryId: "135",
      path: "/women/clothing/blouses-and-shirts",
      name: "Blouses and Shirts",
      quantity: 84,
      children: [
        { id: "136", name: "Blouses", path: "/women/clothing/blouses-and-shirts/blouses", quantity: 47 },
        { id: "318", name: "Tops", path: "/women/clothing/blouses-and-shirts/tops", quantity: 21 },
        { id: "359", name: "Shirts", path: "/women/clothing/blouses-and-shirts/shirts", quantity: 10 },
      ],
      siblings: [{ id: "137", name: "Jumpers and Cardigans", path: "/women/clothing/jumpers-and-cardigans", quantity: 3 }],
    });
    const parent = parseVtexCategoryIdentity(parentBody, "135", "/women/clothing/blouses-and-shirts");
    assert.deepEqual(parent, {
      categoryId: "135",
      path: "/women/clothing/blouses-and-shirts",
      quantity: 84,
    });
    assert.notEqual(parent?.quantity, 47 + 21 + 10);

    assert.equal(parseVtexCategoryIdentity(facetsBody("84", 43), "99", "/women/clothing/dresses"), null);
    assert.equal(parseVtexCategoryIdentity(parentBody, "36", "/women/clothing/blouses-and-shirts"), null);
    assert.equal(parseVtexCategoryIdentity(parentBody, "135", "/women/clothing/dresses"), null);
    assert.equal(parseVtexCategoryIdentity(parentBody, "136", "/women/clothing/blouses-and-shirts"), null);
    assert.equal(parseVtexCategoryIdentity(parentBody, "2", "/women/clothing/blouses-and-shirts"), null);
    assert.equal(
      parseVtexCategoryIdentity(parentBody, "137", "/women/clothing/blouses-and-shirts"),
      null,
    );

    const unrelated = parseVtexCategoryIdentity(
      JSON.stringify({
        CategoriesTrees: [
          {
            Id: 1,
            Name: "Women",
            Quantity: 181,
            Link: facetLink("/women"),
            Children: [
              {
                Id: 2,
                Name: "Clothing",
                Quantity: 181,
                Link: facetLink("/women/clothing"),
                Children: [
                  {
                    Id: 135,
                    Name: "Blouses and Shirts",
                    Quantity: 24,
                    Link: facetLink("/women/clothing/blouses-and-shirts"),
                    Children: [
                      {
                        Id: 318,
                        Name: "Tops",
                        Quantity: 18,
                        Link: facetLink("/women/clothing/blouses-and-shirts/tops"),
                        Children: [],
                      },
                    ],
                  },
                  {
                    Id: 20,
                    Name: "Tops, T-shirts and Vests",
                    Quantity: 181,
                    Link: facetLink("/women/clothing/tops-t-shirts-and-vests"),
                    Children: [
                      {
                        Id: 36,
                        Name: "Tops",
                        Quantity: 181,
                        Link: facetLink("/women/clothing/tops-t-shirts-and-vests/tops"),
                        Children: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
      "36",
      "/women/clothing/tops-t-shirts-and-vests/tops",
    );
    assert.equal(unrelated?.categoryId, "36");
    assert.equal(unrelated?.quantity, 181);

    const duplicateId = JSON.parse(parentBody) as {
      CategoriesTrees: Array<{ Children: Array<{ Children: Array<Record<string, unknown>> }> }>;
    };
    duplicateId.CategoriesTrees[0]!.Children[0]!.Children.push({
      Id: 135,
      Name: "Blouses and Shirts copy",
      Quantity: 84,
      Link: facetLink("/women/clothing/other-blouses"),
      Children: [],
    });
    assert.equal(
      parseVtexCategoryIdentity(JSON.stringify(duplicateId), "135", "/women/clothing/blouses-and-shirts"),
      null,
    );

    const conflictingPath = JSON.parse(parentBody) as {
      CategoriesTrees: Array<{ Children: Array<{ Children: Array<{ Link: string }> }> }>;
    };
    conflictingPath.CategoriesTrees[0]!.Children[0]!.Children[0]!.Link = facetLink("/women/clothing/dresses");
    assert.equal(
      parseVtexCategoryIdentity(JSON.stringify(conflictingPath), "135", "/women/clothing/blouses-and-shirts"),
      null,
    );

    const splitEvidence = JSON.parse(parentBody) as {
      CategoriesTrees: Array<{ Children: Array<{ Children: Array<Record<string, unknown>> }> }>;
    };
    splitEvidence.CategoriesTrees[0]!.Children[0]!.Children[0]!.Id = 999;
    splitEvidence.CategoriesTrees[0]!.Children[0]!.Children.push({
      Id: 135,
      Name: "Unrelated",
      Quantity: 1,
      Link: facetLink("/women/clothing/unrelated"),
      Children: [],
    });
    assert.equal(
      parseVtexCategoryIdentity(JSON.stringify(splitEvidence), "135", "/women/clothing/blouses-and-shirts"),
      null,
    );
  });

  it("walks a configured parent category after identity confirmation", async () => {
    resetVtex();
    const walked = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        facetsPath: "/women/clothing/blouses-and-shirts",
        facetsBodyText: parentFacetsBody({
          categoryId: "135",
          path: "/women/clothing/blouses-and-shirts",
          name: "Blouses and Shirts",
          quantity: 84,
          children: [
            { id: "136", name: "Blouses", path: "/women/clothing/blouses-and-shirts/blouses", quantity: 47 },
            { id: "318", name: "Tops", path: "/women/clothing/blouses-and-shirts/tops", quantity: 21 },
            { id: "359", name: "Shirts", path: "/women/clothing/blouses-and-shirts/shirts", quantity: 10 },
          ],
        }),
        pages: {
          [listingUrl("/women/clothing/blouses-and-shirts", 0, 9)]: { body: JSON.stringify([SATIN]) },
          [listingUrl("/women/clothing/blouses-and-shirts", 10, 19)]: { body: "[]" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/blouses-and-shirts",
      timeoutMs: 1000,
    });
    assert.equal(walked.complete, true);
    assert.equal(walked.identity?.categoryId, "135");
    assert.equal(walked.identity?.quantity, 84);
    assert.equal(walked.products.length, 1);
    resetVtex();
  });

  it("accepts HTTP 200 and 206, walks inclusive windows, and completes on an empty successor", async () => {
    resetVtex();
    const urls: string[] = [];
    const fetchPage = catalogFetch({
      urls,
      facetsQuantity: 13,
      pages: {
        [listingUrl("/women/clothing/dresses", 0, 9)]: {
          status: 206,
          body: JSON.stringify([
            SATIN,
            PRINT,
            ...Array.from({ length: 8 }, (_, index) => vtexProduct({ productId: String(41000 + index) })),
          ]),
        },
        [listingUrl("/women/clothing/dresses", 10, 19)]: { status: 200, body: JSON.stringify([UNAVAILABLE]) },
        [listingUrl("/women/clothing/dresses", 20, 29)]: { status: 206, body: "[]" },
      },
    });
    const walked = await walkVtexCategorySearch({
      fetchPage,
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(walked.complete, true);
    assert.equal(walked.completion, "endpoint_exhausted");
    assert.equal(walked.products.length, 11);
    assert.equal(walked.identity?.categoryId, "84");
    assert.equal(walked.identity?.quantity, 13);
    assert.deepEqual(
      urls.filter((url) => url.includes("/products/search")),
      [
        listingUrl("/women/clothing/dresses", 0, 9),
        listingUrl("/women/clothing/dresses", 10, 19),
        listingUrl("/women/clothing/dresses", 20, 29),
      ],
    );
    const acquired = await acquireVtexCategory({
      config: DUNNES_STORES_VTEX,
      categoryUrl: DRESSES,
      fetchPage,
      timeoutMs: 1000,
      requestGapMs: 0,
      sleep: async () => undefined,
    });
    assert.equal(acquired.currency, "EUR");
    assert.equal(acquired.products[0]?.currency, "EUR");
    const diagnostic = vtexCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: acquired });
    assert.equal(diagnostic.completion?.clause, "endpoint_exhausted");
    assert.equal(diagnostic.completion?.termination, "endpoint_exhausted");
    assert.equal(diagnostic.reason, "natural_end");
    assert.equal(diagnostic.popularity?.attempted, false);
    assert.equal(diagnostic.popularity?.terminalReason, "not_provided");
    assert.equal(diagnostic.popularity?.ranking, "rejected");
    resetVtex();
  });

  it("fails closed on duplicates, repeated pages, malformed products, size failures, and cancellation", async () => {
    resetVtex();
    const duplicate = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { body: JSON.stringify([SATIN, SATIN]) },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(duplicate.complete, false);
    assert.equal(duplicate.errorCode, "REPEATED_PAGE");

    const repeated = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: {
            body: JSON.stringify(Array.from({ length: 10 }, (_, index) => vtexProduct({ productId: String(70000 + index) }))),
          },
          [listingUrl("/women/clothing/dresses", 10, 19)]: {
            body: JSON.stringify(Array.from({ length: 10 }, (_, index) => vtexProduct({ productId: String(70000 + index) }))),
          },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(repeated.complete, false);
    assert.equal(repeated.errorCode, "REPEATED_PAGE");

    const malformed = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: {
            body: JSON.stringify([SATIN, { productName: "Broken" }]),
          },
          [listingUrl("/women/clothing/dresses", 10, 19)]: { body: "[]" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(malformed.complete, false);
    assert.equal(malformed.errorCode, "LISTING_UNREADABLE");
    assert.equal(malformed.products.length, 0);

    const oversized = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { errorCode: "RESPONSE_TOO_LARGE", body: "" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(oversized.complete, false);
    assert.equal(oversized.errorCode, "RESPONSE_TOO_LARGE");

    const aborted = new AbortController();
    aborted.abort();
    const cancelled = await walkVtexCategorySearch({
      fetchPage: catalogFetch({ pages: {} }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
      signal: aborted.signal,
    });
    assert.equal(cancelled.complete, false);
    assert.equal(cancelled.errorCode, "ABORTED");
    resetVtex();
  });

  it("keeps facet quantity diagnostic and refuses a short-page gap or empty occupied category", async () => {
    resetVtex();
    const discrepancy = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        facetsQuantity: 43,
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { body: JSON.stringify([SATIN, PRINT]) },
          [listingUrl("/women/clothing/dresses", 10, 19)]: { body: "[]" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(discrepancy.complete, true);
    assert.equal(discrepancy.identity?.quantity, 43);
    assert.equal(discrepancy.products.length, 2);

    const gap = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { body: JSON.stringify([SATIN]) },
          [listingUrl("/women/clothing/dresses", 10, 19)]: { body: JSON.stringify([PRINT]) },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(gap.complete, false);
    assert.equal(gap.errorCode, "UNEXPLAINED_GAP");

    const emptyOccupied = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        facetsQuantity: 4,
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { body: "[]" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(emptyOccupied.complete, false);
    assert.equal(emptyOccupied.errorCode, "METADATA_DISCREPANCY");

    const empty = await walkVtexCategorySearch({
      fetchPage: catalogFetch({
        facetsQuantity: 0,
        pages: {
          [listingUrl("/women/clothing/dresses", 0, 9)]: { body: "[]" },
          [listingUrl("/women/clothing/dresses", 10, 19)]: { body: "[]" },
        },
      }),
      config: DUNNES_STORES_VTEX,
      path: "/women/clothing/dresses",
      timeoutMs: 1000,
    });
    assert.equal(empty.complete, true);
    assert.equal(empty.products.length, 0);
    resetVtex();
  });

  it("caps diagnostic pagesRead without capping actual listing economics", async () => {
    resetVtex();
    const pages: Record<string, { body: string }> = {};
    for (let page = 0; page < 26; page += 1) {
      const products = Array.from({ length: 10 }, (_, index) =>
        vtexProduct({ productId: String(80000 + page * 10 + index) }),
      );
      pages[listingUrl("/women/clothing/dresses", page * 10, page * 10 + 9)] = { body: JSON.stringify(products) };
    }
    pages[listingUrl("/women/clothing/dresses", 260, 269)] = { body: "[]" };
    const urls: string[] = [];
    const ledger = createAcquisitionEconomicsLedger();
    const fetchPage = instrumentAcquisitionFetch(catalogFetch({ urls, facetsQuantity: 250, pages }), ledger);
    bindAcquisitionEconomics(ledger);
    try {
      const acquired = await acquireVtexCategory({
        config: DUNNES_STORES_VTEX,
        categoryUrl: DRESSES,
        fetchPage,
        timeoutMs: 1000,
        requestGapMs: 0,
        sleep: async () => undefined,
      });
      assert.equal(acquired.json.complete, true);
      assert.equal(acquired.json.pagesRead, 27);
      const diagnostic = vtexCoverageDiagnostic({ categoryUrl: DRESSES, acquisition: acquired });
      assert.equal(diagnostic.pagesRead, 25);
      assert.equal(diagnostic.enumeratedProductLinks, 260);
      const snapshot = ledger.snapshot();
      assert.equal(snapshot.listingRequests, 27);
      assert.ok(snapshot.listingRequests > diagnostic.pagesRead);
    } finally {
      bindAcquisitionEconomics(null);
      resetVtex();
    }
  });

  it("isolates listing evidence by execution and preserves Shopify listing-hydrated behavior", async () => {
    resetVtex();
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
    setShopifyRequestGapOverrideMs(0);
    bindVtexEvidenceExecution("job-a");
    const fetchPage = catalogFetch({
      pages: {
        [listingUrl("/women/clothing/dresses", 0, 9)]: { body: JSON.stringify([SATIN]) },
        [listingUrl("/women/clothing/dresses", 10, 19)]: { body: "[]" },
      },
    });
    const enumerated = await vtexProductionAdapter.enumerateScope({
      scope: { kind: "category", canonicalUrl: DRESSES, categoryKey: "women/clothing/dresses" },
      registrableDomain: "dunnesstores.com",
      fetchPage,
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set<string>(),
    });
    assert.equal(enumerated.ok, true);
    const extracted = await vtexProductionAdapter.extractFamily({
      familyId: "41614",
      productUrl: SATIN.link,
      registrableDomain: "dunnesstores.com",
      fetchPage,
      timeoutMs: 1000,
      observedAt: NOW,
    });
    assert.equal(extracted.ok, true);
    bindVtexEvidenceExecution("job-b");
    const isolated = await vtexProductionAdapter.extractFamily({
      familyId: "41614",
      productUrl: SATIN.link,
      registrableDomain: "dunnesstores.com",
      fetchPage: async () => {
        throw new Error("recovery must not run without stored category URLs");
      },
      timeoutMs: 1000,
      observedAt: NOW,
    });
    assert.equal(isolated.ok, false);

    bindShopifyEvidenceExecution("shopify-job");
    const shopifyFetch: MonitorPageFetch = async ({ url }) => {
      if (url.endsWith("/collections/dresses.json")) {
        return {
          ok: true,
          finalUrl: url,
          status: 200,
          bodyText: JSON.stringify({ collection: { id: 1, handle: "dresses", title: "Dresses", products_count: 1 } }),
        };
      }
      if (url.includes("/products.json")) {
        const page = new URL(url).searchParams.get("page");
        const products =
          page === "1"
            ? [
                {
                  id: 101,
                  handle: "annette-dress",
                  title: "Annette Dress",
                  options: [{ name: "Color" }, { name: "Size" }],
                  image: { src: "https://cdn.shopify.com/s/files/annette.jpg" },
                  variants: [{ id: 1001, option1: "Black", option2: "8", available: true, price: "42.00", compare_at_price: "0.00" }],
                },
              ]
            : [];
        return { ok: true, finalUrl: url, status: 200, bodyText: JSON.stringify({ products }) };
      }
      return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    };
    const shopifyWalk = await shopifyProductionAdapter.enumerateScope({
      scope: {
        kind: "category",
        canonicalUrl: "https://www.pamelascott.com/collections/dresses",
        categoryKey: "collections/dresses",
      },
      registrableDomain: "pamelascott.com",
      fetchPage: shopifyFetch,
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set<string>(),
    });
    assert.equal(shopifyWalk.ok, true);
    if (shopifyWalk.ok) {
      assert.equal(shopifyWalk.value.done, true);
      assert.equal(shopifyWalk.value.families[0]?.familyId, "101");
    }
    assert.equal(PAMELA_SCOTT_SHOPIFY.collectionCountAuthority, "declared_count");
    resetVtex();
    resetShopifyRequestPacing();
    clearShopifyProductEvidence();
  });

  it("runs listing-hydrated VTEX discovery through the shared engine", async () => {
    resetVtex();
    const clock = createClock(NOW);
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const fetchPage = catalogFetch({
      facetsQuantity: 2,
      pages: {
        [listingUrl("/women/clothing/dresses", 0, 9)]: { status: 206, body: JSON.stringify([SATIN, PRINT]) },
        [listingUrl("/women/clothing/dresses", 10, 19)]: { body: "[]" },
      },
    });
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        version: 1,
        name: "Dunnes dresses",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "dunnes-stores",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [DRESSES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 1 },
      },
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    bindVtexEvidenceExecution(claimed!.job.id);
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
    const rows = await foundation.store.listObservations(ORG_A, finished.job.id);
    assert.deepEqual(rows.map((row) => row.familyId).sort(), ["30988", "41614"]);
    assert.equal(rows.find((row) => row.familyId === "30988")?.payload.price.amount, "75");
    assert.equal(rows.find((row) => row.familyId === "30988")?.payload.price.currency, "EUR");
    assert.equal(rows.find((row) => row.familyId === "41614")?.payload.category, "Dresses");
    resetVtex();
  });

  it("presents ranking as unsupported and leaves weekly eligibility disabled", () => {
    const record = weeklyProductFromObserved({
      id: "44444444-4444-4444-8444-444444444444",
      sourceId: "shared-dunnes",
      registeredSourceId: "dunnes-stores",
      familyId: "30988",
      canonicalUrl: PRINT.link,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(DRESSES)],
      coverageStatus: "complete",
      colorIds: ["Multi"],
      priceAmount: "75",
      currency: "EUR",
      variantRows: [],
      popularity: [],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    }) as WeeklyProductRecord;
    const [reading] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "dunnes-stores",
        retailer: "Dunnes Stores",
        allowedCategoryKeys: [categoryKeyFromUrl(DRESSES)],
        current: [record],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(reading?.popularity[0]?.state, "unsupported");
    assert.equal(reading?.popularity[0]?.rankingPresentation, "unsupported");
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["dunnes-stores"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    const commercial = getTenantMessages("en").monitor.commercial;
    assert.equal(popularityUnsupportedCopy(["dunnes-stores"], commercial), "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["iclothing"], commercial), "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["carraig-donn"], commercial), "Not provided by retailer");
    assert.equal(popularityUnsupportedCopy(["mcelhinneys"], commercial), "Not provided by retailer");
  });

  it("prepares an additive identity migration that preserves existing platform rules", () => {
    const previous = readFileSync(join(ROOT, "supabase/migrations/20261211011000_extend_athena_monitor_sources_identity.sql"), "utf8");
    const migration = readFileSync(
      join(ROOT, "supabase/migrations/20261227170000_extend_athena_monitor_sources_identity_vtex.sql"),
      "utf8",
    );
    assert.match(previous, /platform in \('solusquare', 'sfra', 'shopify'\)/);
    assert.match(migration, /platform in \('solusquare', 'sfra', 'shopify', 'vtex'\)/);
    assert.match(migration, /adapter_id = platform/);
    assert.match(migration, /registered_source_id ~ '\^\[a-z0-9-\]\{1,64\}\$'/);
    assert.match(migration, /char_length\(adapter_version\) between 1 and 32/);
    assert.match(migration, /quote_count <> 8/);
    assert.match(migration, /quote_count <> 10/);
    assert.doesNotMatch(migration, /\b(insert into|update |delete from|truncate|grant|revoke)\b/i);
    assert.doesNotMatch(migration, /\bcreate\s+(table|policy|function|role)\b/i);
    assert.match(migration, /Do not apply this file to production from application code/i);
    const names = ["20261211011000_extend_athena_monitor_sources_identity.sql", "20261227170000_extend_athena_monitor_sources_identity_vtex.sql"];
    assert.equal(names[1]! > names[0]!, true);
  });
});
