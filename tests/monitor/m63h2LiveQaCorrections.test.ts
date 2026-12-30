/**
 * M6.3H2 live QA corrections. Synthetic fixtures only.
 * No retailer requests, no weekly writes, no production access.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { availabilitySentences } from "../../lib/monitor/commercialLanguage";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import type { FamilyObservation } from "../../prototype/monitor/chrome-companion/src/model";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { getMonitorSource } from "../../services/monitor/monitorSources";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { browserEvidenceOf, privateWeeklyWritesEnabled } from "../../services/monitor/wsi/browserWeeklyPersistence";
import {
  browserSfraCapability,
  weeklyReadOrganization,
} from "../../services/monitor/wsi/browserSfraCapabilities";
import { familyReadingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { pointInTimeBrowserProducts } from "../../services/monitor/wsi/browserWeeklyPersistence";
import { isoWeekCycleKey } from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const FAMILY = "3612528222200";
const FIRST_URL = "https://www.bonoboplanet.com/robe-longue-36125282222001111.html";
const SECOND_URL = "https://www.bonoboplanet.com/robe-longue-36125282222002222.html";
const START = "2026-12-10T12:00:00.000Z";
const LATER = "2026-12-10T12:00:05.000Z";
const SESSION_A = "collector-a";
const SESSION_B = "collector-b";
const COLORS = ["100", "200", "300", "400"];

function configuration() {
  return {
    version: 1 as const,
    name: "Bonobo QA",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [CATEGORY] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function observation(input: {
  url?: string;
  observedAt: string;
  variants: Array<{ colorId: string; optionId: string; state: "AVAILABLE" | "UNAVAILABLE"; observedAt?: string }>;
  price?: string;
  colorPatternIds?: string[];
  colorPatternNames?: string[];
}) {
  return {
    sourceId: "bonobo",
    familyId: FAMILY,
    productUrl: input.url ?? FIRST_URL,
    categoryUrl: CATEGORY,
    productName: "Robe",
    category: "Robes",
    priceAmount: input.price ?? "49.99",
    currency: "EUR",
    colorPatternIds: input.colorPatternIds ?? COLORS,
    colorPatternNames: input.colorPatternNames ?? ["NOIR", "BLEU", "GRIS", "ROUGE"],
    distinctVariationCount: 99,
    thresholdMatch: false,
    sizes: ["36"],
    lengths: null,
    imageUrl: null,
    observedAt: input.observedAt,
    variants: input.variants.map((variant) => ({
      colorId: variant.colorId,
      optionId: variant.optionId,
      lengthId: null,
      state: variant.state,
      ...(variant.observedAt ? { observedAt: variant.observedAt } : {}),
    })),
  };
}

async function opened() {
  const clock = createClock(START);
  const built = createFoundation({ clock, plans: { [ORG_A]: "full" } });
  const monitor = await built.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: configuration(),
  });
  const issued = await built.service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
  const job = await built.service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
  return { ...built, token: issued.token, job };
}

function view(executionSourceIds?: readonly string[]) {
  return {
    copy: getTenantMessages("en").monitor,
    locale: "en",
    loading: false,
    results: [],
    total: 0,
    page: 1,
    pageCount: 1,
    level: "all" as const,
    sort: "score" as const,
    website: "",
    category: "",
    maxPrice: "",
    change: "",
    exactScore: null,
    distribution: { exceptional: 0, strong: 0, emerging: 0 },
    filterSources: [],
    filterCategories: [],
    scope: {
      monitorName: "Robes",
      execution: "latest" as const,
      retailers: ["Bonobo"],
      categories: ["Robes"],
      wholeCatalog: false,
      executedAt: START,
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
    selection: "ready" as const,
    commercialReadings: [],
    analysisWatching: [],
    executionSourceIds,
  };
}

function watchingReading(): CommercialReading {
  return {
    sourceId: "breal",
    retailer: "Bréal",
    productUrl: "https://www.breal.net/robe-36125282222001111.html",
    observedAt: START,
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "initial", added: null, removed: null },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 2,
      unavailable: 1,
      unknown: 0,
      conflicting: 0,
    },
    popularity: [
      {
        category: "Robes",
        position: 4,
        denominator: 20,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: false,
        granularity: "color_card",
        state: "reported",
      },
    ],
    price: {
      status: "comparable",
      amount: "49.99",
      currency: "EUR",
      priorAmount: "59.99",
      direction: "reduced",
      origin: "observed",
    },
  };
}

describe("single collector ownership", () => {
  it("binds one session, rejects a competitor, and accepts the owner's retry", async () => {
    const { service, store, token, job } = await opened();
    const first = await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-a-1",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          observedAt: START,
          variants: [{ colorId: "1080", optionId: "36", state: "AVAILABLE" }],
        }),
      ],
    });
    assert.equal(first.inserted, 1);
    assert.equal(first.duplicate, false);
    const owned = await store.getJob(ORG_A, job.id);
    assert.equal(owned?.progress.collectorOwner?.sessionId, SESSION_A);
    assert.equal(owned?.progress.collectorOwner?.extensionVersion, "0.4.1");

    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token,
          jobId: job.id,
          batchId: "batch-a-1",
          collectorSession: SESSION_B,
          extensionVersion: "0.4.1",
          observations: [
            observation({
              observedAt: START,
              url: SECOND_URL,
              variants: [{ colorId: "2040", optionId: "38", state: "AVAILABLE" }],
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COLLECTOR_REJECTED",
    );
    const retry = await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-a-1",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          observedAt: START,
          variants: [{ colorId: "1080", optionId: "36", state: "AVAILABLE" }],
        }),
      ],
    });
    assert.deepEqual(retry, { inserted: 0, merged: 0, duplicate: true, repeatedLabels: [] });
    const rows = await store.listObservations(ORG_A, job.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.provenance?.collectorSessionId, SESSION_A);
    assert.equal(rows[0]?.provenance?.extensionVersion, "0.4.1");
    assert.equal(rows[0]?.provenance?.batchId, "batch-a-1");

    await assert.rejects(
      () =>
        service.finishMonitorCompanionCollection({
          token,
          jobId: job.id,
          collectorSession: SESSION_B,
          extensionVersion: "0.4.1",
          report: { outcome: "interrupted", categories: [{ categoryUrl: CATEGORY }] },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COLLECTOR_REJECTED",
    );
    const finished = await service.finishMonitorCompanionCollection({
      token,
      jobId: job.id,
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      report: {
        outcome: "interrupted",
        categories: [
          {
            categoryUrl: CATEGORY,
            reason: "natural_end",
            pagesRead: 2,
            declaredListingCount: 40,
            enumeratedProductLinks: 12,
          },
        ],
      },
    });
    assert.equal(finished.status, "partial");
    assert.deepEqual(finished.progress.categoryCoverageDiagnostics, [
      {
        categoryUrl: CATEGORY,
        reason: "natural_end",
        pagesRead: 2,
        declaredListingCount: 40,
        enumeratedProductLinks: 12,
      },
    ]);
    const manifest = await store.getWeeklyManifest(
      rows[0]!.sourceId,
      isoWeekCycleKey(START),
      categoryKeyFromUrl(CATEGORY),
      ORG_A,
    );
    assert.equal(manifest, null);
  });

  it("serializes concurrent ownership claims", async () => {
    const { store, job } = await opened();
    const [left, right] = await Promise.all([
      store.claimBrowserCollector({
        organizationId: ORG_A,
        jobId: job.id,
        sessionId: SESSION_A,
        extensionVersion: "0.4.1",
      }),
      store.claimBrowserCollector({
        organizationId: ORG_A,
        jobId: job.id,
        sessionId: SESSION_B,
        extensionVersion: "0.4.1",
      }),
    ]);
    const outcomes = [left.outcome, right.outcome].sort();
    assert.deepEqual(outcomes, ["established", "rejected"]);
    const stored = await store.getJob(ORG_A, job.id);
    assert.equal(stored?.progress.collectorOwner?.sessionId === SESSION_A || stored?.progress.collectorOwner?.sessionId === SESSION_B, true);
    const winner = stored?.progress.collectorOwner?.sessionId;
    const loser = winner === SESSION_A ? SESSION_B : SESSION_A;
    const again = await store.claimBrowserCollector({
      organizationId: ORG_A,
      jobId: job.id,
      sessionId: loser,
      extensionVersion: "0.4.1",
    });
    assert.equal(again.outcome, "rejected");
    assert.equal(again.job?.progress.collectorOwner?.sessionId, winner);
  });

  it("keeps a legacy 0.4.0 collector without inventing a version", async () => {
    const { service, store, token, job } = await opened();
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-old1",
      observations: [
        observation({
          observedAt: START,
          variants: [{ colorId: "1080", optionId: "36", state: "AVAILABLE" }],
        }),
      ],
    });
    const owned = await store.getJob(ORG_A, job.id);
    assert.equal(owned?.progress.collectorOwner?.sessionId, null);
    assert.equal(owned?.progress.collectorOwner?.extensionVersion, null);
    const [row] = await store.listObservations(ORG_A, job.id);
    assert.equal(row?.provenance?.collectorSessionId, null);
    assert.equal(Object.hasOwn(row?.provenance ?? {}, "extensionVersion"), false);
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token,
          jobId: job.id,
          batchId: "batch-new1",
          collectorSession: SESSION_A,
          extensionVersion: "0.4.1",
          observations: [
            observation({
              observedAt: START,
              url: SECOND_URL,
              variants: [{ colorId: "2040", optionId: "38", state: "AVAILABLE" }],
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COLLECTOR_REJECTED",
    );
    const finished = await service.finishMonitorCompanionCollection({
      token,
      jobId: job.id,
      report: { outcome: "interrupted", categories: [{ categoryUrl: CATEGORY }] },
    });
    assert.equal(finished.progress.categoryCoverageDiagnostics?.[0]?.reason, "unconfirmed");
    assert.equal(finished.progress.categoryCoverageDiagnostics?.[0]?.pagesRead, null);
    assert.equal(finished.progress.categoryCoverageDiagnostics?.[0]?.declaredListingCount, null);
    assert.equal(finished.progress.categoryCoverageDiagnostics?.[0]?.enumeratedProductLinks, null);
  });

  it("still cancels an owned collection", async () => {
    const { service, token, job } = await opened();
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-a-2",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          observedAt: START,
          variants: [{ colorId: "1080", optionId: "36", state: "AVAILABLE" }],
        }),
      ],
    });
    await service.requestMonitorCancellation({ organizationId: ORG_A, jobId: job.id });
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token,
          jobId: job.id,
          batchId: "batch-a-3",
          collectorSession: SESSION_A,
          extensionVersion: "0.4.1",
          observations: [
            observation({
              observedAt: START,
              url: SECOND_URL,
              variants: [{ colorId: "2040", optionId: "38", state: "AVAILABLE" }],
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CANCELLED",
    );
  });
});

describe("family variant aggregation", () => {
  it("merges color evidence across batches without replacing the first assortment", async () => {
    const { service, clock, store, token, job } = await opened();
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-c-1",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          observedAt: START,
          variants: [
            { colorId: "1080", optionId: "36", state: "AVAILABLE" },
            { colorId: "1080", optionId: "36", state: "AVAILABLE" },
            { colorId: "1080", optionId: "38", state: "AVAILABLE" },
            { colorId: "1080", optionId: "40", state: "AVAILABLE" },
            { colorId: "1080", optionId: "42", state: "AVAILABLE" },
            { colorId: "1080", optionId: "44", state: "AVAILABLE" },
          ],
        }),
      ],
    });
    clock.advance(5_000);
    const second = await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-c-2",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          url: SECOND_URL,
          observedAt: LATER,
          price: "10.00",
          colorPatternIds: ["100"],
          colorPatternNames: ["NOIR"],
          variants: [
            { colorId: "1080", optionId: "36", state: "UNAVAILABLE", observedAt: LATER },
            { colorId: "2040", optionId: "36", state: "AVAILABLE", observedAt: LATER },
          ],
        }),
      ],
    });
    assert.equal(second.inserted, 0);
    assert.equal(second.merged, 1);
    const [row] = await store.listObservations(ORG_A, job.id);
    assert.equal(row?.observedAt, START);
    assert.equal(row?.payload.price.amount, "49.99");
    assert.deepEqual(row?.payload.colorPatternIds, COLORS);
    assert.equal(row?.payload.distinctVariationCount, 4);
    const evidence = row ? browserEvidenceOf(row) : null;
    const variants = evidence?.variants ?? [];
    assert.equal(variants.length, 6);
    const conflict = variants.find((variant) => variant.colorId === "1080" && variant.optionId === "36");
    assert.equal(conflict?.state, "CONFLICTING");
    assert.deepEqual(conflict?.values, ["AVAILABLE", "UNAVAILABLE"]);
    assert.equal((conflict as { observedAt?: string } | undefined)?.observedAt, START);
    const later = variants.find((variant) => variant.colorId === "2040");
    assert.equal(later?.state, "AVAILABLE");
    assert.equal((later as { observedAt?: string } | undefined)?.observedAt, LATER);
    const products = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations: row ? [row] : [],
      now: LATER,
    });
    assert.equal(products.length, 1);
    assert.equal(JSON.stringify(products[0]?.payload.variants).includes("observedAt"), false);
    const readings = familyReadingsFromWeeklyCycles([
      {
        registeredSourceId: "bonobo",
        retailer: "Bonobo",
        allowedCategoryKeys: row?.categoryIds ?? [],
        current: products,
        previous: [],
        earlier: [],
      },
    ]);
    const sentences = availabilitySentences(readings[0]!.reading, getTenantMessages("en").monitor.commercial);
    assert.match(sentences.join(" "), /2 of 4/);
    assert.match(sentences.join(" "), /6/);
    assert.doesNotMatch(sentences.join(" "), /20/);
    assert.equal(readings[0]?.reading.availability.observedColors, 2);
    assert.equal(readings[0]?.reading.availability.knownColors, 4);
  });

  it("keeps one color page of evidence distinct from the known family colors", async () => {
    const { service, store, token, job } = await opened();
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "batch-c-3",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          observedAt: START,
          variants: [
            { colorId: "1080", optionId: "36", state: "AVAILABLE" },
            { colorId: "1080", optionId: "38", state: "AVAILABLE" },
            { colorId: "1080", optionId: "40", state: "AVAILABLE" },
            { colorId: "1080", optionId: "42", state: "AVAILABLE" },
            { colorId: "1080", optionId: "44", state: "AVAILABLE" },
          ],
        }),
      ],
    });
    const [row] = await store.listObservations(ORG_A, job.id);
    const products = pointInTimeBrowserProducts({
      registeredSourceId: "bonobo",
      organizationId: ORG_A,
      observations: row ? [row] : [],
      now: START,
    });
    const readings = familyReadingsFromWeeklyCycles([
      {
        registeredSourceId: "bonobo",
        retailer: "Bonobo",
        allowedCategoryKeys: row?.categoryIds ?? [],
        current: products,
        previous: [],
        earlier: [],
      },
    ]);
    const availability = readings[0]!.reading.availability;
    assert.equal(availability.available, 5);
    assert.equal(availability.observedColors, 1);
    assert.equal(availability.knownColors, 4);
    const text = availabilitySentences(readings[0]!.reading, getTenantMessages("en").monitor.commercial).join(" ");
    assert.match(text, /All 5 observed product options available/);
    assert.match(text, /1 of 4/);
  });

  it("submits a later color page after the family was already flushed", async () => {
    const category = CATEGORY;
    const links = Array.from({ length: 10 }, (_, index) => `/robe-${index}-3612528222${index}001111.html`);
    links.push("/robe-color-36125282222001111.html");
    const fetched: string[] = [];
    const batches: FamilyObservation[][] = [];
    await runAssignedCollection({
      categoryUrls: [category],
      retailerId: "bonoboplanet.com",
      fetchPage: async (url) => {
        fetched.push(url);
        const html =
          url === category
            ? `<div class="result-count">11 produits</div><div class="product-grid">${links
                .map((href) => `<div class="product-tile"><a href="${href}">Robe</a></div>`)
                .join("")}</div>`
            : "<html></html>";
        return { status: 200, html, url };
      },
      readProduct: (_html, url) => {
        const colorPage = url.includes("robe-color-");
        const familyId = colorPage ? "36125282220" : `3612528222${url.match(/robe-(\d+)-/)?.[1] ?? "0"}`;
        const observedAt = colorPage ? LATER : START;
        return {
          observation: {
            retailer: "bonoboplanet.com",
            familyId,
            productName: "Robe",
            canonicalProductUrl: url,
            category: "Robes",
            price: colorPage ? 10 : 49.99,
            currency: "EUR",
            imageUrl: null,
            colorIdentifiers: COLORS,
            colorNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
            patternLabels: [],
            distinctColorOrPatternCount: colorPage ? 1 : 4,
            sizeOptions: ["36"],
            lengthOptions: null,
            observedAt,
            brand: "Bonobo",
            variants: [
              {
                colorId: colorPage ? "2040" : "1080",
                optionId: "36",
                lengthId: null,
                state: "AVAILABLE",
                observedAt,
              },
            ],
          },
        };
      },
      submitBatch: async (families) => {
        batches.push(JSON.parse(JSON.stringify(families)) as FamilyObservation[]);
      },
      shouldStop: async () => "continue",
    });
    assert.equal(batches.length, 2);
    assert.equal(batches[0]?.length, 10);
    assert.equal(batches[1]?.some((family) => family.familyId === "36125282220"), true);
    const merged = batches[1]?.find((family) => family.familyId === "36125282220");
    assert.equal(merged?.distinctColorOrPatternCount, 4);
    assert.equal(merged?.price, 49.99);
    assert.equal(merged?.observedAt, START);
    assert.deepEqual(
      (merged?.variants ?? []).map((variant) => variant.colorId).sort(),
      ["1080", "2040"],
    );
    assert.equal(fetched.length, 12);
    assert.equal(fetched[0], category);
    assert.equal(fetched.filter((url) => url.includes("robe-")).length, 11);
  });
});

describe("worth watching summary", () => {
  it("uses the execution retailer before commercial readings arrive", () => {
    assert.deepEqual(
      summarizeWorthWatching({ loading: true, sourceIds: ["bonobo"], candidates: 0, observedStates: [] }),
      { state: "unsupported" },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: true, sourceIds: ["breal"], candidates: 0, observedStates: [] }),
      { state: "loading" },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["cache-cache"], candidates: 0, observedStates: [] }),
      { state: "unknown" },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["toscane"], candidates: 0, observedStates: [] }),
      { state: "evaluated", candidates: 0 },
    );
    assert.deepEqual(
      summarizeWorthWatching({
        loading: false,
        sourceIds: ["breal"],
        candidates: 0,
        observedStates: ["incomplete"],
      }),
      { state: "incomplete" },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["bonobo", "breal"], candidates: 1, observedStates: [] }),
      { state: "evaluated", candidates: 1 },
    );

    const unsupported = renderToStaticMarkup(createElement(IntelligenceResults, view(["bonobo"])));
    assert.match(unsupported, /Not provided by retailer/);
    assert.match(unsupported, /data-commercial-metric="watching"[^>]*data-popularity-support="unsupported"|data-popularity-support="unsupported"/);
    assert.doesNotMatch(unsupported, /data-commercial-metric="watching"[^>]*data-summary-count/);

    const preserved: CustomerIntelligenceResult = {
      observationId: "obs-1",
      sourceId: "breal",
      retailer: "Bréal",
      productName: "Robe",
      category: "Robes",
      priceAmount: "40.00",
      currency: "EUR",
      observedAt: START,
      productUrl: null,
      imageUrl: null,
      score: {
        scoreType: "BESTSELLER_SCORE",
        methodologyVersion: 1,
        score: 4,
        maximumScore: 5,
        classificationKey: "strong",
        derivation: "read_time_current_methodology",
      },
      changes: [],
    };
    const loading = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...view(["breal"]),
        loading: true,
        results: [preserved],
        total: 1,
      }),
    );
    assert.match(loading, /data-popularity-support="loading"/);
    assert.doesNotMatch(loading, /data-commercial-metric="watching"[^>]*data-summary-count/);

    const unknown = renderToStaticMarkup(createElement(IntelligenceResults, view(["cache-cache"])));
    assert.match(unknown, /data-popularity-support="unknown"/);
    assert.match(unknown, />N\/A</);

    const zero = renderToStaticMarkup(createElement(IntelligenceResults, view(["toscane"])));
    assert.match(zero, /data-popularity-support="evaluated"/);
    assert.match(zero, /data-summary-count="0"/);

    const incomplete = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...view(["breal"]), popularityStates: ["incomplete"] }),
    );
    assert.match(incomplete, /Popularity position unavailable/);
    assert.match(incomplete, /data-popularity-support="incomplete"/);

    const mixed = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...view(["bonobo", "breal"]),
        analysisWatching: [watchingReading()],
      }),
    );
    assert.match(mixed, /data-popularity-support="evaluated"/);
    assert.match(mixed, /data-summary-count="1"/);
    assert.doesNotMatch(mixed, /Not provided by retailer/);
  });

  it("keeps the six language labels distinct", () => {
    const unknown = new Set<string>();
    const coverage = new Set<string>();
    for (const language of ORGANIZATION_LANGUAGES) {
      const commercial = getTenantMessages(language).monitor.commercial;
      assert.equal(commercial.popularityNotProvided.length > 0, true);
      assert.equal(commercial.summaryWatchingUnknown.length > 0, true);
      assert.match(commercial.availabilityColorCoverage, /\{observed\}/);
      assert.match(commercial.availabilityColorCoverage, /\{known\}/);
      unknown.add(commercial.summaryWatchingUnknown);
      coverage.add(commercial.availabilityColorCoverage);
    }
    assert.equal(unknown.size, ORGANIZATION_LANGUAGES.length);
    assert.equal(coverage.size, ORGANIZATION_LANGUAGES.length);
  });
});

describe("toscane and private weekly continuity", () => {
  it("leaves Toscane on the public server path and does not enable private writes by default", () => {
    assert.equal(getMonitorSource("toscane")?.acquisitionMode, "SERVER");
    assert.equal(browserSfraCapability("toscane"), null);
    assert.equal(weeklyReadOrganization("toscane", ORG_A), null);
    assert.equal(weeklyReadOrganization("bonobo", ORG_A), ORG_A);
    assert.equal(privateWeeklyWritesEnabled({}), false);
    assert.equal(privateWeeklyWritesEnabled({ ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES: "on" }), true);
  });
});
