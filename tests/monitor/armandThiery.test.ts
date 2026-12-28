/**
 * M6.4B Armand Thiery server integration.
 * Captured listing and product fixtures only. No retailer requests.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { alsoWorthWatching, athenaPicksShortlist, type PickEntry } from "../../lib/monitor/athenaPicks";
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
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import {
  readArmandThieryListing,
  solusquareProductionAdapter,
} from "../../services/monitor/solusquareAdapter";
import { parseSolusquareProduct } from "../../services/monitor/solusquareProduct";
import { weeklyReadOrganization } from "../../services/monitor/wsi/browserSfraCapabilities";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  weeklyAcquisitionGate,
  weeklyAcquisitionSourceIds,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  popularityFactForFamily,
  resolveSolusquareVariants,
  sourceEligibleForWeeklyAcquisition,
  weeklyRecordOrganization,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B, USER_A } from "./helpers";

const NOW = "2026-12-10T21:30:00.000Z";
const HOME = "https://www.armandthiery.fr/";
const ROBES = "https://www.armandthiery.fr/fr/femme/robes-c-18.htm";
const CHEM = "https://www.armandthiery.fr/fr/femme/chemisiers-c-24.htm";
const CHEM_PAGE_2 = "https://www.armandthiery.fr/fr/femme/chemisiers-c-24-page-2.htm";
const THEME = "https://www.armandthiery.fr/fr/robes-c-18-tp-601.htm";
const SELECTION = "https://www.armandthiery.fr/fr/meilleures-ventes-s-5312.htm";
const PRODUCT = "https://www.armandthiery.fr/fr/robes/armand-thiery-femme/robe-courte-col-mao-p-3490-coul-14.htm";
const FIXTURE = "tests/monitor/fixtures/armand-thiery";

function fixture(name: string): string {
  return readFileSync(`${FIXTURE}/${name}`, "utf8");
}

function categoryId(url: string): string | null {
  return new URL(url).pathname.match(/-c-(\d+)\.htm$/i)?.[1] ?? null;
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

function reading(id: string, position: number, categoryKey: string, denominator = 29): CommercialReading {
  return {
    sourceId: "armand-thiery",
    retailer: "Armand Thiery",
    productUrl: `https://www.armandthiery.fr/fr/robes/armand-thiery-femme/item-p-${id}-coul-14.htm`,
    observedAt: NOW,
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 2 },
    assortment: { status: "initial", added: null, removed: null },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 1,
      unavailable: 0,
      unknown: 0,
      conflicting: 0,
    },
    popularity: [
      {
        category: "Robes",
        rankingCategory: categoryKey,
        rankingRule: "ventes",
        position,
        denominator,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: false,
        granularity: "color_card",
        state: "reported",
      },
    ],
    price: {
      status: "initial",
      amount: "69.95",
      currency: "EUR",
      priorAmount: null,
      direction: null,
      origin: "observed",
    },
  };
}

function pick(id: string, readingValue: CommercialReading | null, categoryIds: readonly string[]): PickEntry {
  const result: CustomerIntelligenceResult = {
    observationId: id,
    sourceId: "armand-thiery",
    retailer: "Armand Thiery",
    productName: id,
    category: "Robes",
    priceAmount: "69.95",
    currency: "EUR",
    observedAt: NOW,
    productUrl: readingValue?.productUrl ?? null,
    imageUrl: null,
    score: score(5),
    changes: [],
  };
  return { result, reading: readingValue, categoryIds };
}

describe("Armand Thiery server integration", () => {
  it("registers the ten women's categories and leaves merchandising out of the taxonomy", async () => {
    const source = getMonitorSource("armand-thiery");
    assert.equal(source?.adapter, "solusquare");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.productionAccess, "feasible");
    assert.equal(productionAdapterFor("armand-thiery")?.id, "solusquare");
    assert.equal(productionAdapterFor("toscane")?.id, "solusquare");
    assert.equal(productionAdapterFor("breal")?.id, "sfra");
    assert.equal(solusquareProductionAdapter.recognizes("toscane"), true);
    assert.equal(solusquareProductionAdapter.recognizes("armand-thiery"), true);
    const identity = normalizeSupportedWebsite("https://www.armandthiery.fr/");
    assert.equal(identity.registeredSourceId, "armand-thiery");
    assert.equal(identity.canonicalUrl, "https://armandthiery.fr/");
    const listed = getIntelligenceSource("armand-thiery");
    assert.equal(listed?.requiredCustomerAcquisitionInteraction.id, "autonomous");
    assert.equal(listed?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(listed?.supportedCapabilityIds.includes("BESTSELLER_INTELLIGENCE"), true);
    const discovered = await solusquareProductionAdapter.discoverCategories({
      canonicalUrl: HOME,
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      fetchPage: async () => ({ ok: true, finalUrl: HOME, status: 200, bodyText: fixture("home.html") }),
    });
    assert.equal(discovered.ok, true);
    if (!discovered.ok) return;
    assert.deepEqual(
      discovered.value.categories.map((category) => categoryId(category.canonicalUrl)),
      ["23", "24", "22", "19", "18", "25", "26", "21", "20", "27"],
    );
    assert.deepEqual(
      discovered.value.categories.map((category) => category.displayName),
      [
        "Tee-shirts",
        "Chemisiers",
        "Pulls & Cardigans",
        "Vestes",
        "Robes",
        "Jupes",
        "Pantalons",
        "Manteaux",
        "Impers & Parkas",
        "Accessoires",
      ],
    );
    assert.equal(discovered.value.categories.every((category) => !/-s-\d+|-tp-\d+/i.test(category.canonicalUrl)), true);
    assert.equal(discovered.value.categories.some((category) => category.canonicalUrl.includes("/homme/")), false);
    for (const category of discovered.value.categories) {
      assert.equal(isMonitorCategoryUrl("armand-thiery", category.canonicalUrl), true);
    }
    assert.equal(isMonitorCategoryUrl("armand-thiery", THEME), false);
    assert.equal(isMonitorCategoryUrl("armand-thiery", SELECTION), false);
    assert.doesNotMatch(readFileSync("prototype/monitor/chrome-companion/manifest.json", "utf8"), /armandthiery/i);
  });

  it("walks robes ventes as 27 families and 29 color cards, ignoring sibling swatches", async () => {
    const walked = await readArmandThieryListing({
      startUrl: ROBES,
      categoryKey: categoryKeyFromUrl(ROBES),
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 1000,
      alreadySeen: new Set(),
      acquiredAt: NOW,
      fetchPage: async ({ url }) => {
        assert.equal(new URL(url).searchParams.get("tri"), "ventes");
        return { ok: true, finalUrl: url, status: 200, bodyText: fixture("robes-ventes.html") };
      },
    });
    assert.equal(walked.done, true);
    assert.equal(walked.families.length, 27);
    assert.equal(walked.colorCardCount, 29);
    assert.notEqual(walked.families.length, walked.colorCardCount);
    assert.equal(walked.popularity?.sortValidated, true);
    assert.equal(walked.popularity?.complete, true);
    assert.equal(walked.popularity?.denominator, 29);
    assert.equal(walked.popularity?.granularity, "color_card");
    assert.equal(walked.popularity?.representsUniqueFamilyRank, false);
    assert.equal(walked.popularity?.representsVerifiedSales, false);
    assert.equal(walked.popularity?.cards[0]?.familyId, "3500");
    assert.equal(walked.popularity?.cards[0]?.colorId, "14");
    assert.equal(walked.popularity?.cards[12]?.familyId, "3490");
    assert.equal(walked.popularity?.cards[12]?.colorId, "2");
    assert.equal(walked.popularity?.cards[18]?.colorId, "14");
    const keys = walked.popularity?.cards.map((card) => `${card.familyId}:${card.colorId}`) ?? [];
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(walked.popularity ? popularityFactForFamily(walked.popularity, "3490")?.position : null, 13);
    assert.equal(walked.families.find((family) => family.familyId === "3490")?.categoryKey, categoryKeyFromUrl(ROBES));
  });

  it("unions chemisiers across pages without manufacturing ranks when ventes is not selected", async () => {
    const requested: string[] = [];
    const walked = await readArmandThieryListing({
      startUrl: CHEM,
      categoryKey: categoryKeyFromUrl(CHEM),
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 1000,
      alreadySeen: new Set(),
      acquiredAt: NOW,
      fetchPage: async ({ url }) => {
        requested.push(url);
        const path = new URL(url).pathname;
        const body = path.endsWith("-page-2.htm") ? fixture("chemisiers-page-2.html") : fixture("chemisiers.html");
        return { ok: true, finalUrl: url, status: 200, bodyText: body };
      },
    });
    assert.deepEqual(requested.map((url) => new URL(url).pathname), [
      "/fr/femme/chemisiers-c-24.htm",
      "/fr/femme/chemisiers-c-24-page-2.htm",
    ]);
    assert.equal(requested.every((url) => new URL(url).searchParams.get("tri") === "ventes"), true);
    assert.equal(walked.done, true);
    assert.equal(walked.families.length, 54);
    assert.equal(walked.colorCardCount, 60);
    assert.equal(walked.popularity, null);
    assert.equal(new Set(walked.families.map((family) => family.familyId)).size, 54);
  });

  it("rejects a skipped page, a repeated page, and a natural end that misses currentList families", async () => {
    const page = fixture("chemisiers.html");
    const truncated = await readArmandThieryListing({
      startUrl: CHEM,
      categoryKey: categoryKeyFromUrl(CHEM),
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 1000,
      alreadySeen: new Set(),
      acquiredAt: NOW,
      fetchPage: async ({ url }) => ({
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: page.replace(/<a\b[^>]*rel=['"]next['"][^>]*>/i, ""),
      }),
    });
    assert.equal(truncated.done, false);
    assert.equal(truncated.errorCode, "LISTING_INCOMPLETE");
    assert.equal(truncated.popularity, null);
    assert.ok(truncated.families.length < 54);
    const skipped = await readArmandThieryListing({
      startUrl: CHEM,
      categoryKey: categoryKeyFromUrl(CHEM),
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 1000,
      alreadySeen: new Set(),
      acquiredAt: NOW,
      fetchPage: async ({ url }) => ({
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: page.replace(CHEM_PAGE_2, "https://www.armandthiery.fr/fr/femme/chemisiers-c-24-page-3.htm"),
      }),
    });
    assert.equal(skipped.done, false);
    assert.equal(skipped.errorCode, "PAGINATION_LOOP");
    const repeated = await readArmandThieryListing({
      startUrl: CHEM,
      categoryKey: categoryKeyFromUrl(CHEM),
      registrableDomain: "armandthiery.fr",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 1000,
      alreadySeen: new Set(),
      acquiredAt: NOW,
      fetchPage: async ({ url }) => ({
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: page.replace(CHEM_PAGE_2, CHEM),
      }),
    });
    assert.equal(repeated.done, false);
    assert.equal(repeated.errorCode, "PAGINATION_LOOP");
  });

  it("reads the button matrix, the selected-color image, and a real current price", () => {
    const parsed = parseSolusquareProduct(fixture("product-3490.html"), PRODUCT, NOW);
    assert.equal(parsed.htmlProdId, "3490");
    assert.equal(parsed.family.productName, "Robe courte col mao");
    assert.equal(parsed.family.productUrl, PRODUCT);
    assert.equal(parsed.family.category, "Robes");
    assert.equal(parsed.family.price, 69.95);
    assert.equal(parsed.family.currency, "EUR");
    assert.equal(parsed.originalPrice, null);
    assert.match(parsed.family.imageUrl ?? "", /NOIR-front-14\.jpg/);
    assert.doesNotMatch(parsed.family.imageUrl ?? "", /MARINE/);
    assert.deepEqual(parsed.family.colorPatternIds, ["2", "14"]);
    assert.deepEqual(parsed.family.colorPatternNames, ["MARINE", "NOIR"]);
    assert.equal(parsed.family.distinctVariationCount, 2);
    assert.deepEqual(parsed.family.sizeOptions, ["36", "38", "40", "42", "44", "46"]);
    assert.equal(parsed.variants.length, 12);
    const states = resolveSolusquareVariants(parsed.variants);
    assert.equal(states.length, 12);
    assert.equal(states.find((row) => row.optionId === "436189")?.state, "AVAILABLE");
    assert.equal(states.find((row) => row.optionId === "436190")?.state, "UNAVAILABLE");
    assert.equal(states.some((row) => row.state === "UNKNOWN" || row.state === "CONFLICTING"), false);
    assert.equal(new Set(states.map((row) => row.colorId)).size, parsed.family.colorPatternIds.length);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(parsed.family.distinctVariationCount)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(4)?.score, 5);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(3)?.score, 4);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);
    const toscane = parseSolusquareProduct(
      `<html><head><meta property="og:image" content="https://cdn.toscane-boutique.fr/products_images/prod_9330/front.jpg" />
<script type="application/ld+json">{"@type":"Product","name":"Tregging uni","offers":{"price":"59.95","priceCurrency":"EUR"}}</script>
</head><body><div data-params="{ prodID: 9330 }" data-gtm_item_name="Tregging uni"></div>
<li id="p9330-12" data-params="{ colorLbl: 'ANTHRACITE', colorID: '12', price: 59.95 }"></li>
<li data-cid="12">1</li></body></html>`,
      "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
      NOW,
    );
    assert.equal(toscane.htmlProdId, "9330");
    assert.equal(toscane.family.productName, "Tregging uni");
    assert.equal(toscane.family.price, 59.95);
    assert.equal(toscane.family.distinctVariationCount, 1);
    assert.equal(toscane.originalPrice, null);
  });

  it("stores a public same-week row and keeps popularity inside the category universe", async () => {
    const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const identity = normalizeSupportedWebsite(HOME);
    const source = await store.ensureSharedSource({
      id: "44444444-4444-4444-8444-44444444444a",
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
      id: "88888888-8888-4888-8888-88888888888a",
      organizationId: ORG_A,
      name: "Armand Thiery robes",
      configurationVersion: 1,
      configuration: {
        version: 1,
        name: "Armand Thiery robes",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "armand-thiery",
            websiteUrl: HOME,
            selection: { mode: "categories", categoryUrls: [ROBES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 2 },
      },
      lastSuccessfulJobId: null,
      lastSuccessfulAt: null,
      createdBy: USER_A,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const listing = `<ul id="tri"><li id="t-best" class="selected filter" data-value="ventes">Popularité</li></ul>
<input type="hidden" name="tri" value="">
<input id="currentList" value="robes/armand-thiery-femme/robe-courte-col-mao-p-3490">
<li class="prod" data-params="{ prodid: 3490, colorid: '14' }"><a href="${PRODUCT}">card</a><a href="https://www.armandthiery.fr/fr/robes/armand-thiery-femme/robe-courte-col-mao-p-3490-coul-2.htm">swatch</a></li>`;
    const requested: string[] = [];
    const acquired = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "armand-thiery",
      requestedMonitor: {
        monitorId: "88888888-8888-4888-8888-88888888888a",
        sources: [
          {
            sourceId: "armand-thiery",
            selection: { mode: "categories", categoryUrls: [ROBES] },
          },
        ],
      },
      fetchPage: async ({ url }) => {
        requested.push(url);
        if (url.includes("-p-3490-")) {
          return { ok: true, finalUrl: PRODUCT, status: 200, bodyText: fixture("product-3490.html") };
        }
        return { ok: true, finalUrl: url, status: 200, bodyText: listing };
      },
    });
    assert.equal(acquired.action, "acquired");
    assert.equal(acquired.coverageStatus, "complete");
    assert.equal(acquired.popularityScopesComplete, 1);
    assert.equal(requested.length, 2);
    assert.equal(acquired.representative?.organizationId ?? null, null);
    assert.ok((acquired.payloadBytes ?? 0) <= WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(acquired.representative?.payload.defaultPosition, undefined);
    assert.equal(JSON.stringify(acquired.representative?.payload).includes("<"), false);
    const publicRows = await store.listWeeklyProductIndicators(source.id, acquired.cycleKey, null);
    const privateRows = await store.listWeeklyProductIndicators(source.id, acquired.cycleKey, ORG_B);
    assert.equal(publicRows.length, 1);
    assert.equal(privateRows.length, 0);
    assert.equal(weeklyRecordOrganization(publicRows[0]!), null);
    const reusedRequests: string[] = [];
    const reused = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "armand-thiery",
      requestedMonitor: {
        monitorId: "88888888-8888-4888-8888-88888888888a",
        sources: [
          {
            sourceId: "armand-thiery",
            selection: { mode: "categories", categoryUrls: [ROBES] },
          },
        ],
      },
      fetchPage: async ({ url }) => {
        reusedRequests.push(url);
        return { ok: false, finalUrl: url, status: 500, bodyText: null };
      },
    });
    assert.equal(reused.action, "reused");
    assert.equal(reusedRequests.length, 0);
    const [projected] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "armand-thiery",
        retailer: "Armand Thiery",
        allowedCategoryKeys: [categoryKeyFromUrl(ROBES)],
        current: publicRows,
        previous: [],
        earlier: [],
        categoryNames: new Map([[categoryKeyFromUrl(ROBES), "Robes"]]),
      },
    ]);
    assert.equal(projected?.popularity[0]?.rankingRule, "ventes");
    assert.equal(projected?.popularity[0]?.rankingCategory, categoryKeyFromUrl(ROBES));
    assert.equal(projected?.popularity[0]?.denominator, 1);
    assert.equal(projected?.popularity[0]?.granularity, "color_card");
    assert.equal(projected?.availability.knownColors, 2);
    assert.equal(projected?.availability.observedColors, 2);
    assert.equal(alsoWorthWatching(projected ? [projected] : []).length, 1);
    const robesKey = categoryKeyFromUrl(ROBES);
    const selectionKey = categoryKeyFromUrl(SELECTION);
    const ordered = athenaPicksShortlist([
      pick("later", reading("100", 8, robesKey), [robesKey]),
      pick("earlier", reading("200", 2, robesKey), [robesKey]),
      pick("third", reading("300", 4, robesKey), [robesKey]),
      pick("fourth", reading("400", 1, robesKey), [robesKey]),
    ]);
    assert.deepEqual(
      ordered.map((entry) => entry.result.observationId),
      ["fourth", "earlier", "third"],
    );
    const separate = athenaPicksShortlist([
      pick("category", reading("100", 8, robesKey), [robesKey]),
      pick("selection", reading("500", 1, selectionKey), [selectionKey]),
    ]);
    assert.deepEqual(
      separate.map((entry) => entry.result.observationId),
      ["category", "selection"],
    );
  });

  it("keeps Toscane on the existing allowlist and names the later Armand Thiery setting", () => {
    assert.equal(
      sourceEligibleForWeeklyAcquisition({ registeredSourceId: "armand-thiery", accessStatus: "feasible" }),
      true,
    );
    assert.equal(weeklyReadOrganization("armand-thiery", ORG_A), null);
    assert.equal(weeklyReadOrganization("toscane", ORG_A), null);
    assert.deepEqual(weeklyAcquisitionSourceIds(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane" })), [
      "toscane",
    ]);
    assert.deepEqual(
      weeklyAcquisitionSourceIds(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery" })),
      ["toscane", "armand-thiery"],
    );
    assert.equal(weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,breal" }).enabled, false);
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const keys = Object.keys(en.monitor);
    assert.equal(dictionaries.length, 6);
    for (const messages of dictionaries) {
      assert.deepEqual(Object.keys(messages.monitor), keys);
    }
    assert.equal(retailerName("armand-thiery"), "Armand Thiery");
    assert.equal(retailerName("toscane"), "Toscane");
  });
});
