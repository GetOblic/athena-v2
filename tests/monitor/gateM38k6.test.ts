import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { collectCategoryGridLinks } from "../../prototype/monitor/chrome-companion/src/access";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { declaredListingCount, listingContinuation } from "../../prototype/monitor/chrome-companion/src/collectionPlan";
import { companionCopy, COMPANION_LANGUAGES } from "../../prototype/monitor/chrome-companion/src/copy";
import { showsTerminalSummary } from "../../prototype/monitor/chrome-companion/src/interaction";
import type { FamilyObservation } from "../../prototype/monitor/chrome-companion/src/model";
import { mergeDiagnostic } from "../../prototype/monitor/chrome-companion/src/supervision";
import { selectLatestIntelligence } from "../../lib/monitor/monitorNavigation";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import {
  intelligenceResultFacets,
  selectIntelligenceFacts,
  soleAssignedCategorySources,
} from "../../services/monitor/intelligenceScore";
import type { MonitorObservationFact } from "../../services/monitor/monitorResultPage";
import * as cheerio from "cheerio";

/**
 * Operator-supplied Bonobo listing total. The grid around it in these fixtures is synthetic.
 */
const BONOBO_DECLARED_COUNT_HTML = `<div class="product-search-results">
    <span class="product-search-count">20</span>
    <span>Résultats </span>
</div>`;

/**
 * Operator-supplied Bréal listing total. The grid around it in these fixtures is synthetic.
 */
const BREAL_DECLARED_COUNT_HTML = `<div class="product-search-results">
    <span class="product-search-count">9</span>
    <span>Résultats </span>
</div>`;

/**
 * Operator-supplied product-image carousel control. It is not category pagination.
 */
const PRODUCT_IMAGE_CAROUSEL_NEXT_HTML = `<a class="carousel-control carousel-control-next"
   href="#carousel-1796614466239"
   role="button"
   data-slide="next">
    <div class="icon-arrow-wrapper">
        <span class="icon-arrow-right" aria-hidden="true"></span>
    </div>
    <span class="sr-only">Next</span>
</a>`;

const BONOBO = "https://www.bonoboplanet.com/petits-accessoires-femme-sc_010900";
const BREAL = "https://www.breal.net/baskets-femme-sc_020100";
const CACHE = "https://www.cache-cache.fr/robes-femme-sc_010800";

function sku(index: number): string {
  return `36125283${String(index).padStart(5, "0")}`;
}

function productHref(host: string, index: number): string {
  return `https://www.${host}/${index % 2 === 0 ? "sac" : "ceinture"}-${sku(index)}.html`;
}

function tile(host: string, index: number): string {
  const path = `/${index % 2 === 0 ? "sac" : "ceinture"}-${sku(index)}.html`;
  return `<div class="product-tile"><a href="${path}">Product</a>${PRODUCT_IMAGE_CAROUSEL_NEXT_HTML}</div>`;
}

function syntheticGrid(host: string, count: number, extra = ""): string {
  const tiles = Array.from({ length: count }, (_, index) => tile(host, index)).join("");
  return `<div class="search-results"><div class="product-grid">${tiles}</div></div>${extra}`;
}

function outsideGrid(host: string): string {
  const path = `/recommandation-${sku(900)}.html`;
  return `<nav class="main-menu"><div class="product-tile"><a href="/nav-${sku(901)}.html">Nav</a></div></nav>
    <section class="recommendations"><h2>Vous aimerez aussi</h2><div class="product-grid"><div class="product-tile"><a href="${path}">Reco</a></div></div></section>`;
}

function family(retailer: string, url: string): FamilyObservation {
  const familyId = url.match(/-(\d{12,})\.html/i)?.[1]?.slice(0, 13) ?? "3612528300000";
  return {
    retailer,
    familyId,
    productName: "Product",
    canonicalProductUrl: url,
    category: "Merchandising breadcrumb",
    price: 29,
    currency: "EUR",
    imageUrl: null,
    colorIdentifiers: ["100"],
    colorNames: ["NOIR"],
    patternLabels: [],
    distinctColorOrPatternCount: 1,
    sizeOptions: [],
    lengthOptions: null,
    observedAt: "2026-12-07T00:00:00.000Z",
    brand: null,
  };
}

async function collect(input: { categoryUrl: string; retailerId: string; html: string; failExtraction?: boolean }) {
  return runAssignedCollection({
    categoryUrls: [input.categoryUrl],
    retailerId: input.retailerId,
    fetchPage: async (url) => ({ status: 200, html: url === input.categoryUrl ? input.html : "<html></html>", url }),
    readProduct: (_html, url) => (input.failExtraction ? { error: "unreadable product" } : { observation: family(input.retailerId, url) }),
    submitBatch: async () => undefined,
    shouldStop: async () => "continue",
  });
}

function fact(input: Partial<MonitorObservationFact> & Pick<MonitorObservationFact, "id" | "sourceId">): MonitorObservationFact {
  return {
    familyId: input.id,
    observedAt: "2026-12-07T00:00:00.000Z",
    reused: false,
    thresholdMatch: null,
    publicObservationId: input.id,
    category: "Accueil > Femme > Look",
    priceAmount: "20.00",
    currency: "EUR",
    distinctVariationCount: 1,
    colorPatternIds: null,
    ...input,
  };
}

describe("shared SFRA natural end", () => {
  it("recognizes the operator Bonobo and Bréal counts and ignores bare numbers", () => {
    const bonobo = declaredListingCount(cheerio.load(BONOBO_DECLARED_COUNT_HTML));
    const breal = declaredListingCount(cheerio.load(BREAL_DECLARED_COUNT_HTML));
    assert.deepEqual(bonobo, { count: 20, conflict: false });
    assert.deepEqual(breal, { count: 9, conflict: false });
    const bare = declaredListingCount(cheerio.load(`<span class="product-search-count">20</span><div class="price">20</div>`));
    assert.deepEqual(bare, { count: null, conflict: false });
    const conflict = declaredListingCount(
      cheerio.load(`${BONOBO_DECLARED_COUNT_HTML}<div class="result-count">9 produits</div>`),
    );
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.count, null);
  });

  it("ends Bonobo when 20 canonical grid links match and carousel controls are present", () => {
    const html = `${BONOBO_DECLARED_COUNT_HTML}${syntheticGrid("bonoboplanet.com", 20, outsideGrid("bonoboplanet.com"))}`;
    const links = collectCategoryGridLinks(html, BONOBO);
    assert.equal(links.length, 20);
    assert.equal(links.some((url) => url.includes("recommandation")), false);
    const end = listingContinuation(html, BONOBO);
    assert.equal(end.kind, "end");
    assert.equal(end.evidence, "declared_count");
    assert.equal(end.declaredCount, 20);
    assert.equal(end.enumeratedLinks, 20);
  });

  it("ends Bréal when 9 canonical grid links match and carousel controls are present", () => {
    const html = `${BREAL_DECLARED_COUNT_HTML}${syntheticGrid("breal.net", 9, outsideGrid("breal.net"))}`;
    const end = listingContinuation(html, BREAL);
    assert.equal(end.kind, "end");
    assert.equal(end.declaredCount, 9);
    assert.equal(end.enumeratedLinks, 9);
    assert.equal(collectCategoryGridLinks(html, BREAL).length, 9);
  });

  it("keeps genuine next-page and load-more controls unresolved or forward", () => {
    const grid = syntheticGrid("bonoboplanet.com", 20);
    const next = listingContinuation(
      `${BONOBO_DECLARED_COUNT_HTML}${grid}<a rel="next" href="/petits-accessoires-femme-sc_010900?start=20">Suivant</a>`,
      BONOBO,
    );
    assert.equal(next.kind, "next");
    assert.equal(next.evidence, "next_page");
    const more = listingContinuation(`${BONOBO_DECLARED_COUNT_HTML}${grid}<button>Voir plus</button>`, BONOBO);
    assert.equal(more.kind, "unresolved");
    assert.equal(more.evidence, "load_more");
  });

  it("does not close a category when the declared count exceeds enumeration or links are duplicates", () => {
    const short = listingContinuation(`${BONOBO_DECLARED_COUNT_HTML}${syntheticGrid("bonoboplanet.com", 9)}`, BONOBO);
    assert.equal(short.kind, "unresolved");
    assert.equal(short.evidence, "declared_mismatch");
    const duplicateHref = `/sac-${sku(1)}.html`;
    const duplicates = `<div class="result-count">2 produits</div><div class="product-grid">
      <div class="product-tile"><a href="${duplicateHref}">One</a></div>
      <div class="product-tile"><a href="${duplicateHref}">Same</a></div>
    </div>`;
    const collapsed = listingContinuation(duplicates, BONOBO);
    assert.equal(collapsed.enumeratedLinks, 1);
    assert.equal(collapsed.kind, "unresolved");
    const agreed = listingContinuation(duplicates.replace("2 produits", "1 produits"), BONOBO);
    assert.equal(agreed.kind, "end");
    const conflicted = listingContinuation(
      `${BONOBO_DECLARED_COUNT_HTML}${BREAL_DECLARED_COUNT_HTML}${syntheticGrid("bonoboplanet.com", 20)}`,
      BONOBO,
    );
    assert.equal(conflicted.kind, "unresolved");
    assert.equal(conflicted.evidence, "declared_conflict");
  });

  it("does not treat a matching family count as natural end without listing evidence", async () => {
    const html = syntheticGrid("bonoboplanet.com", 2);
    const result = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", html });
    assert.equal(result.families.length, 2);
    assert.equal(result.categories[0]?.naturalEnd, false);
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.stop, "partial_sample");
  });

  it("keeps extraction failure from claiming complete coverage", async () => {
    const html = `${BONOBO_DECLARED_COUNT_HTML}${syntheticGrid("bonoboplanet.com", 1)}`;
    const result = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", html, failExtraction: true });
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.stop, "partial_sample");
    assert.equal(result.categories[0]?.extractionFailures, 1);
    assert.equal(result.categories[0]?.collectorStopReason, "extraction_failure");
  });

  it("completes a sequential two-retailer fixture and leaves a mismatched second retailer partial", async () => {
    const bonobo = await collect({
      categoryUrl: BONOBO,
      retailerId: "bonoboplanet.com",
      html: `${BONOBO_DECLARED_COUNT_HTML}${syntheticGrid("bonoboplanet.com", 20, outsideGrid("bonoboplanet.com"))}`,
    });
    const breal = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      html: `${BREAL_DECLARED_COUNT_HTML}${syntheticGrid("breal.net", 9, outsideGrid("breal.net"))}`,
    });
    assert.equal(bonobo.stop, "completed_category");
    assert.equal(bonobo.completeCategoryCoverage, true);
    assert.equal(bonobo.categories[0]?.declaredListingCount, 20);
    assert.equal(bonobo.categories[0]?.enumeratedProductLinks, 20);
    assert.equal(bonobo.categories[0]?.naturalEndEvidence, "declared_count");
    assert.equal(breal.stop, "completed_category");
    assert.equal(breal.categories[0]?.declaredListingCount, 9);
    const partialSecond = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      html: `${BREAL_DECLARED_COUNT_HTML}${syntheticGrid("breal.net", 4)}`,
    });
    assert.equal(bonobo.completeCategoryCoverage, true);
    assert.equal(partialSecond.completeCategoryCoverage, false);
    assert.equal(partialSecond.categories[0]?.naturalEnd, false);
  });

  it("preserves Cache Cache result-count completion and a single-retailer walk", async () => {
    const cacheHtml = `<div class="result-count">1 produits</div><div class="product-grid"><div class="product-tile"><a href="/robe-${sku(3)}.html">Robe</a></div></div>`;
    const cache = listingContinuation(cacheHtml, CACHE);
    assert.equal(cache.kind, "end");
    const single = await collect({
      categoryUrl: CACHE,
      retailerId: "cache-cache.fr",
      html: cacheHtml,
    });
    assert.equal(single.stop, "completed_category");
    assert.equal(single.completeCategoryCoverage, true);
  });
});

describe("category diagnostics", () => {
  it("keeps a recorded category URL when a later product event omits it", () => {
    const recorded = mergeDiagnostic(null, {
      jobId: "job-1",
      sourceId: "bonobo",
      generation: 2,
      categoryUrl: BONOBO,
      listingPage: 1,
    });
    const productEvent = mergeDiagnostic(recorded, {
      jobId: "job-1",
      sourceId: "bonobo",
      generation: 2,
      categoryUrl: undefined,
      lastProductUrl: productHref("bonoboplanet.com", 0),
    });
    assert.equal(productEvent.categoryUrl, BONOBO);
    assert.equal(productEvent.lastProductUrl, productHref("bonoboplanet.com", 0));
  });

  it("retains category finish evidence through a later server confirmation", () => {
    const finished = mergeDiagnostic(null, {
      jobId: "job-1",
      sourceId: "bonobo",
      generation: 2,
      categoryUrl: BONOBO,
      categories: [
        {
          categoryUrl: BONOBO,
          categoryId: "petits-accessoires-femme-sc_010900",
          pagesRead: 1,
          declaredListingCount: 20,
          enumeratedProductLinks: 20,
          uniqueFamilies: 20,
          naturalEnd: true,
          naturalEndEvidence: "declared_count",
          paginationTermination: "declared_count",
          safetyBound: false,
          accessDenied: false,
          extractionFailures: 0,
          requestTimeouts: 0,
          collectorStopReason: "natural_end",
          submittedFinishOutcome: "completed_category",
          serverConfirmedOutcome: null,
        },
      ],
    });
    const confirmed = mergeDiagnostic(finished, {
      jobId: "job-1",
      sourceId: "bonobo",
      generation: 2,
      categories: [{ categoryUrl: BONOBO, serverConfirmedOutcome: "partial" }],
    });
    const category = confirmed.categories[0];
    assert.equal(category?.categoryUrl, BONOBO);
    assert.equal(category?.declaredListingCount, 20);
    assert.equal(category?.enumeratedProductLinks, 20);
    assert.equal(category?.naturalEnd, true);
    assert.equal(category?.submittedFinishOutcome, "completed_category");
    assert.equal(category?.serverConfirmedOutcome, "partial");
    assert.equal(JSON.stringify(confirmed).includes("token"), false);
  });
});

describe("result filters and latest intelligence", () => {
  const scope = [
    {
      sourceId: "bonobo",
      familiesAnalyzed: 20,
      selection: { mode: "categories" as const, categoryUrls: [BONOBO], categoryIds: ["petits-accessoires-femme-sc_010900"] },
    },
    {
      sourceId: "breal",
      familiesAnalyzed: 9,
      selection: { mode: "categories" as const, categoryUrls: [BREAL], categoryIds: ["baskets-femme-sc_020100"] },
    },
    {
      sourceId: "cache-cache",
      familiesAnalyzed: 0,
      selection: { mode: "categories" as const, categoryUrls: [CACHE] },
    },
  ];
  const facts = [
    ...Array.from({ length: 20 }, (_, index) =>
      fact({
        id: `bonobo-${index}`,
        sourceId: "bonobo",
        distinctVariationCount: 1,
        categoryIds: ["petits-accessoires-femme-sc_010900"],
        category: "Femme > Petit accessoire > Soldes",
      }),
    ),
    fact({
      id: "breal-1",
      sourceId: "breal",
      distinctVariationCount: 2,
      categoryIds: ["baskets-femme-sc_020100"],
      category: "Femme > Chaussures > Promo",
    }),
  ];

  it("keeps a zero-opportunity retailer selectable and uses assigned categories", () => {
    const facets = intelligenceResultFacets(facts, scope);
    assert.deepEqual(
      facets.sources.map((source) => ({ id: source.id, analyzed: source.analyzed })),
      [
        { id: "bonobo", analyzed: true },
        { id: "breal", analyzed: true },
        { id: "cache-cache", analyzed: false },
      ],
    );
    assert.deepEqual(facets.categories.map((category) => category.value), [
      "baskets-femme-sc_020100",
      "petits-accessoires-femme-sc_010900",
    ]);
    assert.equal(facets.categories.some((category) => category.value.includes("Soldes") || category.value.includes("Promo")), false);
    const paged = intelligenceResultFacets(facts.slice(0, 1), scope);
    assert.deepEqual(paged.sources.map((source) => source.id), facets.sources.map((source) => source.id));
    const owners = soleAssignedCategorySources(scope, facts);
    const bonoboOnly = selectIntelligenceFacts({
      facts,
      website: "bonobo",
      category: null,
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      level: "all",
      sort: "score",
      assignedCategorySources: owners,
    });
    assert.equal(bonoboOnly.length, 0);
    const brealCategory = selectIntelligenceFacts({
      facts,
      website: null,
      category: "baskets-femme-sc_020100",
      maxPrice: null,
      observedAfter: null,
      change: null,
      changesByObservationId: new Map(),
      level: "all",
      sort: "price_desc",
      assignedCategorySources: owners,
    });
    assert.equal(brealCategory.length, 1);
    assert.equal(brealCategory[0]?.fact.sourceId, "breal");
  });

  it("selects the latest accepted partial without replacing a completed baseline", () => {
    const partials = selectLatestIntelligence({
      lastSuccessfulJobId: null,
      jobs: [
        { id: "c27e881b-1383-44fd-8038-cfcef4e23be0", status: "partial", createdAt: "2026-12-05T00:00:00.000Z", familiesAnalyzed: 139 },
        { id: "3889fab1-ea31-4003-be05-b814cb063f7b", status: "partial", createdAt: "2026-12-06T00:00:00.000Z", familiesAnalyzed: 10 },
        { id: "759fce18-d713-49dc-8f13-e9df3a30ed68", status: "partial", createdAt: "2026-12-07T00:00:00.000Z", familiesAnalyzed: 29 },
        { id: "failed-later", status: "failed", createdAt: "2026-12-08T00:00:00.000Z", familiesAnalyzed: 0 },
      ],
    });
    assert.equal(partials.jobId, "759fce18-d713-49dc-8f13-e9df3a30ed68");
    assert.equal(partials.authority, "partial");
    const baseline = selectLatestIntelligence({
      lastSuccessfulJobId: "baseline-1",
      jobs: [
        { id: "baseline-1", status: "completed", createdAt: "2026-12-01T00:00:00.000Z", familiesAnalyzed: 96 },
        { id: "759fce18-d713-49dc-8f13-e9df3a30ed68", status: "partial", createdAt: "2026-12-07T00:00:00.000Z", familiesAnalyzed: 29 },
      ],
    });
    assert.equal(baseline.jobId, "baseline-1");
    assert.equal(baseline.authority, "baseline");
    assert.equal(baseline.newerPartialJobId, "759fce18-d713-49dc-8f13-e9df3a30ed68");
    const none = selectLatestIntelligence({ lastSuccessfulJobId: null, jobs: [] });
    assert.equal(none.authority, "none");
    assert.equal(none.jobId, null);
  });
});

describe("companion terminal and connection copy", () => {
  it("uses a terminal summary only after the assignment has ended", () => {
    assert.equal(showsTerminalSummary({ confirmedTerminal: true, hasAssignment: false }), true);
    assert.equal(showsTerminalSummary({ confirmedTerminal: true, hasAssignment: true }), false);
    assert.equal(showsTerminalSummary({ confirmedTerminal: false, hasAssignment: false }), false);
  });

  it("explains Athena pairing in every companion language", () => {
    for (const language of COMPANION_LANGUAGES) {
      const copy = companionCopy(language);
      assert.equal(copy.connect.toLowerCase().includes("connect to athena"), false);
      assert.equal(copy.pairingRefresh.trim().length > 0, true);
      assert.equal(copy.terminalRetailers.trim().length > 0, true);
      assert.equal(copy.terminalProducts.trim().length > 0, true);
      assert.equal(copy.terminalOutcome.trim().length > 0, true);
    }
    assert.equal(companionCopy("en").connect, "Open Athena to connect");
    assert.match(companionCopy("en").disconnected, /Pairing is completed within Athena/);
    assert.match(companionCopy("en").pairingRefresh, /already open/);
    for (const language of ORGANIZATION_LANGUAGES) {
      const monitor = getTenantMessages(language).monitor;
      assert.equal(monitor.intelligence.newerPartialAvailable.trim().length > 0, true);
      assert.equal(monitor.intelligence.limitedCoverage.trim().length > 0, true);
      assert.equal(monitor.intelligence.notComprehensiveAnalysis.trim().length > 0, true);
    }
  });
});
