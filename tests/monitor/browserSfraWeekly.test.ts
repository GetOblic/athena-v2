/**
 * Browser-assisted WSI V2. Synthetic fixtures only. No retailer network calls.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { companionVersionAccepted, COMPANION_PROTOCOL_VERSION, COMPANION_VERSION } from "../../lib/monitor/companionCommandProtocol";
import { companionCollectionReadiness } from "../../lib/monitor/companionCollection";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import {
  familyIdFromColorSkus,
  parseSfraProduct,
  parseSfraSelectedColorVariants,
} from "../../prototype/monitor/adapters/sfra";
import { listingContinuation } from "../../prototype/monitor/chrome-companion/src/collectionPlan";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { MonitorObservation } from "../../services/monitor/monitorTypes";
import {
  browserPopularitySupport,
  browserSfraCapability,
  popularityRuleForRetailerHost,
} from "../../services/monitor/wsi/browserSfraCapabilities";
import { readBrowserFamilyEvidence } from "../../services/monitor/wsi/browserCompanionEvidence";
import {
  persistBrowserWeeklyBaseline,
  pointInTimeBrowserProducts,
} from "../../services/monitor/wsi/browserWeeklyPersistence";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { isoWeekCycleKey, weeklyRecordOrganization } from "../../services/monitor/wsi/weeklyIndicator";

const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SOURCE = "44444444-4444-4444-8444-444444444444";
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const NOW = "2026-12-10T12:00:00.000Z";

function dressHtml(): string {
  return `<html><body>
    <div class="product-detail" data-pid="3612522142730">
      <button class="color-attribute" disabled>
        <span data-attr-value="5260" style="background-image:url(https://www.bonoboplanet.com/robe-vue1-36125272820365260.jpg)"></span>
      </button>
      <button class="size-attribute selectable" data-attr-value="36">36</button>
      <button class="size-attribute unselectable crossed" data-attr-value="38" disabled>38</button>
      <button class="size-attribute" data-attr-value="40">40</button>
      <button class="size-attribute selectable unselectable" data-attr-value="42">42</button>
    </div>
    <script type="application/ld+json">{"@type":"Product","offers":{"availability":"https://schema.org/InStock"}}</script>
  </body></html>`;
}

function cards(count: number, start = 1): string {
  return Array.from({ length: count }, (_, index) => {
    const pid = `3612527282036${String(start + index).padStart(4, "0")}`;
    return `<div class="product" data-pid="${pid}"><a href="/robe-${pid}.html">Robe</a></div>`;
  }).join("");
}

describe("shared SFRA variant identity", () => {
  it("keeps the color-sku prefix and reads explicit size states", () => {
    const html = dressHtml();
    const parsed = parseSfraProduct(html, "https://www.bonoboplanet.com/robe-36125272820365260.html", NOW);
    assert.equal(parsed.family.productFamilyId, "3612527282036");
    assert.notEqual(parsed.family.productFamilyId, parsed.colorLevelDataPid);
    assert.equal(parsed.colorLevelDataPid, "3612522142730");
    const variants = parseSfraSelectedColorVariants(html);
    assert.deepEqual(
      variants.map((variant) => [variant.colorId, variant.optionId, variant.lengthId, variant.state]),
      [
        ["5260", "36", null, "AVAILABLE"],
        ["5260", "38", null, "UNAVAILABLE"],
        ["5260", "40", null, "UNKNOWN"],
        ["5260", "42", null, "CONFLICTING"],
      ],
    );
    assert.equal(
      familyIdFromColorSkus([{ id: "5260", sku: "36125272820365260" }])?.familyId,
      "3612527282036",
    );
  });
});

describe("shared SFRA pagination", () => {
  it("follows page links and keeps UpdateGrid as evidence only", () => {
    const html = `<span class="paging-product-max-size">59</span>
      <span class="paging-product-dyn-size">54</span>
      <p>Vous avez vu 54 produits sur 59</p>
      <a class="more" href="?page=2" data-url="https://www.bonoboplanet.com/on/demandware.store/Sites-bonobo/Search-UpdateGrid?cgid=SC_010800&amp;start=54&amp;sz=54">Voir plus</a>
      <div class="product-grid">${cards(54)}</div>`;
    const next = listingContinuation(html, CATEGORY);
    assert.equal(next.kind, "next");
    assert.equal(next.pageSize, 54);
    assert.equal(next.declaredCount, 59);
    assert.equal(next.url?.includes("page=2"), true);
    assert.equal(next.url?.includes("Search-UpdateGrid"), false);
  });

  it("closes a short final page only when the carried page size and enumeration agree", () => {
    const html = `<span class="paging-product-max-size">59</span>
      <span class="paging-product-dyn-size">5</span>
      <div class="product-grid">${cards(5, 55)}</div>`;
    const open = listingContinuation(html, `${CATEGORY}?page=2`);
    assert.equal(open.kind, "unresolved");
    const closed = listingContinuation(html, `${CATEGORY}?page=2`, { knownPageSize: 54, enumeratedBefore: 54 });
    assert.equal(closed.kind, "end");
    assert.equal(closed.evidence, "declared_count");
    const gapped = listingContinuation(html, `${CATEGORY}?page=2`, { knownPageSize: 54, enumeratedBefore: 0 });
    assert.equal(gapped.kind, "unresolved");
  });

  it("does not treat duplicate cards, conflicting totals, or family count as complete coverage", () => {
    const duplicate = `<span class="paging-product-max-size">2</span>
      <span class="paging-product-dyn-size">1</span>
      <div class="product-grid">
        <div class="product" data-pid="36125272820365260"><a href="/robe-36125272820365260.html">A</a></div>
        <div class="product" data-pid="36125272820365260"><a href="/robe-36125272820365260.html">A</a></div>
      </div>`;
    assert.equal(listingContinuation(duplicate, CATEGORY).kind, "unresolved");
    const conflict = `<span class="paging-product-max-size">59</span><div class="result-count">20 produits</div>
      <div class="product-grid">${cards(20)}</div>`;
    assert.equal(listingContinuation(conflict, CATEGORY).evidence, "declared_conflict");
    const dyn = `<span class="paging-product-max-size">2</span>
      <span class="paging-product-dyn-size">9</span>
      <div class="product-grid">${cards(2)}</div>`;
    assert.equal(listingContinuation(dyn, CATEGORY).evidence, "declared_mismatch");
  });
});

const PRIVATE_WEEKLY_WRITES = "ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES";

async function withPrivateWeeklyWrites<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env[PRIVATE_WEEKLY_WRITES];
  process.env[PRIVATE_WEEKLY_WRITES] = "on";
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env[PRIVATE_WEEKLY_WRITES];
    else process.env[PRIVATE_WEEKLY_WRITES] = previous;
  }
}

describe("retailer capabilities and weekly scope", { concurrency: false }, () => {
  it("enables Bonobo without popularity and Bréal with a confirmed sales rule", () => {
    const bonobo = browserSfraCapability("bonobo");
    const breal = browserSfraCapability("breal");
    const cache = browserSfraCapability("cache-cache");
    assert.equal(bonobo?.v2Enabled, true);
    assert.equal(bonobo?.popularity, "unsupported");
    assert.equal(bonobo?.popularityRuleId, null);
    assert.equal(breal?.popularityRuleId, "Meilleures_ventes");
    assert.equal(cache?.v2Enabled, false);
    assert.equal(cache?.popularity, "unverified");
    assert.equal(popularityRuleForRetailerHost("breal.net"), "Meilleures_ventes");
    assert.equal(popularityRuleForRetailerHost("bonoboplanet.com"), null);
    assert.equal(popularityRuleForRetailerHost("cache-cache.fr"), null);
    assert.equal(browserPopularitySupport("toscane"), "server");
  });

  it("reuses one private baseline inside an organization and isolates another organization", async () => {
    await withPrivateWeeklyWrites(async () => {
    const store = createMemoryMonitorStore();
    const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
    await store.ensureSharedSource({
      id: SOURCE,
      normalizedHost: identity.normalizedHost,
      canonicalUrl: identity.canonicalUrl,
      registeredSourceId: identity.registeredSourceId,
      platform: identity.platform,
      adapterId: identity.adapterId,
      adapterVersion: identity.adapterVersion,
      extractionConfig: identity.extractionConfig,
      discoveryStatus: "pending",
      lastDiscoveredAt: NOW,
      accessStatus: "feasible",
      retryAfter: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const observation = browserObservation();
    const reports = [
      {
        categoryUrl: CATEGORY,
        reason: "natural_end",
        pagesRead: 1,
        declaredListingCount: 1,
        enumeratedProductLinks: 1,
        naturalEnd: true,
      },
    ];
    const first = await persistBrowserWeeklyBaseline({
      store,
      organizationId: ORG_A,
      registeredSourceId: "bonobo",
      selection: { mode: "categories", categoryUrls: [CATEGORY], categoryIds: [categoryKeyFromUrl(CATEGORY)] },
      observations: [observation],
      reports,
      now: NOW,
      complete: true,
    });
    assert.equal(first.action, "established");
    const again = await persistBrowserWeeklyBaseline({
      store,
      organizationId: ORG_A,
      registeredSourceId: "bonobo",
      selection: { mode: "categories", categoryUrls: [CATEGORY], categoryIds: [categoryKeyFromUrl(CATEGORY)] },
      observations: [observation],
      reports,
      now: NOW,
      complete: true,
    });
    assert.equal(again.action, "reused");
    const other = await persistBrowserWeeklyBaseline({
      store,
      organizationId: ORG_B,
      registeredSourceId: "bonobo",
      selection: { mode: "categories", categoryUrls: [CATEGORY], categoryIds: [categoryKeyFromUrl(CATEGORY)] },
      observations: [{ ...observation, organizationId: ORG_B }],
      reports,
      now: NOW,
      complete: true,
    });
    assert.equal(other.action, "established");
    const cycle = isoWeekCycleKey(NOW);
    const orgA = await store.listWeeklyProductIndicators(SOURCE, cycle, ORG_A);
    const orgB = await store.listWeeklyProductIndicators(SOURCE, cycle, ORG_B);
    const publicRows = await store.listWeeklyProductIndicators(SOURCE, cycle, null);
    assert.equal(orgA.length, 1);
    assert.equal(orgB.length, 1);
    assert.equal(publicRows.length, 0);
    assert.equal(weeklyRecordOrganization(orgA[0]!), ORG_A);
    assert.notEqual(orgA[0]?.id, orgB[0]?.id);
    const partial = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations: [observation],
      now: NOW,
    });
    assert.equal(partial[0]?.coverageStatus, "partial");
    assert.equal(partial[0]?.payload.assortment.comparable, false);
    assert.equal(partial[0]?.payload.price?.comparable, false);
    assert.equal(partial[0]?.payload.popularity, null);
    const readings = readingsFromWeeklyCycles([
      {
        registeredSourceId: "bonobo",
        retailer: "Bonobo",
        allowedCategoryKeys: [categoryKeyFromUrl(CATEGORY)],
        current: orgA,
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(readings[0]?.popularity[0]?.state, "unsupported");
    assert.equal(readings[0]?.cycle, "initial");
    });
  });

  it("does not finalize a partial week or accept Cache Cache weekly evidence", async () => {
    await withPrivateWeeklyWrites(async () => {
    const store = createMemoryMonitorStore();
    const partial = await persistBrowserWeeklyBaseline({
      store,
      organizationId: ORG_A,
      registeredSourceId: "bonobo",
      selection: { mode: "categories", categoryUrls: [CATEGORY] },
      observations: [browserObservation()],
      reports: [{ categoryUrl: CATEGORY, reason: "unconfirmed_natural_end", pagesRead: 1, declaredListingCount: 10, enumeratedProductLinks: 1 }],
      now: NOW,
      complete: false,
    });
    assert.equal(partial.action, "skipped");
    assert.equal(readBrowserFamilyEvidence({ variants: [{ colorId: "1", optionId: "2", lengthId: null, state: "AVAILABLE" }] }, "cache-cache"), null);
    assert.equal(
      readBrowserFamilyEvidence({ popularity: { ruleId: "Meilleures_ventes", sortConfirmed: true, denominator: 2, enumeratedCards: 2, position: 1, complete: true } }, "bonobo"),
      null,
    );
    const kept = readBrowserFamilyEvidence(
      {
        variants: [{ colorId: "6228", optionId: "38", lengthId: null, state: "AVAILABLE" }],
        popularity: { ruleId: "Meilleures_ventes", sortConfirmed: true, denominator: 2, enumeratedCards: 2, position: 1, complete: true },
      },
      "breal",
    );
    assert.equal(kept?.popularity?.ruleId, "Meilleures_ventes");
    assert.throws(() => readBrowserFamilyEvidence({ variants: [{ colorId: "1", optionId: "2", state: "IN_STOCK", stock: 4 }] }, "breal"));
    });
  });
});

describe("extension compatibility", () => {
  it("accepts 0.4.0, 0.4.1, and 0.4.2 on protocol 1", () => {
    assert.equal(COMPANION_VERSION, "0.4.2");
    assert.equal(COMPANION_PROTOCOL_VERSION, 1);
    assert.equal(companionVersionAccepted("0.4.0"), true);
    assert.equal(companionVersionAccepted("0.4.1"), true);
    assert.equal(companionVersionAccepted("0.4.2"), true);
    assert.equal(companionVersionAccepted("0.3.0"), false);
    const ready = {
      protocolVersion: 1,
      workspaceBinding: "bound",
      connectionState: "connected",
      retailerPermissions: { bonobo: "granted" },
      requiredSourceIds: ["bonobo"],
      activeCollection: false,
      activeDiscovery: false,
    };
    assert.equal(companionCollectionReadiness({ ...ready, version: "0.4.0" }).ok, true);
    assert.equal(companionCollectionReadiness({ ...ready, version: "0.4.1" }).ok, true);
    assert.equal(companionCollectionReadiness({ ...ready, version: "0.4.2" }).ok, true);
  });

  it("names unsupported popularity in six languages", () => {
    const seen = new Set<string>();
    for (const language of ORGANIZATION_LANGUAGES) {
      const text = getTenantMessages(language).monitor.commercial.popularityNotProvided;
      assert.equal(text.length > 0, true, language);
      seen.add(text);
    }
    assert.equal(seen.size, ORGANIZATION_LANGUAGES.length);
  });
});

describe("cache cache request boundary", () => {
  it("does not add a popularity request for a retailer without a rule", async () => {
    const urls: string[] = [];
    await runAssignedCollection({
      categoryUrls: ["https://www.cache-cache.fr/jeans"],
      retailerId: "cache-cache.fr",
      popularityRule: popularityRuleForRetailerHost("cache-cache.fr"),
      fetchPage: async (url) => {
        urls.push(url);
        return {
          status: 200,
          url,
          html: `<div class="result-count">1 produits</div><div class="product-grid"><div class="product-tile"><a href="/robe-36125272820365260.html">Robe</a></div></div>`,
        };
      },
      readProduct: () => ({
        observation: {
          retailer: "cache-cache.fr",
          familyId: "3612527282036",
          productName: "Robe",
          canonicalProductUrl: "https://www.cache-cache.fr/robe-36125272820365260.html",
          category: null,
          price: 20,
          currency: "EUR",
          imageUrl: null,
          colorIdentifiers: ["5260"],
          colorNames: ["Noir"],
          patternLabels: [],
          distinctColorOrPatternCount: 1,
          sizeOptions: [],
          lengthOptions: null,
          observedAt: NOW,
          brand: null,
        },
      }),
      submitBatch: async () => undefined,
      shouldStop: async () => "continue",
    });
    assert.equal(urls.some((url) => url.includes("srule=")), false);
  });
});

function browserObservation(): MonitorObservation {
  return {
    id: "55555555-5555-4555-8555-555555555555",
    organizationId: ORG_A,
    monitorId: "66666666-6666-4666-8666-666666666666",
    jobId: "77777777-7777-4777-8777-777777777777",
    sourceId: "bonobo",
    familyId: "3612527282036",
    productUrl: "https://www.bonoboplanet.com/robe-36125272820365260.html",
    observedAt: NOW,
    thresholdMatch: true,
    payloadVersion: 1,
    payload: {
      version: 1,
      productName: "Robe",
      category: "Robes",
      price: { amount: "49.99", currency: "EUR" },
      colorPatternIds: ["5260"],
      colorPatternNames: ["Noir"],
      distinctVariationCount: 1,
      sizes: ["36"],
      lengths: null,
      imageUrl: null,
      thresholdMatch: true,
      browserEvidence: {
        v: 1,
        variants: [{ optionId: "36", ref: null, colorId: "5260", state: "AVAILABLE" }],
        popularity: null,
      },
    } as MonitorObservation["payload"],
    publicObservationId: "",
    sharedSourceId: "",
    reused: false,
    adapterId: "sfra",
    adapterVersion: "1",
    schemaVersion: 1,
    contentKey: "browser:test",
    categoryIds: [categoryKeyFromUrl(CATEGORY)],
    discoveryCoverageId: null,
    createdAt: NOW,
    acquisitionChannel: "browser_companion",
    parserVersion: "1",
    provenance: { version: 1, channel: "browser_companion", adapterId: "sfra", adapterVersion: "1", parserVersion: "1" },
  };
}
