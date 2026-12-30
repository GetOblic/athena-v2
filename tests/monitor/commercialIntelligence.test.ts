/**
 * WSI-5 commercial intelligence UX.
 * Local fixtures and stored weekly rows only. No live scraping.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MarketEvolution } from "../../components/monitor/MarketEvolution";
import {
  COMMERCIAL_FIXTURE_COMPARED,
  COMMERCIAL_FIXTURE_INITIAL,
  COMMERCIAL_FIXTURE_MISSING,
  COMMERCIAL_FIXTURE_UNCONFIRMED,
  COMMERCIAL_FIXTURE_BADGES,
  COMMERCIAL_FIXTURE_COLOUR_ADD,
  COMMERCIAL_FIXTURE_COLOUR_CONTRACT,
  COMMERCIAL_FIXTURE_COLOUR_SWAP,
  COMMERCIAL_FIXTURE_NAMED,
  COMMERCIAL_FIXTURE_PERSISTENCE,
  COMMERCIAL_FIXTURE_PRICE_RANK,
  COMMERCIAL_FIXTURE_REAPPEARANCE,
  COMMERCIAL_FIXTURE_WITHHELD,
  COMMERCIAL_QA_HISTORICAL_COMPARISON,
  COMMERCIAL_VISUAL_FIXTURES,
  localCommercialQaReadings,
} from "../../lib/monitor/commercialFixtures";
import { commercialCardFaceBadges } from "../../lib/monitor/commercialCardPresentation";
import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { readCommercialObservations } from "../../services/monitor/monitorCustomerApi";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import type { SolusquareVariantReading } from "../../services/monitor/solusquareProduct";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import {
  buildMissingProductRecord,
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromFailed,
  weeklyProductFromObserved,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { readingsFromWeeklyCycles, weeklyCycleKeys } from "../../services/monitor/wsi/commercialProjection";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createClock,
  createFoundation,
  observationDraft,
  toscaneConfiguration,
} from "./helpers";

const NOW = "2026-12-09T06:00:00.000Z";
const PRIOR = "2026-12-02T06:00:00.000Z";
const SOURCE = "44444444-4444-4444-8444-444444444444";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const COAT = "https://www.toscane-boutique.fr/fr/manteau.htm";
const DRESS = "https://www.toscane-boutique.fr/fr/robe.htm";
const MONITOR_A = "55555555-5555-4555-8555-555555555555";
const MONITOR_B = "66666666-6666-4666-8666-666666666666";

const LANGUAGES = [en, fr, es, itMessages, de, pt];

function shift(instant: string, days: number): string {
  const date = new Date(instant);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

function popularity(
  scopeKey: string,
  position: number,
  denominator: number,
  acquiredAt: string,
): WeeklyPopularityFact {
  return {
    scopeKey,
    position,
    denominator,
    granularity: "color_card",
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: false,
    representsVerifiedSales: false,
  };
}

function variant(
  optionId: string,
  explicitUnavailable: boolean | null,
): SolusquareVariantReading {
  return {
    optionId,
    ref: `secret-ref-${optionId}`,
    colorId: "secret-color",
    explicitUnavailable,
    hidden: explicitUnavailable == null,
  };
}

function observed(input: {
  id: string;
  familyId: string;
  url: string;
  cycleKey: string;
  categoryKeys: string[];
  price: string;
  currency?: string;
  colorIds?: string[];
  variants?: SolusquareVariantReading[] | null;
  popularity?: WeeklyPopularityFact[] | null;
  prior?: WeeklyProductRecord | null;
  acquiredAt: string;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: input.id,
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: input.familyId,
    canonicalUrl: input.url,
    cycleKey: input.cycleKey,
    acquiredAt: input.acquiredAt,
    categoryKeys: input.categoryKeys,
    coverageStatus: "complete",
    colorIds: input.colorIds ?? ["secret-color"],
    priceAmount: input.price,
    currency: input.currency ?? "EUR",
    variantRows: input.variants === undefined ? [variant("secret-option-a", false)] : input.variants,
    popularity: input.popularity === undefined ? null : input.popularity,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

async function sharedSource(store: ReturnType<typeof createFoundation>["store"]) {
  const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
  const source: SharedMonitorSource = {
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
    accessStatus: "feasible",
    retryAfter: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
  return store.ensureSharedSource(source);
}

function realWeeklyReading(url: string, name: string, category: string, position = 1): CommercialReading {
  const reading: CommercialReading = {
    ...COMMERCIAL_FIXTURE_INITIAL,
    productUrl: url,
    catalog: { productName: name, imageUrl: null, category },
    popularity: [{ ...COMMERCIAL_FIXTURE_INITIAL.popularity[0]!, category, position, denominator: 20 }],
  };
  delete reading.qaFixture;
  return reading;
}

function renderCommercialGrid({
  execution,
  card,
  readings,
  picks,
  watching,
}: {
  execution: "latest" | "historical";
  card: CustomerIntelligenceResult;
  readings: readonly CommercialReading[];
  picks: readonly { result: CustomerIntelligenceResult; reading: CommercialReading | null }[];
  watching: readonly CommercialReading[];
}) {
  return renderToStaticMarkup(
    createElement(IntelligenceResults, {
      copy: en.monitor,
      locale: "en",
      loading: false,
      results: [card],
      total: 1,
      page: 1,
      pageCount: 1,
      level: "all",
      sort: "score",
      website: "",
      category: "",
      maxPrice: "",
      change: "",
      exactScore: null,
      distribution: { exceptional: 1, strong: 0, emerging: 0 },
      filterSources: [],
      filterCategories: [],
      scope: {
        monitorName: "Toscane",
        execution,
        retailers: ["Toscane"],
        categories: ["Pantalons"],
        wholeCatalog: false,
        executedAt: "2026-12-09T20:10:38.245Z",
      },
      onLevel: () => undefined,
      onSort: () => undefined,
      onWebsite: () => undefined,
      onCategory: () => undefined,
      onMaxPrice: () => undefined,
      onChange: () => undefined,
      onExactScore: () => undefined,
      onApply: () => undefined,
      onReset: () => undefined,
      onPage: () => undefined,
      selection: "ready",
      commercialReadings: readings,
      analysisPicks: picks,
      analysisWatching: watching,
    }),
  );
}

function resultsCard(url: string): CustomerIntelligenceResult {
  return {
    observationId: "obs-coat",
    sourceId: "toscane",
    retailer: "Toscane",
    productName: "Pantalon",
    category: "Pantalons",
    priceAmount: "89.00",
    currency: "EUR",
    observedAt: "2026-12-01T10:00:00.000Z",
    productUrl: url,
    imageUrl: null,
    score: {
      scoreType: "BESTSELLER_SCORE" as const,
      methodologyVersion: 1,
      score: 5 as const,
      maximumScore: 5 as const,
      classificationKey: "exceptional" as const,
      derivation: "read_time_current_methodology" as const,
    },
    changes: [],
  };
}

describe("commercial readings", () => {
  it("keeps the first cycle initial and ignores the V1 score threshold", async () => {
    const clock = createClock(NOW);
    const { service, store, calls } = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    await sharedSource(store);
    const pants = categoryKeyFromUrl(PANTALONS);
    const cycle = isoWeekCycleKey(NOW);
    const record = observed({
      id: "77777777-7777-4777-8777-777777777777",
      familyId: "secret-family",
      url: COAT,
      cycleKey: cycle,
      categoryKeys: [pants],
      price: "89.00",
      acquiredAt: NOW,
      variants: [
        variant("secret-option-a", false),
        variant("secret-option-b", true),
        variant("secret-option-c", null),
        variant("secret-option-d", false),
        variant("secret-option-d", true),
      ],
      popularity: [popularity(pants, 3, 20, NOW)],
    });
    await store.saveWeeklyIndicator(record);
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({
        name: "Pants",
        minimum: 8,
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });
    const payload = await readCommercialObservations(service, monitor.id);
    assert.equal(payload.networkRequests, 0);
    assert.equal(payload.readings.length, 1);
    const reading = payload.readings[0];
    assert.equal(reading?.cycle, "initial");
    assert.equal(reading?.assortment.status, "initial");
    assert.equal(reading?.assortment.added, null);
    assert.equal(reading?.assortment.removed, null);
    assert.equal(reading?.observedAt, NOW);
    assert.equal(reading?.breadth.colorCount, 1);
    assert.equal(reading?.availability.confirmedInventory, false);
    assert.equal(reading?.availability.state, "observed");
    assert.deepEqual(
      [reading?.availability.available, reading?.availability.unavailable, reading?.availability.unknown, reading?.availability.conflicting],
      [1, 1, 1, 1],
    );
    assert.equal(reading?.popularity[0]?.category, "Pantalons");
    assert.equal(reading?.popularity[0]?.position, 3);
    assert.equal(reading?.popularity[0]?.denominator, 20);
    assert.equal(reading?.popularity[0]?.verifiedSales, false);
    assert.equal(reading?.popularity[0]?.comparable, false);
    assert.equal(reading?.price.status, "initial");
    assert.equal(reading?.price.direction, null);
    const serialized = JSON.stringify(payload);
    assert.doesNotMatch(serialized, /secret-family|secret-option|secret-ref|secret-color|optionId|variantIds|familyId/);
    assert.equal(calls.some((call) => call.startsWith("listObservations")), false);
  });

  it("shows comparable weekly changes and withholds incomparable ones", () => {
    const pants = categoryKeyFromUrl(PANTALONS);
    const cycles = weeklyCycleKeys(NOW);
    const prior = observed({
      id: "88888888-8888-4888-8888-888888888888",
      familyId: "family-coat",
      url: COAT,
      cycleKey: cycles.previous,
      categoryKeys: [pants],
      price: "89.00",
      acquiredAt: PRIOR,
      variants: [variant("size-a", false)],
      popularity: [popularity(pants, 5, 20, PRIOR)],
    });
    const current = observed({
      id: "99999999-9999-4999-8999-999999999999",
      familyId: "family-coat",
      url: COAT,
      cycleKey: cycles.current,
      categoryKeys: [pants],
      price: "79.00",
      acquiredAt: NOW,
      variants: [variant("size-a", false), variant("size-b", false)],
      popularity: [popularity(pants, 3, 20, NOW)],
      prior,
    });
    const changed = readingsFromWeeklyCycles([
      {
        registeredSourceId: "toscane",
        retailer: "Toscane",
        allowedCategoryKeys: [pants],
        current: [current],
        previous: [prior],
        earlier: [],
      },
    ]);
    assert.equal(changed[0]?.cycle, "compared");
    assert.equal(changed[0]?.assortment.status, "changed");
    assert.equal(changed[0]?.assortment.added, 1);
    assert.equal(changed[0]?.assortment.removed, 0);
    assert.equal(changed[0]?.price.direction, "reduced");
    assert.equal(changed[0]?.price.priorAmount, "89.00");
    assert.equal(changed[0]?.popularity[0]?.comparable, true);
    assert.equal(changed[0]?.popularity[0]?.priorPosition, 5);
    assert.equal(changed[0]?.popularity[0]?.denominator, 20);

    const usd = observed({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      familyId: "family-coat",
      url: COAT,
      cycleKey: cycles.current,
      categoryKeys: [pants],
      price: "30.00",
      currency: "USD",
      acquiredAt: NOW,
      prior,
    });
    const currency = readingsFromWeeklyCycles([
      {
        registeredSourceId: "toscane",
        retailer: "Toscane",
        allowedCategoryKeys: [pants],
        current: [usd],
        previous: [prior],
        earlier: [],
      },
    ]);
    assert.equal(currency[0]?.price.status, "incomparable");
    assert.equal(currency[0]?.price.direction, null);
    assert.equal(currency[0]?.price.priorAmount, null);

    const wider = observed({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      familyId: "family-coat",
      url: COAT,
      cycleKey: cycles.current,
      categoryKeys: [pants],
      price: "79.00",
      acquiredAt: NOW,
      popularity: [popularity(pants, 3, 40, NOW)],
      prior,
    });
    const denominator = readingsFromWeeklyCycles([
      {
        registeredSourceId: "toscane",
        retailer: "Toscane",
        allowedCategoryKeys: [pants],
        current: [wider],
        previous: [prior],
        earlier: [],
      },
    ]);
    assert.equal(denominator[0]?.popularity[0]?.comparable, false);
    assert.equal(denominator[0]?.popularity[0]?.priorPosition, null);
    assert.equal(denominator[0]?.popularity[0]?.position, 3);
    assert.equal(denominator[0]?.popularity[0]?.denominator, 40);

    const carried = readingsFromWeeklyCycles([
      {
        registeredSourceId: "toscane",
        retailer: "Toscane",
        allowedCategoryKeys: [pants],
        current: [],
        previous: [prior],
        earlier: [],
      },
    ]);
    assert.equal(carried[0]?.observedAt, PRIOR);
    assert.equal(carried[0]?.cycle, "initial");
    assert.notEqual(carried[0]?.observedAt, NOW);
  });

  it("projects stored category names and extraction without inventing a title or photograph", () => {
    const pants = "fr/la-collection/pantalons-grandes-tailles-c-6.htm";
    const cycle = isoWeekCycleKey(NOW);
    const canonical = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-2.htm";
    const current = observed({
      id: "93939393-9393-4939-8939-939393939393",
      familyId: "9330",
      url: canonical,
      cycleKey: cycle,
      categoryKeys: [pants],
      price: "59.95",
      acquiredAt: NOW,
      popularity: [popularity(pants, 1, 70, NOW)],
    });
    const group = {
      registeredSourceId: "toscane",
      retailer: "Toscane",
      allowedCategoryKeys: [pants],
      current: [current],
      previous: [],
      earlier: [],
      categoryNames: new Map([[pants, "Pantalons"]]),
      catalogRows: new Map([
        [
          "9330",
          [
            {
              familyId: "9330",
              productName: "Tregging uni",
              imageUrl: "http://www.toscane-boutique.fr/images/insecure.jpg",
              categoryName: "Pantalons",
              observedAt: PRIOR,
              canonicalUrl: canonical,
            },
            {
              familyId: "9330",
              productName: "Tregging uni",
              imageUrl: "https://www.toscane-boutique.fr/images/9330.jpg",
              categoryName: "Pantalons",
              observedAt: NOW,
              canonicalUrl: canonical,
            },
          ],
        ],
      ]),
    };
    const [reading] = readingsFromWeeklyCycles([group]);
    assert.equal(reading?.popularity[0]?.category, "Pantalons");
    assert.notEqual(reading?.popularity[0]?.category, "Pantalons Grandes Tailles");
    assert.equal(reading?.catalog?.productName, "Tregging uni");
    assert.equal(reading?.catalog?.imageUrl, "https://www.toscane-boutique.fr/images/9330.jpg");
    assert.equal(reading?.observedAt, NOW);
    assert.equal(reading?.cycle, "initial");
    const insecure = readingsFromWeeklyCycles([
      {
        ...group,
        catalogRows: new Map([
          [
            "9330",
            [
              {
                familyId: "9330",
                productName: "Tregging uni",
                imageUrl: "http://www.toscane-boutique.fr/images/insecure.jpg",
                categoryName: "Pantalons",
                observedAt: NOW,
                canonicalUrl: canonical,
              },
            ],
          ],
        ]),
      },
    ]);
    assert.equal(insecure[0]?.catalog?.productName, "Tregging uni");
    assert.equal(insecure[0]?.catalog?.imageUrl, null);
  });

  it("names sizes only when the stored color page confirms a size axis", () => {
    const pants = "fr/la-collection/pantalons-grandes-tailles-c-6.htm";
    const cycle = isoWeekCycleKey(NOW);
    const canonical = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-2.htm";
    const project = (sizes: string[] | null, lengths: string[] | null) => {
      const current = observed({
        id: "93939393-9393-4939-8939-939393939394",
        familyId: "9330",
        url: canonical,
        cycleKey: cycle,
        categoryKeys: [pants],
        price: "59.95",
        acquiredAt: NOW,
        popularity: [popularity(pants, 1, 60, NOW)],
      });
      const [reading] = readingsFromWeeklyCycles([
        {
          registeredSourceId: "toscane",
          retailer: "Toscane",
          allowedCategoryKeys: [pants],
          current: [current],
          previous: [],
          earlier: [],
          catalogRows: new Map([
            [
              "9330",
              [
                {
                  familyId: "9330",
                  productName: "Tregging uni",
                  imageUrl: "https://www.toscane-boutique.fr/images/9330.jpg",
                  categoryName: "Pantalons",
                  observedAt: NOW,
                  canonicalUrl: canonical,
                  sizes,
                  lengths,
                },
              ],
            ],
          ]),
        },
      ]);
      return reading;
    };
    const sized = project(["36", "38", "40", "42", "44"], null);
    assert.equal(sized?.catalog?.variantDimension, "size");
    assert.doesNotMatch(JSON.stringify(sized), /"sizes"|"lengths"/);
    assert.equal(project(["36"], ["32"])?.catalog?.variantDimension, undefined);
    assert.equal(project([], null)?.catalog?.variantDimension, undefined);
    assert.equal(project(["  "], null)?.catalog?.variantDimension, undefined);
    assert.equal(project(null, null)?.catalog?.variantDimension, undefined);
  });

  it("isolates selected categories and full-account organizations", async () => {
    const clock = createClock(NOW);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    await sharedSource(store);
    const pants = categoryKeyFromUrl(PANTALONS);
    const robes = categoryKeyFromUrl(ROBES);
    const cycle = isoWeekCycleKey(NOW);
    await store.saveWeeklyIndicator(
      observed({
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        familyId: "shared-family",
        url: COAT,
        cycleKey: cycle,
        categoryKeys: [pants],
        price: "89.00",
        acquiredAt: NOW,
        popularity: [popularity(pants, 3, 20, NOW)],
      }),
    );
    await store.saveWeeklyIndicator(
      observed({
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccd",
        familyId: "shared-family",
        url: COAT,
        cycleKey: cycle,
        categoryKeys: [robes],
        price: "89.00",
        acquiredAt: NOW,
        popularity: [popularity(robes, 8, 12, NOW)],
      }),
    );
    await store.saveWeeklyIndicator(
      observed({
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        familyId: "robes-only",
        url: DRESS,
        cycleKey: cycle,
        categoryKeys: [robes],
        price: "50.00",
        acquiredAt: NOW,
        popularity: [popularity(robes, 1, 12, NOW)],
      }),
    );
    await store.saveWeeklyIndicator(
      weeklyProductFromCachedV1({
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        familyId: "cached-family",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/jupe.htm",
        cycleKey: cycle,
        observedAt: PRIOR,
        reusedAt: NOW,
        categoryKeys: [pants],
        coverageStatus: "complete",
        colorIds: ["navy", "sand"],
        priceAmount: "49.00",
        currency: "EUR",
        createdAt: NOW,
      }),
    );
    await store.saveWeeklyIndicator(
      buildMissingProductRecord({
        id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        familyId: "missing-family",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/absent.htm",
        cycleKey: cycle,
        categoryKeys: [pants],
        coverageStatus: "complete",
        createdAt: NOW,
      }),
    );
    await store.saveWeeklyIndicator(
      weeklyProductFromFailed({
        id: "12121212-1212-4212-8212-121212121212",
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        familyId: "failed-family",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/failed.htm",
        cycleKey: cycle,
        categoryKeys: [pants],
        coverageStatus: "partial",
        createdAt: NOW,
      }),
    );
    const monitorA = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({
        name: "Pants only",
        minimum: 8,
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });
    const monitorB = await service.createMonitor({
      organizationId: ORG_B,
      userId: USER_A,
      configuration: toscaneConfiguration({
        name: "Robes only",
        minimum: 2,
        selection: { mode: "categories", categoryUrls: [ROBES] },
      }),
    });
    const left = await service.readCommercialObservations(ORG_A, monitorA.id);
    const right = await service.readCommercialObservations(ORG_B, monitorB.id);
    assert.equal(left.some((reading) => reading.productUrl.endsWith("/robe.htm")), false);
    assert.equal(right.some((reading) => reading.productUrl.endsWith("/jupe.htm")), false);
    const sharedLeft = left.find((reading) => reading.productUrl.endsWith("/manteau.htm"));
    const sharedRight = right.find((reading) => reading.productUrl.endsWith("/manteau.htm"));
    assert.deepEqual(sharedLeft?.popularity.map((item) => item.category), ["Pantalons"]);
    assert.equal(sharedLeft?.popularity[0]?.denominator, 20);
    assert.deepEqual(sharedRight?.popularity.map((item) => item.category), ["Robes"]);
    assert.equal(sharedRight?.popularity[0]?.denominator, 12);
    assert.doesNotMatch(JSON.stringify(left), /robes-c-4|Robes/);
    assert.doesNotMatch(JSON.stringify(right), /pantalons-c-6|Pantalons/);
    const cached = left.find((reading) => reading.productUrl.endsWith("/jupe.htm"));
    assert.equal(cached?.evidence, "cached");
    assert.equal(cached?.observedAt, PRIOR);
    assert.equal(cached?.breadth.colorCount, 2);
    assert.equal(cached?.availability.state, "not_confirmed");
    assert.equal(cached?.availability.available, null);
    assert.equal(cached?.assortment.status, "initial");
    const missing = left.find((reading) => reading.evidence === "missing");
    const failed = left.find((reading) => reading.evidence === "failed");
    assert.equal(missing?.availability.state, "missing");
    assert.equal(missing?.availability.unavailable, null);
    assert.equal(failed?.breadth.state, "failed");
    assert.equal(failed?.observedAt, null);

    const catalog = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Whole catalog", minimum: 3 }),
    });
    assert.deepEqual(await service.readCommercialObservations(ORG_A, catalog.id), []);
    await assert.rejects(
      () => service.readCommercialObservations(ORG_B, monitorA.id),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
  });

  it("requires Full Athena", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "free", [ORG_B]: "free" } });
    await assert.rejects(
      () => service.readCommercialObservations(ORG_A, MONITOR_A),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    assert.equal(MONITOR_B.length > 0, true);
    assert.equal(shift(NOW, 7), PRIOR);
  });

  it("does not schedule acquisition or score V2 from the V1 formula", () => {
    const projection = readFileSync("services/monitor/wsi/commercialProjection.ts", "utf8");
    const route = readFileSync("app/api/monitor/[id]/commercial/route.ts", "utf8");
    const worker = readFileSync("workers/athenaMonitorWorker.ts", "utf8");
    assert.doesNotMatch(projection, /weeklyAcquisition|intelligenceScore|deriveBestseller|fetchPage/);
    assert.doesNotMatch(route, /acquireWeekly|fetchPage/);
    assert.match(route, /NODE_ENV !== "production"/);
    assert.equal(localCommercialQaReadings(false).length, 0);
    const priorEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      assert.equal(localCommercialQaReadings(true).length, 0);
    } finally {
      process.env.NODE_ENV = priorEnv;
    }
    assert.equal(COMMERCIAL_QA_HISTORICAL_COMPARISON.qaFixture, true);
    assert.equal(localCommercialQaReadings(true).length, 13);
    assert.deepEqual(
      localCommercialQaReadings(true).map((reading) => reading.productUrl.split("/").pop()),
      [
        "qa-fixture-colour-add",
        "qa-fixture-colour-contract",
        "qa-fixture-colour-swap",
        "qa-fixture-named",
        "qa-fixture-price-rank",
        "qa-fixture-persistence",
        "qa-fixture-reappearance",
        "qa-fixture-withheld",
        "qa-fixture-badges",
        "qa-fixture-initial",
        "qa-fixture-missing",
        "qa-fixture-unconfirmed",
        "qa-fixture-comparison",
      ],
    );
    for (const reading of localCommercialQaReadings(true)) {
      assert.equal(reading.qaFixture, true);
      assert.match(reading.productUrl, /\/qa-fixture-/);
      assert.doesNotMatch(reading.productUrl, /\/(?:manteau|robe|jupe)\.htm$/);
      const category = reading.popularity[0]?.category ?? reading.productUrl.split("/").filter(Boolean).at(-2);
      assert.match(reading.productUrl, new RegExp(`/${category?.toLowerCase()}/`));
    }
    assert.equal(COMMERCIAL_QA_HISTORICAL_COMPARISON.cycle, "compared");
    assert.doesNotMatch(worker, /readCommercialObservations|commercialProjection/);
  });

  it("keeps stored Toscane readings and still presents Monitor-11 QA fixtures in development", async () => {
    const clock = createClock(NOW);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    await sharedSource(store);
    const pants = categoryKeyFromUrl(PANTALONS);
    await store.saveWeeklyIndicator(
      observed({
        id: "77777777-7777-4777-8777-777777777777",
        familyId: "live-family",
        url: COAT,
        cycleKey: isoWeekCycleKey(NOW),
        categoryKeys: [pants],
        price: "89.00",
        acquiredAt: NOW,
        popularity: [popularity(pants, 3, 20, NOW)],
      }),
    );
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({
        name: "Pants",
        minimum: 8,
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });

    const customer = await readCommercialObservations(service, monitor.id);
    assert.equal(customer.readings.length, 1);
    assert.equal(customer.readings[0]?.productUrl, COAT);
    assert.equal(customer.readings[0]?.qaFixture, undefined);
    assert.equal(
      customer.readings.some((reading) => reading.productUrl.includes("/qa-fixture-")),
      false,
    );

    const qa = await readCommercialObservations(service, monitor.id, { fixtures: true });
    const stored = qa.readings.find((reading) => reading.productUrl === COAT);
    assert.equal(stored?.qaFixture, undefined);
    assert.equal(stored?.cycle, "initial");
    assert.equal(qa.readings.filter((reading) => reading.qaFixture === true).length, 13);
    assert.equal(
      qa.readings.some((reading) => reading.colourAvailability?.some((item) => item.label === "ANTHRACITE")),
      true,
    );
    assert.equal(
      qa.readings.some((reading) => reading.sizeAvailability?.some((item) => item.label === "38")),
      true,
    );
    assert.equal(
      qa.readings.some((reading) => reading.colourEvolution?.addedLabels?.includes("BLANC")),
      true,
    );

    const queued = await service.enqueueMonitorJob({
      organizationId: ORG_A,
      monitorId: monitor.id,
      forceFresh: true,
    });
    const claimed = await service.claimNextMonitorJob();
    assert.ok(claimed);
    await service.persistMonitorObservations({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      observations: [observationDraft("9330", 4, { productUrl: COAT, productName: "Manteau" })],
    });
    await service.finalizeMonitorJob({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed.job),
    });
    const scopedCustomer = await readCommercialObservations(service, monitor.id, {
      executionJobId: queued.id,
    });
    assert.equal(
      scopedCustomer.readings.some((reading) => reading.qaFixture === true),
      false,
    );
    const scopedQa = await readCommercialObservations(service, monitor.id, {
      fixtures: true,
      executionJobId: queued.id,
    });
    const transported = JSON.parse(JSON.stringify(scopedQa)) as typeof scopedQa;
    assert.equal(transported.readings.filter((reading) => reading.qaFixture === true).length, 13);
    assert.deepEqual(
      transported.readings.filter((reading) => reading.qaFixture === true).map((reading) => reading.productUrl.split("/").pop()),
      [
        "qa-fixture-colour-add",
        "qa-fixture-colour-contract",
        "qa-fixture-colour-swap",
        "qa-fixture-named",
        "qa-fixture-price-rank",
        "qa-fixture-persistence",
        "qa-fixture-reappearance",
        "qa-fixture-withheld",
        "qa-fixture-badges",
        "qa-fixture-initial",
        "qa-fixture-missing",
        "qa-fixture-unconfirmed",
        "qa-fixture-comparison",
      ],
    );
    assert.equal(
      transported.readings.some((reading) => reading.productUrl.includes("/qa-fixture-named")),
      true,
    );
    assert.equal(
      transported.readings.some((reading) => reading.colourEvolution?.addedLabels?.includes("BLANC")),
      true,
    );

    const mixed = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [resultsCard(COAT)],
        total: 1,
        page: 1,
        pageCount: 1,
        level: "exceptional",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: 5,
        distribution: { exceptional: 1, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Pants",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: NOW,
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: transported.readings,
      }),
    );
    assert.match(mixed, /data-commercial-qa-fixtures/);
    assert.match(mixed, /QA fixture data/);
    assert.match(mixed, /Colour added: BLANC/);
    assert.match(mixed, /ANTHRACITE — 1 of 2 options available/);
    assert.match(mixed, /38 — 2 of 2 options available/);
    assert.match(mixed, /qa-fixture-named/);
    assert.ok(mixed.indexOf("data-commercial-qa-fixtures") < mixed.indexOf('data-intelligence-card="obs-coat"'));

    const priorEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const production = await readCommercialObservations(service, monitor.id, { fixtures: true });
      assert.equal(
        production.readings.some((reading) => reading.qaFixture === true),
        false,
      );
      const productionScoped = await readCommercialObservations(service, monitor.id, {
        fixtures: true,
        executionJobId: queued.id,
      });
      assert.equal(
        productionScoped.readings.some((reading) => reading.qaFixture === true),
        false,
      );
    } finally {
      process.env.NODE_ENV = priorEnv;
    }
  });
});

describe("commercial presentation", () => {
  it("renders five indicators, evidence states, and six languages from local fixtures", () => {
    const keys = Object.keys(en.monitor.commercial).sort();
    for (const messages of LANGUAGES) {
      assert.deepEqual(Object.keys(messages.monitor.commercial).sort(), keys);
      const html = renderToStaticMarkup(
        createElement(CommercialIndicators, {
          reading: COMMERCIAL_FIXTURE_INITIAL,
          copy: messages.monitor.commercial,
          locale: "en",
          layout: "row",
        }),
      );
      for (const label of [
        messages.monitor.commercial.breadth,
        messages.monitor.commercial.evolution,
        messages.monitor.commercial.availability,
        messages.monitor.commercial.popularity,
        messages.monitor.commercial.currentPrice,
      ]) {
        assert.ok(html.includes(label.replaceAll("&", "&amp;").replaceAll("'", "&#x27;")));
      }
      assert.match(html, /data-commercial-cycle="initial"/);
      assert.match(html, /grid-cols-2/);
      assert.match(html, /col-span-2/);
      assert.doesNotMatch(html, /xl:grid-cols-5/);
      assert.match(html, /data-availability-confirmed="false"/);
      assert.match(html, /data-popularity-sales="false"/);
      assert.match(html, /data-popularity-denominator="20"/);
      assert.match(html, /Pantalons/);
    }
    const initial = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: COMMERCIAL_FIXTURE_INITIAL,
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(initial, /First reading — no earlier comparable data/);
    assert.match(initial, /Current price/);
    assert.match(initial, /QA fixture data/);
    assert.match(initial, /colors or patterns/);
    assert.doesNotMatch(initial, /4 colors or patterns/);
    assert.match(initial, /2 of 5 observed product options available/);
    assert.match(initial, /1 observed product option has an unknown state/);
    assert.match(initial, /1 observed product option has conflicting availability/);
    assert.doesNotMatch(initial, /0 unavailable|0 unknown|0 conflicting|Color-card/);
    assert.match(initial, /does not establish actual stock quantities/);
    assert.match(initial, /Not verified sales/);
    assert.doesNotMatch(initial, /added|removed/);
    const missing = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: COMMERCIAL_FIXTURE_MISSING,
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(missing, /data-evidence="missing"/);
    assert.match(missing, /Information unavailable/);
    assert.equal(missing.match(/Information unavailable/g)?.length, 1);
    assert.doesNotMatch(missing, /data-metric-tile/);
    assert.doesNotMatch(missing, /0 available/);
    const unconfirmed = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: COMMERCIAL_FIXTURE_UNCONFIRMED,
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(unconfirmed, /data-indicator-status="not_confirmed"/);
    assert.match(unconfirmed, /Availability not confirmed/);
    assert.doesNotMatch(unconfirmed, /available ·/);
    assert.equal(COMMERCIAL_VISUAL_FIXTURES.length, 12);
    const synthetic = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: COMMERCIAL_QA_HISTORICAL_COMPARISON,
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(synthetic, /QA fixture data/);
    assert.match(synthetic, /data-qa-fixture="true"/);
    assert.match(synthetic, /79\.00 EUR/);
    assert.match(synthetic, /89\.00 EUR/);
    assert.equal(synthetic.match(/79\.00/g)?.length, 1);
    assert.equal(synthetic.match(/89\.00/g)?.length, 1);
    assert.doesNotMatch(synthetic, /Reduced from/);
    assert.match(synthetic, /data-breadth-count="4"/);
    assert.match(synthetic, /data-availability-bar/);
    assert.match(synthetic, /data-price-delta="-10.00"/);
    assert.match(synthetic, /data-directional-note/);
    assert.match(synthetic, /Observed change, not a forecast/);
    assert.match(initial, /grid-cols-2/);
    assert.match(initial, /data-breadth-count="4"/);
    assert.match(initial, /data-availability-bar/);
    assert.doesNotMatch(initial, /data-price-delta/);
    assert.doesNotMatch(initial, /data-directional-note/);
  });

  it("covers Monitor-11 commercial QA fixtures without exposing synthetic evidence in production", () => {
    const render = (reading: (typeof COMMERCIAL_VISUAL_FIXTURES)[number]) =>
      renderToStaticMarkup(
        createElement(CommercialIndicators, {
          reading,
          copy: en.monitor.commercial,
          locale: "en",
        }),
      );
    const added = render(COMMERCIAL_FIXTURE_COLOUR_ADD);
    assert.match(added, /QA fixture data/);
    assert.match(added, /Colour added: BLANC/);
    assert.match(added, /3 options added/);
    const contracted = render(COMMERCIAL_FIXTURE_COLOUR_CONTRACT);
    assert.match(contracted, /Colour removed: MARINE/);
    const swapped = render(COMMERCIAL_FIXTURE_COLOUR_SWAP);
    assert.match(swapped, /Colour added: BLANC/);
    assert.match(swapped, /Colour removed: MARINE/);
    const named = render(COMMERCIAL_FIXTURE_NAMED);
    assert.match(named, /ANTHRACITE — 1 of 2 options available/);
    assert.match(named, /38 — 2 of 2 options available/);
    assert.match(named, /1 size added|Size added|sizes added/i);
    const priceRank = render(COMMERCIAL_FIXTURE_PRICE_RANK);
    assert.match(priceRank, /99\.00 EUR/);
    assert.match(priceRank, /89\.00 EUR/);
    assert.match(priceRank, /data-price-delta="\+10.00"/);
    assert.match(priceRank, /data-popularity-direction="down"/);
    assert.match(priceRank, /Among the highest-positioned listings across 3 comparable weekly observations/);
    const persistence = render(COMMERCIAL_FIXTURE_PERSISTENCE);
    assert.match(persistence, /ANTHRACITE \/ 38: unavailable in 3 comparable weekly observations\./);
    assert.match(persistence, /MARINE \/ 40: availability changed repeatedly across comparable weekly observations\./);
    const withheld = render(COMMERCIAL_FIXTURE_WITHHELD);
    assert.match(withheld, /QA fixture data/);
    assert.doesNotMatch(withheld, /Colour added:/);
    assert.doesNotMatch(withheld, /Colour removed:/);
    const badges = commercialCardFaceBadges({ commercial: COMMERCIAL_FIXTURE_BADGES });
    assert.equal(badges.length <= 3, true);
    assert.equal(badges.length, 3);
    const lifecycleHtml = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "qa-reappearance",
          sourceId: "toscane",
          retailer: "Toscane",
          productName: "QA fixture",
          category: "Robes",
          priceAmount: "59.00",
          currency: "EUR",
          observedAt: COMMERCIAL_FIXTURE_REAPPEARANCE.observedAt,
          productUrl: COMMERCIAL_FIXTURE_REAPPEARANCE.productUrl,
          imageUrl: null,
          score: null,
          changes: [],
          lifecycle: COMMERCIAL_FIXTURE_REAPPEARANCE.lifecycle,
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        commercial: COMMERCIAL_FIXTURE_REAPPEARANCE,
        commercialCopy: en.monitor.commercial,
        lifecycleCopy: en.monitor.intelligence.lifecycle,
        cardFaceCopy: en.monitor.intelligence.cardFace,
      }),
    );
    assert.match(lifecycleHtml, /QA fixture data/);
    assert.match(lifecycleHtml, /data-qa-fixture-label/);
    assert.match(lifecycleHtml, /data-lifecycle-reappearance="true"/);
    assert.match(lifecycleHtml, /Commercial insights/);
    assert.match(lifecycleHtml, /data-supporting-details/);
    const priorEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      assert.equal(localCommercialQaReadings(true).length, 0);
    } finally {
      process.env.NODE_ENV = priorEnv;
    }
  });

  it("keeps V1 scores and shows weekly readings the score selection does not include", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [resultsCard(COMMERCIAL_FIXTURE_INITIAL.productUrl)],
        total: 1,
        page: 1,
        pageCount: 1,
        level: "exceptional",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: 5,
        distribution: { exceptional: 1, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Pants",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: NOW,
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: COMMERCIAL_VISUAL_FIXTURES,
      }),
    );
    assert.match(html, /data-score="5"/);
    assert.match(html, /Athena Bestseller Score/);
    assert.match(html, /data-opportunity-count="1"/);
    assert.match(html, /data-score-tier="5"/);
    assert.match(html, /Colours &amp; patterns|Colours & patterns/);
    assert.doesNotMatch(html, /data-commercial-outside/);
    assert.doesNotMatch(html, /Weekly observations outside the current score selection/);
    assert.match(html, /data-commercial-qa-fixtures/);
    assert.ok(html.indexOf("data-commercial-qa-fixtures") < html.indexOf('data-intelligence-card="obs-coat"'));
    const coatStart = html.indexOf('data-intelligence-card="obs-coat"');
    const coat = html.slice(coatStart, html.indexOf("data-results-pagination"));
    assert.match(coat, /data-v1-score="present"/);
    assert.match(coat, /Pantalons/);
    assert.match(coat, /data-commercial-indicators/);
    assert.match(coat, /data-metric-tile="breadth"/);
    const fixtures = html.slice(html.indexOf("data-commercial-qa-fixtures"), html.indexOf("data-score-distribution"));
    assert.match(fixtures, /data-intelligence-card=/);
    assert.match(fixtures, /data-commercial-indicators/);
    assert.match(fixtures, /Information unavailable/);
    assert.match(fixtures, /Availability not confirmed/);
    assert.match(fixtures, /QA fixture data/);
    assert.match(fixtures, /Robes/);
    assert.match(fixtures, /Jupes/);
    assert.doesNotMatch(fixtures, /data-score="5"/);
  });

  it("attaches weekly indicators to a scored card by family when the color page differs", () => {
    const scored = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm";
    const weekly = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-2.htm";
    const reading = {
      ...COMMERCIAL_FIXTURE_INITIAL,
      qaFixture: undefined,
      productUrl: weekly,
      observedAt: "2026-12-09T20:10:38.245Z",
      catalog: {
        productName: "Tregging uni",
        imageUrl: "https://www.toscane-boutique.fr/images/9330.jpg",
        category: "Pantalons",
      },
    };
    const card = resultsCard(scored);
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [card],
        total: 1,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 1, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Toscane",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: "2026-12-09T20:10:38.245Z",
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: [reading],
        analysisPicks: [],
        analysisWatching: [
          {
            ...reading,
            productUrl: "https://www.toscane-boutique.fr/fr/chemisiers/toscane/chemise-flockee-p-7343-coul-38.htm",
            catalog: {
              productName: "Chemise flockée",
              imageUrl: "https://www.toscane-boutique.fr/images/7343.jpg",
              category: "Chemisiers & Tuniques",
            },
          },
        ],
      }),
    );
    const scoredCard = html.slice(html.indexOf('data-intelligence-card="obs-coat"'), html.indexOf("data-results-pagination"));
    assert.match(scoredCard, /data-commercial-indicators/);
    assert.match(scoredCard, /data-metric-tile="breadth"/);
    assert.match(scoredCard, /data-metric-tile="popularity"/);
    assert.match(scoredCard, /data-commercial-observed/);
    assert.match(scoredCard, /2026/);
    assert.ok(html.indexOf("data-results-pagination") < html.indexOf("data-also-worth-watching"));
    const watching = html.slice(html.indexOf("data-also-worth-watching"));
    assert.match(watching, /Chemise flockée/);
    assert.match(watching, /https:\/\/www\.toscane-boutique\.fr\/images\/7343\.jpg/);
    assert.doesNotMatch(watching, /Chemise Flockee/);
    assert.match(watching, /Why Athena is watching/);
    assert.match(watching, /#3 out of 20 colour listings/);
    assert.match(watching, /Ranked #3 in the retailer(?:&#x27;|')s popularity ranking\./);
    assert.match(watching, /Available in four colors or patterns, with two of five observed product options available\./);
    assert.match(watching, /One observed product option has an unknown state\./);
    assert.match(watching, /One observed product option has conflicting availability\./);
    assert.doesNotMatch(watching, /3rd in retailer popularity ranking/);
    const headerAt = watching.indexOf("data-watching-recommendation");
    const portraitAt = watching.indexOf("data-product-portrait");
    const cardAt = watching.indexOf("data-intelligence-card");
    assert.ok(cardAt >= 0 && headerAt > cardAt && portraitAt > headerAt);
    assert.match(watching, /data-popularity-denominator="20"/);
    assert.match(watching, /Retailer ranking of colour listings/);
    assert.doesNotMatch(watching, /Color-card|0 unavailable/);
  });

  it("keeps unmatched real weekly readings out of the scored grid", () => {
    const scoredUrl = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm";
    const card = resultsCard(scoredUrl);
    const matched = realWeeklyReading(
      "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-2.htm",
      "Tregging uni",
      "Pantalons",
    );
    const unmatched = realWeeklyReading(
      "https://www.toscane-boutique.fr/fr/robes/unmatched-real-weekly",
      "Unmatched Real Weekly",
      "Robes",
      8,
    );
    const watches = ["Pantalons", "Robes", "Jupes", "Manteaux", "Vestes", "Chemisiers"].map((category, index) =>
      realWeeklyReading(
        `https://www.toscane-boutique.fr/fr/${category.toLowerCase()}/watching-${index + 1}`,
        `Watching ${index + 1}`,
        category,
      ),
    );
    const latest = renderCommercialGrid({
      execution: "latest",
      card,
      readings: [matched, unmatched, COMMERCIAL_FIXTURE_MISSING],
      picks: [{ result: card, reading: matched }],
      watching: watches,
    });
    assert.ok(latest.indexOf("data-athena-picks") < latest.indexOf("data-score-distribution"));
    assert.match(latest, /data-athena-pick="obs-coat"/);
    assert.match(latest, /data-reset-filters/);
    assert.match(latest, /data-source-filter/);
    assert.match(latest, /data-category-filter/);
    const fixtures = latest.slice(latest.indexOf("data-commercial-qa-fixtures"), latest.indexOf("data-athena-picks"));
    assert.match(fixtures, /data-qa-fixture-group-label/);
    assert.match(fixtures, /QA fixture data/);
    assert.match(fixtures, /qa-fixture-missing/);
    const list = latest.slice(latest.indexOf("data-intelligence-list"), latest.indexOf("data-results-pagination"));
    assert.equal(list.match(/data-intelligence-card=/g)?.length, 1);
    assert.match(list, /data-intelligence-card="obs-coat"/);
    assert.match(list, /data-commercial-indicators/);
    assert.match(list, /data-v1-score="present"/);
    assert.doesNotMatch(list, /data-v1-score="absent"|qa-fixture-missing|QA fixture data/);
    assert.doesNotMatch(list, /unmatched-real-weekly|Watching 1/);
    assert.ok(latest.indexOf("data-commercial-qa-fixtures") < latest.indexOf("data-intelligence-list"));
    assert.ok(latest.indexOf("data-intelligence-list") < latest.indexOf("data-results-pagination"));
    assert.ok(latest.indexOf("data-results-pagination") < latest.indexOf("data-also-worth-watching"));
    const watching = latest.slice(latest.indexOf("data-also-worth-watching"));
    assert.match(watching, /data-watching-count="6"/);
    assert.equal(watching.match(/data-watching-order=/g)?.length, 6);
    for (const index of [1, 2, 3, 4, 5, 6]) {
      assert.match(watching, new RegExp(`Watching ${index}`));
      assert.doesNotMatch(list, new RegExp(`watching-${index}`));
    }
    assert.doesNotMatch(watching, /unmatched-real-weekly|qa-fixture-missing/);
    const quiet = renderCommercialGrid({
      execution: "latest",
      card,
      readings: [matched, unmatched, COMMERCIAL_FIXTURE_MISSING],
      picks: [{ result: card, reading: matched }],
      watching: [],
    });
    assert.doesNotMatch(quiet, /data-also-worth-watching|Also Worth Watching/);
    assert.match(quiet, /data-athena-picks/);
    assert.match(quiet, /qa-fixture-missing/);
    assert.match(quiet, /data-commercial-qa-fixtures/);
    assert.doesNotMatch(quiet, /unmatched-real-weekly/);
    const historical = renderCommercialGrid({
      execution: "historical",
      card,
      readings: [matched, unmatched, COMMERCIAL_FIXTURE_MISSING],
      picks: [{ result: card, reading: matched }],
      watching: watches,
    });
    assert.doesNotMatch(historical, /data-athena-picks|data-also-worth-watching/);
    assert.match(historical, /data-intelligence-card="obs-coat"/);
    assert.match(historical, /data-commercial-indicators/);
    assert.match(historical, /qa-fixture-missing/);
    assert.match(historical, /data-commercial-qa-fixtures/);
    assert.match(historical, /data-results-pagination/);
    assert.match(historical, /data-reset-filters/);
    assert.doesNotMatch(historical, /unmatched-real-weekly|Watching 1/);
  });

  it("renders all Monitor-11 QA fixture cards before a full page of genuine execution products", () => {
    const genuine = Array.from({ length: 24 }, (_, index) => {
      const url = `https://www.toscane-boutique.fr/fr/pantalons/toscane/produit-p-${9100 + index}-coul-1.htm`;
      return {
        ...resultsCard(url),
        observationId: `obs-${index}`,
        productName: index === 0 ? "Tregging uni" : index === 1 ? "Chemise avec boutons noeuds" : `Genuine product ${index + 1}`,
      };
    });
    const watching = ["Pantalons", "Pantalons", "Pantalons", "Robes", "Jupes", "Chemisiers"].map((category, index) =>
      realWeeklyReading(
        `https://www.toscane-boutique.fr/fr/${category.toLowerCase()}/watching-${index + 1}`,
        `Watching ${index + 1}`,
        category,
        index + 1,
      ),
    );
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: genuine,
        total: 80,
        page: 1,
        pageCount: 4,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 24, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Toscane",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: NOW,
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: JSON.parse(JSON.stringify([...localCommercialQaReadings(true), ...watching])),
        analysisWatching: watching,
      }),
    );
    const fixtures = html.slice(html.indexOf("data-commercial-qa-fixtures"), html.indexOf("data-intelligence-list"));
    const list = html.slice(html.indexOf("data-intelligence-list"), html.indexOf("data-results-pagination"));
    assert.match(html, /data-qa-fixture-group-label/);
    assert.match(html, /data-qa-fixture-count="13"/);
    assert.match(html, /data-qa-fixture-count-label="true">13</);
    assert.match(fixtures, /QA fixture data/);
    assert.equal(fixtures.match(/data-qa-fixture-card="true"/g)?.length, 13);
    assert.ok(fixtures.indexOf("qa-fixture-colour-add") < fixtures.indexOf("qa-fixture-initial"));
    assert.ok(fixtures.indexOf("qa-fixture-badges") < fixtures.indexOf("qa-fixture-comparison"));
    assert.equal(list.match(/data-intelligence-card=/g)?.length, 24);
    assert.ok(html.indexOf("data-commercial-qa-fixtures") < html.indexOf("Tregging uni"));
    assert.ok(html.indexOf("data-qa-fixture-group-label") < html.indexOf("data-intelligence-list"));
    assert.match(fixtures, /data-supporting-details/);
    assert.match(fixtures, /Commercial insights/);
    assert.match(list, /Tregging uni/);
    assert.match(list, /Chemise avec boutons noeuds/);
    assert.doesNotMatch(list, /qa-fixture-|QA fixture data/);
    for (const url of [
      "qa-fixture-colour-add",
      "qa-fixture-colour-contract",
      "qa-fixture-colour-swap",
      "qa-fixture-named",
      "qa-fixture-price-rank",
      "qa-fixture-persistence",
      "qa-fixture-reappearance",
      "qa-fixture-withheld",
      "qa-fixture-badges",
    ]) {
      assert.match(fixtures, new RegExp(url));
      assert.doesNotMatch(list, new RegExp(url));
    }
    assert.match(fixtures, /Colour added: BLANC/);
    assert.match(fixtures, /Colour removed: MARINE/);
    assert.match(fixtures, /ANTHRACITE — 1 of 2 options available/);
    assert.match(fixtures, /38 — 2 of 2 options available/);
    assert.match(fixtures, /data-price-delta="\+10.00"/);
    assert.match(fixtures, /data-popularity-direction="down"/);
    assert.match(fixtures, /ANTHRACITE \/ 38: unavailable in 3 comparable weekly observations\./);
    assert.match(fixtures, /MARINE \/ 40: availability changed repeatedly across comparable weekly observations\./);
    assert.match(fixtures, /data-lifecycle-reappearance="true"/);
    assert.doesNotMatch(html.slice(html.indexOf("data-also-worth-watching")), /qa-fixture-/);
    const production = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: genuine,
        total: 80,
        page: 1,
        pageCount: 4,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 24, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Toscane",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: NOW,
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: watching,
        analysisWatching: watching,
      }),
    );
    assert.doesNotMatch(production, /data-commercial-qa-fixtures|QA fixture data|qa-fixture-/);
    assert.match(production, /Tregging uni/);
  });

  it("adds comparable weekly changes to Market Evolution and leaves the first cycle unmarked", () => {
    const html = renderToStaticMarkup(
      createElement(MarketEvolution, {
        copy: en.monitor,
        locale: "en",
        event: "",
        score: "",
        page: 1,
        pageCount: 1,
        onEvent: () => undefined,
        onScore: () => undefined,
        onPage: () => undefined,
        commercialReadings: [COMMERCIAL_FIXTURE_COMPARED, COMMERCIAL_FIXTURE_UNCONFIRMED],
        evolution: {
          compatible: true,
          comprehensive: true,
          historicalComparisonAvailable: true,
          scoreType: "BESTSELLER_SCORE",
          methodologyVersion: 1,
          derivation: "read_time_current_methodology",
          historicallyStored: false,
          methodologyCompatible: true,
          reason: null,
          earlierAt: PRIOR,
          laterAt: NOW,
          monitorName: "Pants",
          sources: [{ sourceId: "toscane", retailer: "Toscane", comparable: true, reason: null, scoreComparison: "full" }],
          limitations: [],
          counts: {
            risingSignals: 1,
            decliningSignals: 0,
            newOpportunities: 0,
            noLongerQualifying: 0,
            stableSignals: 0,
            newlyObserved: 0,
            noLongerObserved: 0,
            priceChanges: 1,
          },
          products: [
            {
              key: "coat",
              sourceId: "toscane",
              retailer: "Toscane",
              productName: "Pantalon",
              category: "Pantalons",
              earlierPriceAmount: "89.00",
              laterPriceAmount: "79.00",
              currency: "EUR",
              productUrl: COMMERCIAL_FIXTURE_COMPARED.productUrl,
              imageUrl: null,
              earlierScore: {
                scoreType: "BESTSELLER_SCORE",
                methodologyVersion: 1,
                score: 3,
                maximumScore: 5,
                classificationKey: "emerging",
                derivation: "read_time_current_methodology",
              },
              laterScore: {
                scoreType: "BESTSELLER_SCORE",
                methodologyVersion: 1,
                score: 5,
                maximumScore: 5,
                classificationKey: "exceptional",
                derivation: "read_time_current_methodology",
              },
              events: ["rising_signal"],
              direction: "up",
            },
            {
              key: "skirt",
              sourceId: "toscane",
              retailer: "Toscane",
              productName: "Jupe",
              category: "Jupes",
              earlierPriceAmount: null,
              laterPriceAmount: "49.00",
              currency: "EUR",
              productUrl: COMMERCIAL_FIXTURE_UNCONFIRMED.productUrl,
              imageUrl: null,
              earlierScore: null,
              laterScore: {
                scoreType: "BESTSELLER_SCORE",
                methodologyVersion: 1,
                score: 3,
                maximumScore: 5,
                classificationKey: "emerging",
                derivation: "read_time_current_methodology",
              },
              events: ["newly_observed"],
              direction: null,
            },
          ],
        },
      }),
    );
    assert.match(html, /data-score="5"/);
    assert.match(html, /data-score="3"/);
    assert.match(html, /data-weekly-comparable="true"/);
    assert.match(html, /data-assortment-direction="changed"/);
    assert.match(html, /1 option added/);
    assert.doesNotMatch(html, /1 added, 0 removed/);
    assert.match(html, /data-price-delta="-10.00"/);
    assert.doesNotMatch(html, /Reduced from/);
    assert.match(html, /data-popularity-direction="up"/);
    assert.match(html, /data-popularity-prior="5"/);
    assert.match(html, /data-weekly-initial="true"/);
    const initialBlock = html.slice(html.indexOf('data-weekly-initial="true"'));
    assert.doesNotMatch(initialBlock, /added|Reduced from|→/);
    const compared = html.slice(html.indexOf('data-evolution-product="coat"'), html.indexOf('data-evolution-product="skirt"'));
    assert.match(compared, /data-commercial-indicators/);
    assert.match(compared, /data-v1-score="present"/);
  });

  it("renders a QA fixture inside a product card when that product has no V1 score", () => {
    const html = renderToStaticMarkup(
      createElement(MarketEvolution, {
        copy: en.monitor,
        locale: "en",
        event: "",
        score: "",
        page: 1,
        pageCount: 1,
        onEvent: () => undefined,
        onScore: () => undefined,
        onPage: () => undefined,
        commercialReadings: [COMMERCIAL_QA_HISTORICAL_COMPARISON],
        evolution: {
          compatible: true,
          comprehensive: true,
          historicalComparisonAvailable: true,
          scoreType: "BESTSELLER_SCORE",
          methodologyVersion: 1,
          derivation: "read_time_current_methodology",
          historicallyStored: false,
          methodologyCompatible: true,
          reason: null,
          earlierAt: PRIOR,
          laterAt: NOW,
          monitorName: "Pants",
          sources: [{ sourceId: "toscane", retailer: "Toscane", comparable: true, reason: null, scoreComparison: "full" }],
          limitations: [],
          counts: {
            risingSignals: 0,
            decliningSignals: 0,
            newOpportunities: 0,
            stableSignals: 0,
            newlyObserved: 0,
            noLongerObserved: 0,
            noLongerQualifying: 0,
            priceChanges: 0,
          },
          products: [],
        },
      }),
    );
    const card = html.slice(html.indexOf("data-evolution-product="));
    assert.match(card, /data-v1-score="absent"/);
    assert.match(card, /data-score="none"/);
    assert.match(card, /data-commercial-indicators/);
    assert.match(card, /data-breadth-count="4"/);
    assert.match(card, /QA fixture data/);
    assert.match(card, /col-span-2/);
    assert.doesNotMatch(card, /xl:grid-cols-5/);
    assert.match(html, /No qualifying score/);
    assert.doesNotMatch(html, /data-commercial-qa-fixture/);
    assert.doesNotMatch(html, /data-commercial-outside/);
  });
});
