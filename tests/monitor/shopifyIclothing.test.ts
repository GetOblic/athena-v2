/**
 * M7.3B-C iClothing Shopify source configuration.
 * Deterministic fixtures only. Live reconnaissance counts are not constants.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { presentCategoryLabel } from "../../lib/monitor/categoryLabel";
import { popularityUnsupportedCopy, summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import { shopifyProductionAdapter } from "../../services/monitor/shopifyAdapter";
import {
  CARRAIG_DONN_SHOPIFY,
  ICLOTHING_COLLECTION_HANDLES,
  ICLOTHING_SHOPIFY,
  MCELHINNEYS_SHOPIFY,
  PAMELA_SCOTT_SHOPIFY,
  shopifyCollectionCountAuthority,
  shopifyConfigFor,
  shopifyConfigForDomain,
  shopifyRankingAcquisition,
  shopifyRankingPresentation,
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
const ORIGIN = "https://www.iclothing.com";
const DRESSES = `${ORIGIN}/collections/dresses`;
const JUMPSUITS = `${ORIGIN}/collections/jumpsuits`;

const SIZE_ONLY = {
  id: 401,
  handle: "janet-fit-and-flare-forest",
  title: "Janet Fit and flare mid-length dress in Forest",
  vendor: "iCLOTHING",
  tags: [],
  options: [{ name: "Size" }],
  image: { src: "https://cdn.shopify.com/s/files/janet-forest.jpg" },
  variants: [
    {
      id: 4001,
      sku: "PO657-FOREST-10",
      option1: "10",
      option2: null,
      option3: null,
      available: true,
      price: "89.00",
      compare_at_price: "0.00",
    },
    {
      id: 4002,
      sku: "PO657-FOREST-12",
      option1: "12",
      option2: null,
      option3: null,
      available: false,
      price: "89.00",
      compare_at_price: "119.00",
    },
  ],
};

const UNAVAILABLE = {
  id: 402,
  handle: "polka-dot-midi-dress-navy",
  title: "Polka Dot Midi Dress in Navy",
  vendor: "MARC ANGELO",
  tags: [],
  options: [{ name: "Color" }, { name: "Size" }],
  image: { src: "https://cdn.shopify.com/s/files/polka-dot-navy.jpg" },
  variants: [
    {
      id: 4101,
      sku: "NAVY-10",
      option1: "Navy",
      option2: "10",
      option3: null,
      available: false,
      price: "72.00",
      compare_at_price: "96.00",
    },
    {
      id: 4102,
      sku: "NAVY-12",
      option1: "Navy",
      option2: "12",
      option3: null,
      available: false,
      price: "72.00",
      compare_at_price: "96.00",
    },
  ],
};

describe("iClothing Shopify source", () => {
  it("registers identity, Color and Size, diagnostic coverage, and the approved category inventory", async () => {
    const source = getMonitorSource("iclothing");
    assert.equal(source?.displayName, "iClothing");
    assert.equal(source?.adapter, "shopify");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.productionAccess, "feasible");
    assert.equal(source?.registrableDomain, "iclothing.com");
    assert.equal(productionAdapterFor("iclothing")?.id, "shopify");
    assert.equal(shopifyProductionAdapter.recognizes("iclothing"), true);
    assert.equal(solusquareProductionAdapter.recognizes("iclothing"), false);
    assert.equal(sfraProductionAdapter.recognizes("iclothing"), false);
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "iclothing");
    assert.equal(identity.platform, "shopify");
    assert.equal(getIntelligenceSource("iclothing")?.displayName, "iClothing");
    assert.equal(shopifyConfigFor("iclothing")?.colorOptionName, "Color");
    assert.equal(shopifyConfigFor("iclothing")?.sizeOptionName, "Size");
    assert.equal(shopifyConfigFor("iclothing")?.familyIdentity, "shopify_product_id");
    assert.equal(shopifyConfigForDomain("iclothing.com")?.sourceId, "iclothing");
    assert.equal(shopifyConfigForDomain("www.iclothing.com")?.sourceId, "iclothing");
    assert.equal(shopifyCollectionCountAuthority(ICLOTHING_SHOPIFY), "diagnostic_only");
    assert.equal(shopifyRankingAcquisition(ICLOTHING_SHOPIFY), "not_provided");
    assert.equal(shopifyRankingPresentation(ICLOTHING_SHOPIFY), "unsupported");
    assert.deepEqual(
      [...ICLOTHING_COLLECTION_HANDLES],
      [
        "dresses",
        "jumpsuits",
        "tops",
        "jumpers-cardigans",
        "jeans",
        "trousers",
        "skirts",
        "shorts",
        "coats-jackets",
        "co-ords",
      ],
    );
    assert.equal(isMonitorCategoryUrl("iclothing", DRESSES), true);
    assert.equal(isMonitorCategoryUrl("iclothing", JUMPSUITS), true);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/co-ords`), true);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/clothing`), false);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/new-in`), false);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/sale`), false);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/knitwear`), false);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/midi-dresses`), false);
    assert.equal(isMonitorCategoryUrl("iclothing", `${ORIGIN}/collections/blazers`), false);
    const fetches: string[] = [];
    const discovered = await shopifyProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "iclothing.com",
      timeoutMs: 1000,
      fetchPage: async ({ url }) => {
        fetches.push(url);
        throw new Error("discovery must not fetch");
      },
    });
    assert.equal(fetches.length, 0);
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      assert.equal(discovered.value.categories.length, 10);
      assert.equal(discovered.value.categories[0]?.displayName, "Dresses");
      assert.equal(discovered.value.categories[0]?.canonicalUrl, DRESSES);
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/jumpers-cardigans"))?.displayName, "Jumpers & Cardigans");
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/coats-jackets"))?.displayName, "Coats & Jackets");
      assert.equal(discovered.value.categories.find((category) => category.canonicalUrl.endsWith("/co-ords"))?.displayName, "Co-ords");
      assert.equal(
        discovered.value.categories.some((category) => /Sale|New In|Clothing/.test(category.displayName)),
        false,
      );
    }
    assert.equal(presentCategoryLabel("dresses"), "Dresses");
    assert.equal(presentCategoryLabel(`${ORIGIN}/collections/jumpers-cardigans`), "Jumpers & Cardigans");
    assert.equal(presentCategoryLabel("coats-jackets"), "Coats & Jackets");
    assert.equal(presentCategoryLabel("co-ords"), "Co-ords");
    assert.equal(sourceCapability({ registeredSourceId: "iclothing", capabilityId: "family_identity" })?.availability, "NOT_TESTED");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("iclothing"), false);
    assert.equal(
      weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,iclothing" }).enabled,
      false,
    );
  });

  it("keeps Size-only color unknown, retains fully unavailable products, and does not invent colors", () => {
    const sizeOnly = normalizeShopifyProduct(SIZE_ONLY, ICLOTHING_SHOPIFY);
    const colourNamed = normalizeShopifyProduct(SIZE_ONLY, { ...ICLOTHING_SHOPIFY, colorOptionName: "Colour" });
    const unavailable = normalizeShopifyProduct(UNAVAILABLE, ICLOTHING_SHOPIFY);
    const teal = normalizeShopifyProduct(
      {
        ...UNAVAILABLE,
        id: 403,
        handle: "polka-dot-midi-dress-teal",
        variants: UNAVAILABLE.variants.map((variant) => ({ ...variant, id: variant.id + 10, option1: "Teal" })),
      },
      ICLOTHING_SHOPIFY,
    );
    assert.equal(sizeOnly?.colorIds, null);
    assert.equal(colourNamed?.colorIds, null);
    assert.deepEqual(sizeOnly?.sizes, ["10", "12"]);
    assert.equal(sizeOnly?.productId, "401");
    assert.equal(unavailable?.productId, "402");
    assert.deepEqual(unavailable?.colorIds, ["Navy"]);
    assert.equal(unavailable?.variants.every((variant) => variant.available === false), true);
    assert.equal(unavailable?.variants.length, 2);
    assert.equal(unavailable?.imageUrl, "https://cdn.shopify.com/s/files/polka-dot-navy.jpg");
    assert.equal(unavailable?.variants[0]?.priceAmount, "72.00");
    assert.equal(unavailable?.variants[0]?.compareAtAmount, "96.00");
    assert.equal(teal?.productId, "403");
    assert.deepEqual(teal?.colorIds, ["Teal"]);
    assert.notEqual(unavailable?.productId, teal?.productId);
  });

  it("keeps ranking acquisition disabled and presents ranking as unsupported by Athena", () => {
    const record = weeklyProductFromObserved({
      id: "44444444-4444-4444-8444-444444444444",
      sourceId: "shared-iclothing",
      registeredSourceId: "iclothing",
      familyId: "402",
      canonicalUrl: `${ORIGIN}/products/polka-dot-midi-dress-navy`,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(DRESSES)],
      coverageStatus: "complete",
      colorIds: ["Navy"],
      priceAmount: "72.00",
      currency: "ILS",
      variantRows: [],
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
        registeredSourceId: "iclothing",
        retailer: "iClothing",
        allowedCategoryKeys: [categoryKeyFromUrl(DRESSES)],
        current: [record],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(reading?.popularity[0]?.rankingRule, undefined);
    assert.equal(reading?.popularity[0]?.state, "unsupported");
    assert.equal(reading?.popularity[0]?.position, null);
    assert.equal(reading?.popularity[0]?.rankingPresentation, "unsupported");
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["iclothing"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    const commercial = getTenantMessages("en").monitor.commercial;
    assert.equal(commercial.popularityUnsupported, "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["iclothing"], commercial), "Ranking not supported yet");
    assert.equal(commercial.popularityNotProvided, "Not provided by retailer");
    assert.equal(shopifyRankingAcquisition(PAMELA_SCOTT_SHOPIFY), "best_selling");
    assert.equal(shopifyRankingPresentation(PAMELA_SCOTT_SHOPIFY), null);
    assert.equal(shopifyCollectionCountAuthority(PAMELA_SCOTT_SHOPIFY), "declared_count");
    assert.equal(shopifyConfigFor("pamela-scott")?.colorOptionName, "Color");
    assert.equal(shopifyRankingAcquisition(CARRAIG_DONN_SHOPIFY), "not_provided");
    assert.equal(shopifyRankingPresentation(CARRAIG_DONN_SHOPIFY), "not_provided");
    assert.equal(popularityUnsupportedCopy(["carraig-donn"], commercial), "Not provided by retailer");
    assert.equal(shopifyRankingAcquisition(MCELHINNEYS_SHOPIFY), "not_provided");
    assert.equal(shopifyRankingPresentation(MCELHINNEYS_SHOPIFY), "not_provided");
    assert.equal(popularityUnsupportedCopy(["mcelhinneys"], commercial), "Not provided by retailer");
    assert.equal(shopifyCollectionCountAuthority(CARRAIG_DONN_SHOPIFY), "diagnostic_only");
    assert.equal(shopifyConfigFor("carraig-donn")?.colorOptionName, "Colour");
    assert.equal(shopifyConfigFor("mcelhinneys")?.colorOptionName, "Colour");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("carraig-donn"), false);
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("mcelhinneys"), false);
    assert.deepEqual([...WEEKLY_ACQUISITION_SERVER_SOURCES], ["toscane", "armand-thiery", "pamela-scott"]);
  });
});
