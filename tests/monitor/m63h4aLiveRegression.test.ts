/**
 * M6.3H4A live regression. Synthetic fixtures only.
 * No retailer requests, no production access, no weekly writes from the application.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { companionVersionAccepted, COMPANION_VERSION } from "../../lib/monitor/companionCommandProtocol";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { selectLatestIntelligence } from "../../lib/monitor/monitorNavigation";
import {
  MONITOR_RESULTS_PAGE_SIZE,
  pageMonitorCards,
  resultsFiltersForLoad,
} from "../../lib/monitor/monitorWorkspaceModel";
import { summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { readResults } from "../../services/monitor/monitorCustomerApi";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { browserEvidenceOf } from "../../services/monitor/wsi/browserWeeklyPersistence";
import { isoWeekCycleKey, weeklyProductFromObserved } from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const ROOT = join(process.cwd());
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const SESSION_A = "collector-a";
const SESSION_B = "collector-b";
const DECEMBER_2 = "2026-12-02T14:31:30.000Z";
const DECEMBER_10 = "2026-12-10T17:11:05.000Z";
const EIGHT_DAYS_MS = Date.parse(DECEMBER_10) - Date.parse(DECEMBER_2);
const FAMILY_A = "3612526281120";
const FAMILY_B = "3612526281121";
const URL_A = "https://www.bonoboplanet.com/robe-sans-manches-36125262811201080.html";
const URL_B = "https://www.bonoboplanet.com/robe-courte-36125262811211080.html";
const LATER_URL_A = "https://www.bonoboplanet.com/robe-sans-manches-36125262811202040.html";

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
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 2 },
  };
}

function observation(input: {
  familyId: string;
  url: string;
  observedAt: string;
  colors: string[];
  names: string[];
  variants?: Array<{ colorId: string; optionId: string; state: "AVAILABLE" | "UNAVAILABLE" }>;
}) {
  return {
    sourceId: "bonobo",
    familyId: input.familyId,
    productUrl: input.url,
    categoryUrl: CATEGORY,
    productName: input.familyId === FAMILY_A ? "Robe velours" : "Robe courte",
    category: "Robes",
    priceAmount: "49.99",
    currency: "EUR",
    colorPatternIds: input.colors,
    colorPatternNames: input.names,
    distinctVariationCount: input.colors.length,
    thresholdMatch: false,
    sizes: ["36"],
    lengths: null,
    imageUrl: null,
    observedAt: input.observedAt,
    ...(input.variants
      ? {
          variants: input.variants.map((variant) => ({
            colorId: variant.colorId,
            optionId: variant.optionId,
            lengthId: null,
            state: variant.state,
          })),
        }
      : {}),
  };
}

function completeCategory() {
  return {
    categoryUrl: CATEGORY,
    pagesRead: 12,
    naturalEnd: true,
    safetyBoundHit: false,
    accessDenied: false,
    reason: "natural_end",
  };
}

async function opened(start = DECEMBER_2) {
  const clock = createClock(start);
  const built = createFoundation({ clock, plans: { [ORG_A]: "full" } });
  const monitor = await built.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: configuration(),
  });
  const issued = await built.service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
  return { ...built, clock, monitor, token: issued.token };
}

describe("M6.3H4A acquisition interruption", () => {
  it("keeps one collector across batches and merges a later color without a second family", async () => {
    const { service, store, token, monitor } = await opened(DECEMBER_10);
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const first = await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "b1-um1orohn",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          familyId: FAMILY_A,
          url: URL_A,
          observedAt: "2026-12-10T17:11:32.209Z",
          colors: ["3713", "3024", "4546", "1080"],
          names: ["MARRON FONCÉ", "BLEU CANARD", "BORDEAUX", "VERT OLIVE"],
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
    assert.equal(first.inserted, 1);
    assert.equal(first.merged, 0);
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token,
          jobId: job.id,
          batchId: "b2-competitor",
          collectorSession: SESSION_B,
          extensionVersion: "0.4.1",
          observations: [
            observation({
              familyId: FAMILY_A,
              url: LATER_URL_A,
              observedAt: "2026-12-10T17:12:08.000Z",
              colors: ["1080"],
              names: ["VERT OLIVE"],
              variants: [{ colorId: "2040", optionId: "36", state: "AVAILABLE" }],
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COLLECTOR_REJECTED",
    );
    const second = await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "b2-owner",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          familyId: FAMILY_A,
          url: LATER_URL_A,
          observedAt: "2026-12-10T17:12:08.000Z",
          colors: ["1080"],
          names: ["VERT OLIVE"],
          variants: [{ colorId: "2040", optionId: "36", state: "AVAILABLE" }],
        }),
      ],
    });
    assert.equal(second.inserted, 0);
    assert.equal(second.merged, 1);
    const rows = await store.listObservations(ORG_A, job.id);
    assert.equal(rows.length, 1);
    const evidence = browserEvidenceOf(rows[0]!);
    const colorIds = [...new Set((evidence?.variants ?? []).map((variant) => variant.colorId))].sort();
    assert.deepEqual(colorIds, ["1080", "2040"]);
    assert.equal(rows[0]?.payload.colorPatternIds?.length, 4);
    const owned = await store.getJob(ORG_A, job.id);
    assert.equal(owned?.status, "processing");
    assert.equal(owned?.progress.collectorOwner?.sessionId, SESSION_A);
    assert.equal(owned?.progress.collectorOwner?.extensionVersion, "0.4.1");
    assert.deepEqual(owned?.progress.acceptedBatchIds, ["b1-um1orohn", "b2-owner"]);
  });

  it("allows only an in-progress browser payload enrichment and keeps every other mutation immutable", () => {
    const migration = readFileSync(
      join(ROOT, "supabase/migrations/20261210191500_browser_observation_enrichment.sql"),
      "utf8",
    );
    const store = readFileSync(join(ROOT, "services/monitor/monitorSupabaseStore.ts"), "utf8");
    assert.match(migration, /acquisition_channel = 'browser_companion'/);
    assert.match(migration, /parent_status in \('queued', 'processing'\)/);
    assert.match(migration, /raise exception 'monitor_observation_immutable'/);
    assert.match(migration, /TG_TABLE_NAME = 'athena_monitor_observations'/);
    assert.doesNotMatch(migration, /athena_monitor_public_observations'/);
    const update = store.slice(store.indexOf("const updated = await supabase"), store.indexOf("if (updated.error)"));
    assert.match(update, /observation_payload: next\.payload/);
    assert.match(update, /observed_at: next\.observedAt/);
    assert.equal(update.includes("organization_id:"), false);
    assert.equal(update.includes("family_id:"), false);
    assert.equal(update.includes("acquisition_provenance:"), false);
  });

  it("returns an interrupted finish diagnostic when Athena rejects a later batch", async () => {
    const category = CATEGORY;
    const links = Array.from({ length: 10 }, (_, index) => `/robe-${index}-3612528222${index}001111.html`);
    links.push("/robe-color-36125282222001111.html");
    let attempts = 0;
    const result = await runAssignedCollection({
      categoryUrls: [category],
      retailerId: "bonoboplanet.com",
      fetchPage: async (url) => ({
        status: 200,
        url,
        html:
          url === category
            ? `<div class="result-count">11 produits</div><div class="product-grid">${links
                .map((href) => `<div class="product-tile"><a href="${href}">Robe</a></div>`)
                .join("")}</div>`
            : "<html></html>",
      }),
      readProduct: (_html, url) => ({
        observation: {
          retailer: "bonoboplanet.com",
          familyId: url.includes("robe-color-") ? "36125282220" : `3612528222${url.match(/robe-(\d+)-/)?.[1] ?? "0"}`,
          productName: "Robe",
          canonicalProductUrl: url,
          category: "Robes",
          price: 49.99,
          currency: "EUR",
          imageUrl: null,
          colorIdentifiers: ["1080", "2040", "3024", "3713"],
          colorNames: ["VERT OLIVE", "BLEU", "BORDEAUX", "MARRON"],
          patternLabels: [],
          distinctColorOrPatternCount: 4,
          sizeOptions: ["36"],
          lengthOptions: null,
          observedAt: "2026-12-10T17:11:32.209Z",
          brand: "Bonobo",
          variants: [{ colorId: "1080", optionId: "36", lengthId: null, state: "AVAILABLE" }],
        },
      }),
      submitBatch: async () => {
        attempts += 1;
        if (attempts > 1) throw new Error("Athena rejected the observation batch.");
      },
      shouldStop: async () => "continue",
    });
    assert.equal(attempts, 2);
    assert.equal(result.stop, "interrupted");
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.categories.length, 1);
    assert.equal(result.categories[0]?.coverageReason, "unconfirmed");
    assert.equal(result.categories[0]?.pagesRead, 1);
    assert.equal(result.categories[0]?.collectorStopReason, "batch_rejected");
    assert.equal(result.families.length, 10);
  });

  it("stores the interrupted category diagnostic and does not invent one for an empty finish", async () => {
    const { service, store, token, monitor } = await opened(DECEMBER_10);
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: job.id,
      batchId: "b1-diagnostic",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          familyId: FAMILY_A,
          url: URL_A,
          observedAt: "2026-12-10T17:11:32.209Z",
          colors: ["1080", "2040", "3024", "3713"],
          names: ["VERT OLIVE", "BLEU", "BORDEAUX", "MARRON"],
        }),
      ],
    });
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
            pagesRead: 1,
            naturalEnd: false,
            safetyBoundHit: false,
            accessDenied: false,
            reason: "unconfirmed",
            declaredListingCount: 11,
            enumeratedProductLinks: 11,
          },
        ],
      },
    });
    assert.equal(finished.status, "partial");
    assert.equal(finished.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(finished.progress.coverageClass, "interrupted");
    assert.deepEqual(finished.progress.categoryCoverageDiagnostics, [
      {
        categoryUrl: CATEGORY,
        reason: "unconfirmed",
        pagesRead: 1,
        declaredListingCount: 11,
        enumeratedProductLinks: 11,
      },
    ]);
    const emptyJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const empty = await service.finishMonitorCompanionCollection({
      token,
      jobId: emptyJob.id,
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      report: { outcome: "interrupted", categories: [] },
    });
    assert.equal(empty.progress.categoryCoverageDiagnostics ?? null, null);
    const retained = await store.getJob(ORG_A, job.id);
    assert.equal(retained?.progress.categoryCoverageDiagnostics?.[0]?.reason, "unconfirmed");
  });
});

describe("M6.3H4A historical evidence and result grid", () => {
  it("keeps the completed execution's own evidence when a newer partial reobserves the same product", async () => {
    const { service, store, clock, monitor, token } = await opened(DECEMBER_2);
    const completedJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token,
      jobId: completedJob.id,
      batchId: "dec2-batch",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.0",
      observations: [
        observation({
          familyId: FAMILY_A,
          url: URL_A,
          observedAt: "2026-12-02T14:34:11.000Z",
          colors: ["3713", "3024", "4546", "1080"],
          names: ["MARRON FONCÉ", "BLEU CANARD", "BORDEAUX", "VERT OLIVE"],
        }),
        observation({
          familyId: FAMILY_B,
          url: URL_B,
          observedAt: "2026-12-02T14:35:00.000Z",
          colors: ["1080", "2040"],
          names: ["VERT OLIVE", "BLEU"],
        }),
      ],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token,
      jobId: completedJob.id,
      collectorSession: SESSION_A,
      extensionVersion: "0.4.0",
      report: { outcome: "completed_category", categories: [completeCategory()] },
    });
    assert.equal(completed.status, "completed");
    clock.advance(EIGHT_DAYS_MS);
    const renewed = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const partialJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: renewed.token,
      jobId: partialJob.id,
      batchId: "dec10-batch",
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      observations: [
        observation({
          familyId: FAMILY_A,
          url: URL_A,
          observedAt: "2026-12-10T17:11:32.209Z",
          colors: ["3713", "3024", "4546", "1080"],
          names: ["MARRON FONCÉ", "BLEU CANARD", "BORDEAUX", "VERT OLIVE"],
          variants: [
            { colorId: "1080", optionId: "36", state: "AVAILABLE" },
            { colorId: "1080", optionId: "38", state: "AVAILABLE" },
          ],
        }),
      ],
    });
    await service.finishMonitorCompanionCollection({
      token: renewed.token,
      jobId: partialJob.id,
      collectorSession: SESSION_A,
      extensionVersion: "0.4.1",
      report: { outcome: "interrupted", categories: [] },
    });
    const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
    const sourceId = "88888888-8888-4888-8888-888888888888";
    await store.ensureSharedSource({
      id: sourceId,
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
      createdAt: DECEMBER_2,
      updatedAt: DECEMBER_10,
    });
    const categoryKey = categoryKeyFromUrl(CATEGORY);
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "99999999-9999-4999-8999-999999999991",
        sourceId,
        registeredSourceId: "bonobo",
        organizationId: ORG_A,
        familyId: FAMILY_A,
        canonicalUrl: URL_A,
        cycleKey: isoWeekCycleKey(DECEMBER_2),
        acquiredAt: "2026-12-02T14:34:11.000Z",
        categoryKeys: [categoryKey],
        coverageStatus: "complete",
        colorIds: ["3713", "3024", "4546", "1080"],
        priceAmount: "49.99",
        currency: "EUR",
        variantRows: null,
        popularity: null,
        prior: null,
        finalizedAt: DECEMBER_2,
        createdAt: DECEMBER_2,
      }),
    );
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "99999999-9999-4999-8999-999999999992",
        sourceId,
        registeredSourceId: "bonobo",
        organizationId: ORG_A,
        familyId: FAMILY_A,
        canonicalUrl: URL_A,
        cycleKey: isoWeekCycleKey(DECEMBER_10),
        acquiredAt: "2026-12-10T17:11:32.209Z",
        categoryKeys: [categoryKey],
        coverageStatus: "complete",
        colorIds: ["1080"],
        priceAmount: "77.77",
        currency: "EUR",
        variantRows: null,
        popularity: null,
        prior: null,
        finalizedAt: DECEMBER_10,
        createdAt: DECEMBER_10,
      }),
    );
    const current = await service.getMonitor(ORG_A, monitor.id);
    const jobs = await service.listMonitorJobs(ORG_A, monitor.id);
    const selected = selectLatestIntelligence({
      lastSuccessfulJobId: current.lastSuccessfulJobId,
      jobs: jobs.map((job) => ({
        id: job.id,
        status: job.status,
        createdAt: job.createdAt,
        familiesAnalyzed: job.progress.familiesAnalyzed,
      })),
    });
    assert.equal(selected.jobId, completed.id);
    assert.equal(selected.authority, "baseline");
    assert.equal(selected.newerPartialJobId, partialJob.id);
    const historical = await service.readCommercialFamilyReadings(ORG_A, monitor.id, completed.id);
    assert.equal(historical.length, 1);
    assert.equal(historical[0]?.reading.observedAt, "2026-12-02T14:34:11.000Z");
    assert.equal(historical[0]?.reading.price.amount, "49.99");
    assert.equal(historical.some((item) => item.reading.price.amount === "77.77"), false);
    const page = await readResults(service, completed.id, new URLSearchParams("page=1&sort=score&scoreType=BESTSELLER_SCORE&level=all"));
    assert.equal((page.job as { detectedOpportunities?: number }).detectedOpportunities, 2);
    assert.equal(page.total, 2);
    assert.equal(page.page, 1);
    assert.equal(page.pageCount, 1);
    assert.equal(page.pageSize, MONITOR_RESULTS_PAGE_SIZE);
    assert.deepEqual(
      page.results.map((result) => result.productUrl).sort(),
      [URL_A, URL_B].sort(),
    );
    const historicalCard = page.results.find((result) => result.productUrl === URL_A);
    assert.equal(historicalCard?.observedAt, "2026-12-02T14:34:11.000Z");
    assert.equal(historicalCard?.commercial?.observedAt, "2026-12-02T14:34:11.000Z");
    assert.equal(historicalCard?.commercial?.price.amount, "49.99");
    const filtered = await readResults(
      service,
      completed.id,
      new URLSearchParams("page=1&sort=score&scoreType=BESTSELLER_SCORE&level=all&score=5"),
    );
    assert.equal(filtered.total, 1);
    assert.equal(filtered.pageCount, 1);
    assert.equal((filtered.job as { detectedOpportunities?: number }).detectedOpportunities, 2);
    assert.equal(filtered.results[0]?.productUrl, URL_A);
    assert.equal(filtered.results[0]?.score.score, 5);
  });

  it("drops the previous Monitor score filter before the next results request", () => {
    const carried = resultsFiltersForLoad({
      switchingMonitor: true,
      current: {
        sort: "score",
        level: "all",
        website: "bonobo",
        category: "robes",
        maxPrice: "80",
        change: "price_change",
        score: 5,
      },
    });
    assert.equal(carried.score, null);
    assert.equal(carried.website, "");
    assert.equal(carried.category, "");
    assert.equal(carried.maxPrice, "");
    const kept = resultsFiltersForLoad({
      switchingMonitor: false,
      current: {
        sort: "price_asc",
        level: "exceptional",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        score: 4,
      },
      overrides: { score: 3 },
    });
    assert.equal(kept.sort, "price_asc");
    assert.equal(kept.score, 3);
    const fourteen = pageMonitorCards(Array.from({ length: 14 }, (_, index) => index), 1);
    assert.equal(fourteen.total, 14);
    assert.equal(fourteen.page, 1);
    assert.equal(fourteen.pageCount, 1);
    assert.equal(fourteen.items.length, 14);
  });

  it("renders every qualifying V1 card and does not paint a newer partial reading onto it", () => {
    const copy = getTenantMessages("en").monitor;
    const newer: CommercialReading = {
      sourceId: "bonobo",
      retailer: "Bonobo",
      productUrl: URL_A,
      observedAt: "2026-12-10T17:11:32.209Z",
      cycle: "initial",
      evidence: "observed",
      breadth: { state: "observed", colorCount: 4 },
      assortment: { status: "initial", added: null, removed: null },
      availability: {
        confirmedInventory: false,
        state: "observed",
        available: 5,
        unavailable: 0,
        unknown: 0,
        conflicting: 0,
        observedColors: 1,
        knownColors: 4,
      },
      popularity: [],
      price: {
        status: "initial",
        amount: "77.77",
        currency: "EUR",
        priorAmount: null,
        direction: null,
        origin: "observed",
      },
    };
    const card = (name: string, url: string): CustomerIntelligenceResult => ({
      observationId: name === "Robe velours" ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" : "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      sourceId: "bonobo",
      retailer: "Bonobo",
      productName: name,
      category: "Robes",
      priceAmount: "49.99",
      currency: "EUR",
      observedAt: "2026-12-02T14:34:11.000Z",
      productUrl: url,
      imageUrl: null,
      score: {
        scoreType: "BESTSELLER_SCORE",
        methodologyVersion: 1,
        score: name === "Robe velours" ? 5 : 3,
        maximumScore: 5,
        classificationKey: name === "Robe velours" ? "exceptional" : "emerging",
        derivation: "read_time_current_methodology",
      },
      changes: [],
      commercial: null,
    });
    const markup = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy,
        locale: "en",
        loading: false,
        results: [card("Robe velours", URL_A), card("Robe courte", URL_B)],
        total: 2,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 1, strong: 0, emerging: 1 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Bonobo",
          execution: "latest",
          retailers: ["Bonobo"],
          categories: ["Robes"],
          wholeCatalog: false,
          executedAt: DECEMBER_2,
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
        commercialReadings: [newer],
        detectedOpportunities: 14,
        executionSourceIds: ["bonobo"],
        popularityStates: [],
      }),
    );
    assert.match(markup, /Robe velours/);
    assert.match(markup, /Robe courte/);
    assert.match(markup, /Page 1 of 1/);
    assert.match(markup, /14/);
    assert.equal(markup.includes("77.77"), false);
    assert.match(markup, /Not provided by retailer/);
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["bonobo"], candidates: 0, observedStates: [] }),
      { state: "unsupported" },
    );
  });

  it("keeps a Toscane execution on the weekly cycle of that execution", async () => {
    const clock = createClock(DECEMBER_2);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
    const sourceId = "12121212-1212-4121-8121-121212121212";
    await store.ensureSharedSource({
      id: sourceId,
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
      createdAt: DECEMBER_2,
      updatedAt: DECEMBER_2,
    });
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "13131313-1313-4131-8131-131313131313",
        sourceId,
        registeredSourceId: "toscane",
        familyId: "toscane-family",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-toscane-family-coul-1.htm",
        cycleKey: isoWeekCycleKey(DECEMBER_2),
        acquiredAt: DECEMBER_2,
        categoryKeys: [categoryKeyFromUrl(PANTALONS)],
        coverageStatus: "complete",
        colorIds: ["noir"],
        priceAmount: "89.00",
        currency: "EUR",
        variantRows: null,
        popularity: null,
        prior: null,
        finalizedAt: DECEMBER_2,
        createdAt: DECEMBER_2,
      }),
    );
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Toscane",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "categories", categoryUrls: [PANTALONS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const job = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    clock.advance(EIGHT_DAYS_MS);
    const readings = await service.readCommercialFamilyReadings(ORG_A, monitor.id, job.id);
    assert.equal(readings.length, 1);
    assert.equal(readings[0]?.reading.observedAt, DECEMBER_2);
    assert.equal(readings[0]?.reading.price.amount, "89.00");
    assert.equal(readings[0]?.reading.sourceId, "toscane");
  });

  it("accepts extension 0.4.0 and does not invent variant evidence", () => {
    assert.equal(COMPANION_VERSION, "0.4.2");
    assert.equal(companionVersionAccepted("0.4.0"), true);
    assert.equal(companionVersionAccepted("0.4.1"), true);
    assert.equal(companionVersionAccepted("0.4.2"), true);
  });
});
