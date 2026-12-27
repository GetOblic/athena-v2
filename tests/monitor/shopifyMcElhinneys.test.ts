/**
 * M7.2B-C McElhinneys Shopify source configuration.
 * Deterministic fixtures only. Live reconnaissance counts are not constants.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { presentCategoryLabel } from "../../lib/monitor/categoryLabel";
import { summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import { shopifyProductionAdapter } from "../../services/monitor/shopifyAdapter";
import {
  CARRAIG_DONN_SHOPIFY,
  MCELHINNEYS_COLLECTION_HANDLES,
  MCELHINNEYS_SHOPIFY,
  PAMELA_SCOTT_SHOPIFY,
  shopifyCollectionCountAuthority,
  shopifyConfigFor,
  shopifyConfigForDomain,
  shopifyRankingAcquisition,
} from "../../services/monitor/shopifyConfig";
import { normalizeShopifyProduct } from "../../services/monitor/shopifyProduct";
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
const ORIGIN = "https://www.mcelhinneys.com";
const JUMPSUITS = `${ORIGIN}/collections/womens-jumpsuits`;
const DRESSES = `${ORIGIN}/collections/womens-dresses`;

const JUMPSUIT = {
  id: 301,
  handle: "belted-jumpsuit",
  title: "Belted Jumpsuit",
  vendor: "McElhinneys",
  tags: [],
  options: [{ name: "Size" }, { name: "Colour" }],
  image: { src: "https://cdn.shopify.com/s/files/belted-jumpsuit.jpg" },
  variants: [
    {
      id: 3001,
      sku: "SKU-3001",
      option1: "10",
      option2: "Navy",
      option3: null,
      available: true,
      price: "89.00",
      compare_at_price: "0.00",
    },
    {
      id: 3002,
      sku: "SKU-3002",
      option1: "12",
      option2: "Navy",
      option3: null,
      available: false,
      price: "89.00",
      compare_at_price: "119.00",
    },
  ],
};

describe("McElhinneys Shopify source", () => {
  it("registers identity, Colour and Size, diagnostic coverage, and the approved category inventory", async () => {
    const source = getMonitorSource("mcelhinneys");
    assert.equal(source?.displayName, "McElhinneys");
    assert.equal(source?.adapter, "shopify");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.productionAccess, "feasible");
    assert.equal(source?.registrableDomain, "mcelhinneys.com");
    assert.equal(productionAdapterFor("mcelhinneys")?.id, "shopify");
    assert.equal(shopifyProductionAdapter.recognizes("mcelhinneys"), true);
    assert.equal(solusquareProductionAdapter.recognizes("mcelhinneys"), false);
    assert.equal(sfraProductionAdapter.recognizes("mcelhinneys"), false);
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "mcelhinneys");
    assert.equal(identity.platform, "shopify");
    assert.equal(getIntelligenceSource("mcelhinneys")?.displayName, "McElhinneys");
    assert.equal(shopifyConfigFor("mcelhinneys")?.colorOptionName, "Colour");
    assert.equal(shopifyConfigFor("mcelhinneys")?.sizeOptionName, "Size");
    assert.equal(shopifyConfigFor("mcelhinneys")?.familyIdentity, "shopify_product_id");
    assert.equal(shopifyConfigForDomain("mcelhinneys.com")?.sourceId, "mcelhinneys");
    assert.equal(shopifyConfigForDomain("www.mcelhinneys.com")?.sourceId, "mcelhinneys");
    assert.equal(shopifyCollectionCountAuthority(MCELHINNEYS_SHOPIFY), "diagnostic_only");
    assert.equal(shopifyRankingAcquisition(MCELHINNEYS_SHOPIFY), "not_provided");
    assert.deepEqual(
      [...MCELHINNEYS_COLLECTION_HANDLES],
      [
        "womens-dresses",
        "womens-jumpsuits",
        "womens-tops",
        "womens-knitwear",
        "womens-jeans",
        "womens-trousers",
        "womens-skirts",
        "womens-shorts",
        "womens-coats-jackets",
        "womens-blazers",
        "womens-hoodies-sweaters",
        "womens-suits",
      ],
    );
    assert.equal(isMonitorCategoryUrl("mcelhinneys", DRESSES), true);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", JUMPSUITS), true);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/womens-suits`), true);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/womens-clothing`), false);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/boutique-dresses`), false);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/brands-joseph-ribkoff`), false);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/new-in-womens-clothing`), false);
    assert.equal(isMonitorCategoryUrl("mcelhinneys", `${ORIGIN}/collections/womens-cardigans`), false);
    const fetches: string[] = [];
    const discovered = await shopifyProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "mcelhinneys.com",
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
      assert.equal(discovered.value.categories[0]?.displayName, "Dresses");
      assert.equal(discovered.value.categories[0]?.canonicalUrl, DRESSES);
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/womens-jumpsuits"))?.displayName, "Jumpsuits");
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/womens-hoodies-sweaters"))?.displayName, "Hoodies & Sweatshirts");
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/womens-suits"))?.displayName, "Skirt & Trouser Suits");
      assert.equal(
        discovered.value.categories.some((category) => /Women's Clothing/.test(category.displayName)),
        false,
      );
    }
    assert.equal(presentCategoryLabel("womens-dresses"), "Dresses");
    assert.equal(presentCategoryLabel(`${ORIGIN}/collections/womens-jumpsuits`), "Jumpsuits");
    assert.equal(presentCategoryLabel("womens-hoodies-sweaters"), "Hoodies & Sweatshirts");
    assert.equal(presentCategoryLabel("womens-suits"), "Skirt & Trouser Suits");
    assert.equal(presentCategoryLabel("womens-blazers"), "Blazers");
    assert.equal(presentCategoryLabel("womens-coats-jackets"), "Coats & Jackets");
    assert.equal(sourceCapability({ registeredSourceId: "mcelhinneys", capabilityId: "family_identity" })?.availability, "NOT_TESTED");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("mcelhinneys"), false);
    assert.equal(
      weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,mcelhinneys" }).enabled,
      false,
    );
  });

  it("normalizes Colour and Size from McElhinneys option names and keeps separate product identities", () => {
    const navy = normalizeShopifyProduct(JUMPSUIT, MCELHINNEYS_SHOPIFY);
    const colorNamed = normalizeShopifyProduct(JUMPSUIT, { ...MCELHINNEYS_SHOPIFY, colorOptionName: "Color" });
    const teal = normalizeShopifyProduct(
      {
        ...JUMPSUIT,
        id: 302,
        handle: "belted-jumpsuit-teal",
        variants: JUMPSUIT.variants.map((variant) => ({ ...variant, id: variant.id + 10, option2: "Teal" })),
      },
      MCELHINNEYS_SHOPIFY,
    );
    assert.equal(colorNamed?.colorIds, null);
    assert.deepEqual(navy?.colorIds, ["Navy"]);
    assert.deepEqual(navy?.sizes, ["10", "12"]);
    assert.equal(navy?.productId, "301");
    assert.equal(navy?.productUrl, `${ORIGIN}/products/belted-jumpsuit`);
    assert.deepEqual(
      navy?.variants.map((variant) => variant.variantId),
      ["3001", "3002"],
    );
    assert.equal(navy?.variants[0]?.priceAmount, "89.00");
    assert.equal(navy?.variants[1]?.compareAtAmount, "119.00");
    assert.equal(navy?.imageUrl, "https://cdn.shopify.com/s/files/belted-jumpsuit.jpg");
    assert.equal(teal?.productId, "302");
    assert.equal(navy?.title, teal?.title);
    assert.notEqual(navy?.productId, teal?.productId);
  });

  it("keeps ranking not provided and reuses the existing unsupported presentation", () => {
    const record = weeklyProductFromObserved({
      id: "33333333-3333-4333-8333-333333333333",
      sourceId: "shared-mcelhinneys",
      registeredSourceId: "mcelhinneys",
      familyId: "301",
      canonicalUrl: `${ORIGIN}/products/belted-jumpsuit`,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(JUMPSUITS)],
      coverageStatus: "complete",
      colorIds: ["Navy"],
      priceAmount: "89.00",
      currency: "EUR",
      variantRows: [],
      popularity: [
        {
          scopeKey: categoryKeyFromUrl(JUMPSUITS),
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
        registeredSourceId: "mcelhinneys",
        retailer: "McElhinneys",
        allowedCategoryKeys: [categoryKeyFromUrl(JUMPSUITS)],
        current: [record],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(reading?.popularity[0]?.rankingRule, undefined);
    assert.equal(reading?.popularity[0]?.state, "unsupported");
    assert.equal(reading?.popularity[0]?.position, null);
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["mcelhinneys"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    assert.equal(getTenantMessages("en").monitor.commercial.popularityNotProvided, "Not provided by retailer");
    assert.equal(shopifyRankingAcquisition(PAMELA_SCOTT_SHOPIFY), "best_selling");
    assert.equal(shopifyCollectionCountAuthority(PAMELA_SCOTT_SHOPIFY), "declared_count");
    assert.equal(shopifyConfigFor("pamela-scott")?.colorOptionName, "Color");
    assert.equal(shopifyRankingAcquisition(CARRAIG_DONN_SHOPIFY), "not_provided");
    assert.equal(shopifyCollectionCountAuthority(CARRAIG_DONN_SHOPIFY), "diagnostic_only");
    assert.equal(shopifyConfigFor("carraig-donn")?.colorOptionName, "Colour");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("carraig-donn"), false);
    assert.deepEqual([...WEEKLY_ACQUISITION_SERVER_SOURCES], ["toscane", "armand-thiery", "pamela-scott"]);
  });
});
