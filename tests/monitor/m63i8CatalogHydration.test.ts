/**
 * M6.3I8 private catalog hydration and Athena Picks comparability.
 * Synthetic fixtures only. No retailer requests and no weekly rewrites.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import {
  athenaPicksShortlist,
  alsoWorthWatching,
  validatedPopularity,
  type PickEntry,
} from "../../lib/monitor/athenaPicks";
import { watchingRecommendation } from "../../lib/monitor/commercialLanguage";
import {
  assertPublicCommercialReading,
  commercialJoinKey,
  type CommercialReading,
} from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { humanCategoryLabel } from "../../lib/monitor/monitorDashboard";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import {
  MONITOR_ADAPTER_VERSION,
  MONITOR_PUBLIC_SCHEMA_VERSION,
  type SharedPublicObservation,
} from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import {
  POPULARITY_GRANULARITY,
  isoWeekCycleKey,
  weeklyProductFromObserved,
} from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, ORG_B, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const BREAL_CATEGORY = "https://www.breal.net/jupes-femme-sc_010400";
const BONOBO_CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const TOSCANE_CATEGORY = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const START = "2026-12-10T20:30:00.000Z";
const BREADCRUMB = "Vêtements Femme > Jupes Femme > Jupes Longues Femme";
const SCOPE = categoryKeyFromUrl(BREAL_CATEGORY);
const PRIVATE_WEEKLY_WRITES = "ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES";

function configuration(sourceId: "breal" | "bonobo", websiteUrl: string, categoryUrl: string) {
  return {
    version: 1 as const,
    name: sourceId,
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId,
        websiteUrl,
        selection: { mode: "categories" as const, categoryUrls: [categoryUrl] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 1 },
  };
}

function skuUrl(host: string, slug: string, familyId: string): string {
  return `https://${host}/${slug}-${familyId}0100.html`;
}

function sizes() {
  return ["36", "38", "40", "42", "44"].map((optionId) => ({
    colorId: "0100",
    optionId,
    lengthId: null,
    state: "AVAILABLE" as const,
  }));
}

function brealObservation(input: {
  familyId: string;
  slug: string;
  name: string | null;
  imageUrl: string | null;
  position: number;
  price?: string;
}) {
  return {
    sourceId: "breal",
    familyId: input.familyId,
    productUrl: skuUrl("www.breal.net", input.slug, input.familyId),
    categoryUrl: BREAL_CATEGORY,
    productName: input.name,
    category: BREADCRUMB,
    priceAmount: input.price ?? "39.99",
    currency: "EUR",
    colorPatternIds: ["0100"],
    colorPatternNames: ["NOIR"],
    distinctVariationCount: 1,
    thresholdMatch: false,
    sizes: ["36", "38", "40", "42", "44"],
    lengths: null,
    imageUrl: input.imageUrl,
    observedAt: START,
    variants: sizes(),
    popularity: {
      ruleId: "Meilleures_ventes",
      sortConfirmed: true,
      denominator: 105,
      enumeratedCards: 105,
      position: input.position,
      complete: true,
    },
  };
}

function completeReport(categoryUrl: string) {
  return {
    categoryUrl,
    reason: "natural_end",
    pagesRead: 1,
    declaredListingCount: 105,
    enumeratedProductLinks: 105,
    naturalEnd: true,
    safetyBoundHit: false,
    accessDenied: false,
  };
}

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

function score(value: 3 | 4 | 5): CustomerIntelligenceResult["score"] {
  return {
    scoreType: "BESTSELLER_SCORE",
    methodologyVersion: 1,
    score: value,
    maximumScore: 5,
    classificationKey: value === 5 ? "exceptional" : value === 4 ? "strong" : "emerging",
    derivation: "read_time_current_methodology",
  };
}

function pick(
  id: string,
  value: 3 | 4 | 5,
  reading: CommercialReading | null,
  category = "Pantalons",
  sourceId = "toscane",
  categoryIds?: readonly string[],
): PickEntry {
  const result: CustomerIntelligenceResult = {
    observationId: id,
    sourceId,
    retailer: sourceId,
    productName: id,
    category,
    priceAmount: "39.99",
    currency: "EUR",
    observedAt: START,
    productUrl: reading?.productUrl ?? null,
    imageUrl: null,
    score: score(value),
    changes: [],
  };
  return { result, reading, ...(categoryIds ? { categoryIds } : {}) };
}

function positionOf(reading: CommercialReading): number | null {
  return validatedPopularity(reading)[0]?.position ?? null;
}

describe("M6.3I8 private catalog and ranking universe", { concurrency: false }, () => {
  it("hydrates the selected execution and orders the full equal-score pool", async () => {
    await withPrivateWeeklyWrites(async () => {
      const clock = createClock(START);
      const { service, store, calls } = createFoundation({
        clock,
        plans: { [ORG_A]: "full", [ORG_B]: "full" },
      });
      const monitor = await service.createMonitor({
        organizationId: ORG_A,
        userId: USER_A,
        configuration: configuration("breal", "https://www.breal.net/", BREAL_CATEGORY),
      });
      const source = await service.resolveSharedWebsite(ORG_A, "https://www.breal.net/");
      const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
      const products = [
        brealObservation({
          familyId: "3612512271051",
          slug: "jupe-a-paillettes-noir-femme",
          name: "Jupe à paillettes noir femme",
          imageUrl: "https://www.breal.net/dw/image/jupe-paillettes.jpg?sw=800",
          position: 1,
        }),
        brealObservation({
          familyId: "3612511000002",
          slug: "jupe-score-trois",
          name: "Jupe score trois",
          imageUrl: "https://www.breal.net/dw/image/jupe-score.jpg",
          position: 2,
        }),
        brealObservation({
          familyId: "3612511000003",
          slug: "jupe-position-trois",
          name: "Jupe position trois",
          imageUrl: "https://www.breal.net/dw/image/jupe-3.jpg",
          position: 3,
        }),
        brealObservation({
          familyId: "3612511000004",
          slug: "jupe-position-quatre",
          name: "Jupe position quatre",
          imageUrl: "https://www.breal.net/dw/image/jupe-4.jpg",
          position: 4,
        }),
        brealObservation({
          familyId: "3612514272021",
          slug: "jupe-jacquard-marron-femme",
          name: "Jupe jacquard marron femme",
          imageUrl: "https://www.breal.net/dw/image/jupe-marron.jpg",
          position: 5,
        }),
        brealObservation({
          familyId: "3612514272020",
          slug: "jupe-jacquard-noir-femme",
          name: "Jupe jacquard noir femme",
          imageUrl: "https://www.breal.net/dw/image/jupe-noir.jpg",
          position: 6,
        }),
        brealObservation({
          familyId: "3612511000016",
          slug: "jupe-position-seize",
          name: "Jupe position seize",
          imageUrl: "https://www.breal.net/dw/image/jupe-16.jpg",
          position: 16,
        }),
        brealObservation({
          familyId: "3612511000031",
          slug: "jupe-position-trente-et-un",
          name: "Jupe position trente et un",
          imageUrl: "https://www.breal.net/dw/image/jupe-31.jpg",
          position: 31,
        }),
        brealObservation({
          familyId: "3612511000033",
          slug: "jupe-position-trente-trois",
          name: "Jupe position trente trois",
          imageUrl: "https://www.breal.net/dw/image/jupe-33.jpg",
          position: 33,
        }),
        brealObservation({
          familyId: "3612511000099",
          slug: "jupe-sans-visuel",
          name: null,
          imageUrl: null,
          position: 50,
        }),
      ];
      const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.ingestMonitorCompanionBatch({
        token: issued.token,
        jobId: job.id,
        batchId: "breal-week",
        extensionVersion: "0.4.1",
        observations: products,
      });
      const finished = await service.finishMonitorCompanionCollection({
        token: issued.token,
        jobId: job.id,
        report: { outcome: "completed_category", categories: [completeReport(BREAL_CATEGORY)] },
      });
      assert.equal(finished.status, "completed");

      const borrowed: SharedPublicObservation = {
        id: "12121212-1212-4121-8121-121212121212",
        sourceId: source.id,
        registeredSourceId: "breal",
        familyId: "3612512271051",
        adapterId: source.adapterId,
        adapterVersion: MONITOR_ADAPTER_VERSION,
        schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
        productName: "Public borrowed title",
        canonicalUrl: skuUrl("www.breal.net", "jupe-a-paillettes-noir-femme", "3612512271051"),
        priceAmount: "1.00",
        currency: "EUR",
        colorPatternIds: ["0100"],
        colorPatternNames: ["NOIR"],
        distinctVariationCount: 1,
        sizes: ["36"],
        lengths: null,
        imageUrl: "https://www.breal.net/dw/image/public-borrowed.jpg",
        categoryName: "Public category",
        observedAt: START,
        provenance: {
          version: 1,
          adapterId: source.adapterId,
          adapterVersion: MONITOR_ADAPTER_VERSION,
          schemaVersion: MONITOR_PUBLIC_SCHEMA_VERSION,
          categoryIds: [SCOPE],
          channel: "server",
        },
        contentKey: "public-borrowed-paillettes",
        createdAt: START,
      };
      await store.savePublicObservation(borrowed);

      const later = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.ingestMonitorCompanionBatch({
        token: issued.token,
        jobId: later.id,
        batchId: "breal-later",
        extensionVersion: "0.4.1",
        observations: [
          brealObservation({
            familyId: "3612512271051",
            slug: "jupe-a-paillettes-noir-femme",
            name: "Later execution title",
            imageUrl: "https://www.breal.net/dw/image/later-execution.jpg",
            position: 1,
            price: "12.00",
          }),
        ],
      });
      const laterFinished = await service.finishMonitorCompanionCollection({
        token: issued.token,
        jobId: later.id,
        report: { outcome: "completed_category", categories: [completeReport(BREAL_CATEGORY)] },
      });
      assert.equal(laterFinished.status, "completed");

      const otherMonitor = await service.createMonitor({
        organizationId: ORG_B,
        userId: USER_B,
        configuration: configuration("breal", "https://www.breal.net/", BREAL_CATEGORY),
      });
      const foreign = await service.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B });
      const foreignJob = await service.enqueueBrowserCompanionJob({
        organizationId: ORG_B,
        monitorId: otherMonitor.id,
      });
      await service.ingestMonitorCompanionBatch({
        token: foreign.token,
        jobId: foreignJob.id,
        batchId: "breal-foreign",
        extensionVersion: "0.4.1",
        observations: [
          brealObservation({
            familyId: "3612518888888",
            slug: "jupe-autre-enseigne",
            name: "Other organization title",
            imageUrl: "https://www.breal.net/dw/image/other-org.jpg",
            position: 9,
          }),
        ],
      });
      await service.finishMonitorCompanionCollection({
        token: foreign.token,
        jobId: foreignJob.id,
        report: { outcome: "completed_category", categories: [completeReport(BREAL_CATEGORY)] },
      });

      const cycle = isoWeekCycleKey(START);
      const storedBefore = JSON.stringify(await store.listWeeklyProductIndicators(source.id, cycle, ORG_A));
      calls.splice(0, calls.length);
      const first = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
      const second = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
      assert.deepEqual(second, first);
      assert.equal(calls.filter((call) => call.startsWith("listObservations:")).length, 2);
      calls.splice(0, calls.length);
      await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
      assert.deepEqual(calls.filter((call) => call.startsWith("listObservations:")), [`listObservations:${ORG_A}`]);
      assert.equal(JSON.stringify(await store.listWeeklyProductIndicators(source.id, cycle, ORG_A)), storedBefore);
      assert.equal(storedBefore.includes("Jupe à paillettes"), false);
      assert.equal(storedBefore.includes("jupe-paillettes.jpg"), false);
      assert.equal((await store.listPublicObservations(source.id)).length, 1);

      const byPosition = new Map(first.map((item) => [positionOf(item.reading), item.reading]));
      const watched = [1, 5, 6].map((position) => byPosition.get(position));
      assert.deepEqual(
        watched.map((reading) => reading?.catalog?.productName),
        ["Jupe à paillettes noir femme", "Jupe jacquard marron femme", "Jupe jacquard noir femme"],
      );
      assert.deepEqual(
        watched.map((reading) => reading?.catalog?.imageUrl),
        [
          "https://www.breal.net/dw/image/jupe-paillettes.jpg?sw=800",
          "https://www.breal.net/dw/image/jupe-marron.jpg",
          "https://www.breal.net/dw/image/jupe-noir.jpg",
        ],
      );
      assert.deepEqual(
        watched.map((reading) => reading?.productUrl),
        [
          skuUrl("www.breal.net", "jupe-a-paillettes-noir-femme", "3612512271051"),
          skuUrl("www.breal.net", "jupe-jacquard-marron-femme", "3612514272021"),
          skuUrl("www.breal.net", "jupe-jacquard-noir-femme", "3612514272020"),
        ],
      );
      for (const reading of watched) {
        assert.ok(reading);
        assertPublicCommercialReading(reading);
        assert.equal(reading.catalog?.category, BREADCRUMB);
        assert.equal(reading.catalog?.variantDimension, undefined);
        assert.equal(reading.price.amount, "39.99");
        assert.equal(reading.price.currency, "EUR");
        assert.equal(reading.availability.available, 5);
        assert.equal(reading.availability.unavailable, 0);
        assert.equal(reading.breadth.colorCount, 1);
        assert.equal(reading.popularity[0]?.category, humanCategoryLabel(SCOPE));
        assert.notEqual(reading.popularity[0]?.category, BREADCRUMB);
        assert.equal(reading.popularity[0]?.rankingCategory, SCOPE);
        assert.equal(reading.popularity[0]?.rankingRule, "Meilleures_ventes");
        assert.equal(reading.popularity[0]?.denominator, 105);
        assert.equal(JSON.stringify(reading).includes("scopeKey"), false);
      }
      const missing = byPosition.get(50);
      assert.equal(missing?.catalog, undefined);
      assert.equal(missing?.productUrl, skuUrl("www.breal.net", "jupe-sans-visuel", "3612511000099"));
      assert.equal(missing?.price.amount, "39.99");
      assert.equal(missing?.popularity[0]?.position, 50);

      const qualified = new Set(
        [2, 3, 4, 16, 31, 33].flatMap((position) => {
          const reading = byPosition.get(position);
          const key = reading ? commercialJoinKey(reading.sourceId, reading.productUrl) : null;
          return key ? [key] : [];
        }),
      );
      const watching = alsoWorthWatching(
        first.map((item) => item.reading),
        qualified,
      );
      assert.deepEqual(
        watching.map((reading) => positionOf(reading)),
        [1, 5, 6],
      );

      const messages = getTenantMessages("en");
      const html = watched
        .map((reading) => {
          assert.ok(reading);
          const recommendation = watchingRecommendation(reading, validatedPopularity(reading), messages.monitor.commercial, "en");
          return renderToStaticMarkup(
            createElement(IntelligenceProductCard, {
              card: {
                observationId: `commercial:${reading.productUrl}`,
                sourceId: reading.sourceId,
                retailer: reading.retailer,
                productName: reading.catalog?.productName ?? "Product",
                category: reading.catalog?.category ?? "",
                priceAmount: reading.price.amount,
                currency: reading.price.currency,
                observedAt: reading.observedAt,
                productUrl: reading.productUrl,
                imageUrl: reading.catalog?.imageUrl ?? null,
                score: null,
                changes: [],
              },
              copy: messages.monitor.intelligence.resultsView,
              locale: "en",
              imageUnavailable: messages.monitor.states.imageUnavailable,
              openProduct: messages.monitor.results.openProduct,
              observedAt: messages.monitor.results.observedAt,
              changeLabels: messages.monitor.changes,
              commercial: reading,
              commercialCopy: messages.monitor.commercial,
              unscoredLabel: messages.monitor.commercial.popularitySignal,
              recommendation,
            }),
          );
        })
        .join("\n");
      assert.match(html, /Jupe à paillettes noir femme/);
      assert.match(html, /Jupe jacquard marron femme/);
      assert.match(html, /Jupe jacquard noir femme/);
      assert.match(html, /jupe-paillettes\.jpg\?sw=800/);
      assert.match(html, /jupe-a-paillettes-noir-femme-36125122710510100\.html/);
      assert.match(html, /jupe-jacquard-marron-femme-36125142720210100\.html/);
      assert.match(html, /jupe-jacquard-noir-femme-36125142720200100\.html/);
      assert.match(html, /data-popularity-signal/);
      assert.match(html, /Popularity signal/);
      assert.match(html, /Why Athena is watching/);
      assert.match(html, /#1 out of 105 colour listings/);
      assert.match(html, /#5 out of 105 colour listings/);
      assert.match(html, /#6 out of 105 colour listings/);
      assert.match(html, /39\.99/);
      assert.match(html, /observed product options/);
      assert.doesNotMatch(html, /Public borrowed title|Later execution title|Other organization title|Image unavailable|sizes/);

      const scoreFive = [16, 33, 31, 3, 4].map((position) => {
        const reading = byPosition.get(position);
        assert.ok(reading);
        return pick(`position-${position}`, 5, reading, BREADCRUMB, "breal", [SCOPE]);
      });
      const picks = athenaPicksShortlist(scoreFive);
      assert.deepEqual(
        picks.map((entry) => positionOf(entry.reading!)),
        [3, 4, 16],
      );
      assert.equal(picks.every((entry) => entry.result.score.score === 5 && entry.result.score.methodologyVersion === 1), true);
      assert.notDeepEqual(
        picks.map((entry) => positionOf(entry.reading!)),
        [16, 31, 33],
      );

      const historical = await service.readCommercialFamilyReadings(ORG_A, monitor.id, later.id);
      const historicalPaillettes = historical.find((item) => item.familyId === "3612512271051")?.reading;
      assert.equal(historicalPaillettes?.catalog?.productName, "Later execution title");
      assert.equal(historicalPaillettes?.catalog?.imageUrl, "https://www.breal.net/dw/image/later-execution.jpg");
      assert.equal(historicalPaillettes?.price.amount, "39.99");
      assert.equal(historical.find((item) => item.familyId === "3612514272021")?.reading.catalog, undefined);
      assert.equal(byPosition.get(1)?.catalog?.productName, "Jupe à paillettes noir femme");
      await assert.rejects(
        () => service.readCommercialFamilyReadings(ORG_B, otherMonitor.id, job.id),
        (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
      );
      const foreignReadings = await service.readCommercialFamilyReadings(ORG_B, otherMonitor.id, foreignJob.id);
      assert.equal(foreignReadings.some((item) => item.reading.catalog?.productName === "Jupe à paillettes noir femme"), false);
      assert.equal(first.some((item) => item.reading.catalog?.productName === "Other organization title"), false);

      const partial = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.ingestMonitorCompanionBatch({
        token: issued.token,
        jobId: partial.id,
        batchId: "breal-partial",
        extensionVersion: "0.4.1",
        observations: [
          brealObservation({
            familyId: "3612511000077",
            slug: "jupe-partielle",
            name: "Partial execution title",
            imageUrl: "https://www.breal.net/dw/image/partial.jpg",
            position: 8,
          }),
        ],
      });
      const partialFinished = await service.finishMonitorCompanionCollection({
        token: issued.token,
        jobId: partial.id,
        report: {
          outcome: "interrupted",
          categories: [{ ...completeReport(BREAL_CATEGORY), naturalEnd: false, reason: "unconfirmed_natural_end" }],
        },
      });
      assert.equal(partialFinished.status, "partial");
      const partialReadings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, partial.id);
      assert.equal(partialReadings.length, 1);
      assert.equal(partialReadings[0]?.reading.catalog?.productName, "Partial execution title");
      assert.equal(partialReadings[0]?.reading.catalog?.imageUrl, "https://www.breal.net/dw/image/partial.jpg");
      assert.equal(
        (await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id)).find((item) => item.familyId === "3612512271051")
          ?.reading.catalog?.productName,
        "Jupe à paillettes noir femme",
      );
      assert.equal(JSON.stringify(await store.listWeeklyProductIndicators(source.id, cycle, ORG_A)), storedBefore);
    });
  });

  it("keeps Bonobo catalog metadata without inventing a popularity tie-break", async () => {
    await withPrivateWeeklyWrites(async () => {
      const clock = createClock(START);
      const { service } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
      const monitor = await service.createMonitor({
        organizationId: ORG_A,
        userId: USER_A,
        configuration: configuration("bonobo", "https://www.bonoboplanet.com/", BONOBO_CATEGORY),
      });
      await service.resolveSharedWebsite(ORG_A, "https://www.bonoboplanet.com/");
      const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
      const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
      await service.ingestMonitorCompanionBatch({
        token: issued.token,
        jobId: job.id,
        batchId: "bonobo-week",
        extensionVersion: "0.4.1",
        observations: [
          {
            sourceId: "bonobo",
            familyId: "3612528282037",
            productUrl: skuUrl("www.bonoboplanet.com", "robe-velours", "3612528282037"),
            categoryUrl: BONOBO_CATEGORY,
            productName: "Robe velours",
            category: "Robes",
            priceAmount: "49.99",
            currency: "EUR",
            colorPatternIds: ["1080"],
            colorPatternNames: ["VERT"],
            distinctVariationCount: 1,
            sizes: ["36"],
            lengths: null,
            imageUrl: "https://www.bonoboplanet.com/dw/image/robe-velours.jpg",
            observedAt: START,
            variants: [{ colorId: "1080", optionId: "36", lengthId: null, state: "AVAILABLE" }],
          },
          {
            sourceId: "bonobo",
            familyId: "3612528282038",
            productUrl: skuUrl("www.bonoboplanet.com", "robe-courte", "3612528282038"),
            categoryUrl: BONOBO_CATEGORY,
            productName: "Robe courte",
            category: "Robes",
            priceAmount: "45.00",
            currency: "EUR",
            colorPatternIds: ["2040"],
            colorPatternNames: ["BLEU"],
            distinctVariationCount: 1,
            sizes: ["38"],
            lengths: null,
            imageUrl: "https://www.bonoboplanet.com/dw/image/robe-courte.jpg",
            observedAt: START,
            variants: [{ colorId: "2040", optionId: "38", lengthId: null, state: "AVAILABLE" }],
          },
        ],
      });
      const finished = await service.finishMonitorCompanionCollection({
        token: issued.token,
        jobId: job.id,
        report: { outcome: "completed_category", categories: [completeReport(BONOBO_CATEGORY)] },
      });
      assert.equal(finished.status, "completed");
      const readings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
      assert.deepEqual(
        readings.map((item) => item.reading.catalog?.productName).sort(),
        ["Robe courte", "Robe velours"],
      );
      assert.equal(readings.every((item) => item.reading.popularity[0]?.state === "unsupported"), true);
      assert.equal(readings.every((item) => item.reading.popularity[0]?.rankingCategory == null), true);
      const ordered = readings.map((item) =>
        pick(item.familyId, 5, item.reading, "Robes Femme > Robes Longues", "bonobo", item.reading ? [categoryKeyFromUrl(BONOBO_CATEGORY)] : undefined),
      );
      assert.deepEqual(
        athenaPicksShortlist(ordered).map((entry) => entry.result.observationId),
        ordered.map((entry) => entry.result.observationId),
      );
    });
  });

  it("keeps public Toscane catalog rows and the label tie-break", () => {
    const pants = categoryKeyFromUrl(TOSCANE_CATEGORY);
    const canonical = "https://www.toscane-boutique.fr/fr/pantalons/tregging-uni-p-9330.htm";
    const current = weeklyProductFromObserved({
      id: "93939393-9393-4939-8939-939393939393",
      sourceId: "88888888-8888-4888-8888-888888888888",
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: canonical,
      cycleKey: isoWeekCycleKey(START),
      acquiredAt: START,
      categoryKeys: [pants],
      coverageStatus: "complete",
      colorIds: ["2"],
      priceAmount: "59.95",
      currency: "EUR",
      variantRows: null,
      popularity: [
        {
          scopeKey: pants,
          position: 2,
          denominator: 20,
          granularity: POPULARITY_GRANULARITY,
          sortValidated: true,
          complete: true,
          acquiredAt: START,
          representsUniqueFamilyRank: false,
          representsVerifiedSales: false,
        },
      ],
      prior: null,
      finalizedAt: START,
      createdAt: START,
    });
    const before = JSON.stringify(current);
    const [reading] = readingsFromWeeklyCycles([
      {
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
                imageUrl: "https://www.toscane-boutique.fr/images/9330.jpg",
                categoryName: "Pantalons",
                observedAt: START,
                canonicalUrl: canonical,
              },
            ],
          ],
        ]),
      },
    ]);
    assert.equal(JSON.stringify(current), before);
    assert.equal(reading?.catalog?.productName, "Tregging uni");
    assert.equal(reading?.catalog?.imageUrl, "https://www.toscane-boutique.fr/images/9330.jpg");
    assert.equal(reading?.catalog?.category, "Pantalons");
    assert.equal(reading?.popularity[0]?.category, "Pantalons");
    assert.equal(reading?.popularity[0]?.rankingCategory, undefined);
    assert.equal(reading?.popularity[0]?.rankingRule, undefined);
    assert.equal(reading?.price.amount, "59.95");
    const ranked = athenaPicksShortlist([
      pick("later", 5, reading ? { ...reading, popularity: [{ ...reading.popularity[0]!, position: 8 }] } : null),
      pick("earlier", 5, reading),
    ]);
    assert.deepEqual(
      ranked.map((entry) => entry.result.observationId),
      ["earlier", "later"],
    );
    const incomparable = athenaPicksShortlist([
      pick("wide", 5, reading ? { ...reading, popularity: [{ ...reading.popularity[0]!, position: 8 }] } : null, "Vêtements > Pantalons"),
      pick("tight", 5, reading, "Vêtements > Pantalons"),
    ]);
    assert.deepEqual(
      incomparable.map((entry) => entry.result.observationId),
      ["wide", "tight"],
    );
  });

  it("does not tie-break across a different rule, denominator, retailer, or missing rank", () => {
    const universe = (position: number, patch: Partial<CommercialReading["popularity"][number]> = {}): CommercialReading["popularity"] => [
      {
        category: "Jupes Femme",
        rankingCategory: SCOPE,
        rankingRule: "Meilleures_ventes",
        position,
        denominator: 105,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: false,
        granularity: "color_card",
        state: "reported",
        ...patch,
      },
    ];
    const reading = (id: string, popularity: CommercialReading["popularity"]): CommercialReading => ({
      sourceId: "breal",
      retailer: "Breal",
      productUrl: `https://www.breal.net/${id}-36125110000000100.html`,
      observedAt: START,
      cycle: "initial",
      evidence: "observed",
      breadth: { state: "observed", colorCount: 1 },
      assortment: { status: "initial", added: null, removed: null },
      availability: {
        confirmedInventory: false,
        state: "observed",
        available: 5,
        unavailable: 0,
        unknown: 0,
        conflicting: 0,
      },
      popularity,
      price: {
        status: "initial",
        amount: "39.99",
        currency: "EUR",
        priorAmount: null,
        direction: null,
        origin: "observed",
      },
    });
    const blocked = athenaPicksShortlist([
      pick("wide", 5, reading("wide", universe(8)), BREADCRUMB, "breal", [SCOPE]),
      pick("anchor", 5, null, BREADCRUMB, "breal", [SCOPE]),
      pick("tight", 5, reading("tight", universe(2)), BREADCRUMB, "breal", [SCOPE]),
    ]);
    assert.deepEqual(
      blocked.map((entry) => entry.result.observationId),
      ["wide", "anchor", "tight"],
    );
    const differentRule = athenaPicksShortlist([
      pick("sales", 5, reading("sales", universe(8)), BREADCRUMB, "breal", [SCOPE]),
      pick("other-rule", 5, reading("other-rule", universe(1, { rankingRule: "Prix_croissant" })), BREADCRUMB, "breal", [SCOPE]),
    ]);
    assert.deepEqual(
      differentRule.map((entry) => entry.result.observationId),
      ["sales", "other-rule"],
    );
    const differentScale = athenaPicksShortlist([
      pick("large", 5, reading("large", universe(8, { denominator: 200 })), BREADCRUMB, "breal", [SCOPE]),
      pick("small", 5, reading("small", universe(1)), BREADCRUMB, "breal", [SCOPE]),
    ]);
    assert.deepEqual(
      differentScale.map((entry) => entry.result.observationId),
      ["large", "small"],
    );
    const otherRetailer = reading("retailer", universe(1));
    otherRetailer.sourceId = "bonobo";
    const retailers = athenaPicksShortlist([
      pick("breal", 5, reading("breal", universe(8)), BREADCRUMB, "breal", [SCOPE]),
      pick("bonobo", 5, otherRetailer, BREADCRUMB, "bonobo", [SCOPE]),
    ]);
    assert.deepEqual(
      retailers.map((entry) => entry.result.observationId),
      ["breal", "bonobo"],
    );
  });
});
