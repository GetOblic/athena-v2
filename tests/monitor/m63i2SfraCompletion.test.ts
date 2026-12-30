/**
 * Shared SFRA listing completion.
 * Synthetic pages only. No retailer requests.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { companionVersionAccepted } from "../../lib/monitor/companionCommandProtocol";
import {
  mergeCategoryCoverageDiagnostics,
  parseCategoryCoverageDiagnostic,
} from "../../lib/monitor/coverageDiagnostic";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import { availabilitySentences } from "../../lib/monitor/commercialLanguage";
import { summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { decodeSfraDataUrl } from "../../prototype/monitor/adapters/sfra";
import { companionCategoryFinish, runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { listingContinuation } from "../../prototype/monitor/chrome-companion/src/collectionPlan";
import type { FamilyObservation } from "../../prototype/monitor/chrome-companion/src/model";
import { readBrowserFamilyEvidence } from "../../services/monitor/wsi/browserCompanionEvidence";
import { browserPopularitySupport, weeklyReadOrganization } from "../../services/monitor/wsi/browserSfraCapabilities";
import { persistBrowserWeeklyBaseline } from "../../services/monitor/wsi/browserWeeklyPersistence";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";

const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const BREAL = "https://www.breal.net/jupes-femme-sc_010400";
const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function pid(index: number): string {
  return `3612527282036${String(index).padStart(4, "0")}`;
}

function cards(count: number, start: number): string {
  return Array.from({ length: count }, (_, offset) => {
    const id = pid(start + offset);
    return `<div class="product product-tile" data-pid="${id}"><a href="/robe-${id}.html">Robe</a></div>`;
  }).join("");
}

function gridData(start: number, size: number, srule?: string): string {
  const rule = srule ? `&srule=${srule}` : "";
  const url = `https://www.bonoboplanet.com/on/demandware.store/Sites-BNB_FR_SFRA-Site/fr_FR/Search-UpdateGrid?cgid=SC_010800&start=${start}&sz=${size}${rule}`;
  return Buffer.from(url, "utf8").toString("base64");
}

function listingPage(input: {
  total: number;
  count: number;
  start: number;
  dyn: number;
  nextHref?: string;
  nextStart?: number;
  pageSize?: number;
  srule?: string;
  dataUrl?: "base64" | "plain" | "absent";
  sort?: "confirmed" | "other" | "absent";
}): string {
  const size = input.pageSize ?? input.count;
  let more = "";
  if (input.nextHref && input.dataUrl !== "absent") {
    const encoded =
      input.dataUrl === "plain"
        ? `https://www.bonoboplanet.com/on/demandware.store/Sites-BNB_FR_SFRA-Site/fr_FR/Search-UpdateGrid?cgid=SC_010800&amp;start=${input.nextStart ?? size}&amp;sz=${size}`
        : gridData(input.nextStart ?? size, size, input.srule);
    more = `<a class="more" href="${input.nextHref}" data-url="${encoded}">Voir plus</a>`;
  } else if (input.nextHref) {
    more = `<a class="more" href="${input.nextHref}" data-url="not-a-grid-reference">Voir plus</a>`;
  }
  const sort =
    input.sort === "other"
      ? `<div data-id="prixD" class="selected">Prix</div><div data-id="Meilleures_ventes">Meilleures ventes</div>`
      : input.sort === "confirmed"
        ? `<div data-id="Meilleures_ventes" class="selected" aria-checked="true">Meilleures ventes</div>`
        : "";
  return `<span class="paging-product-max-size">${input.total}</span>
    <span class="paging-product-dyn-size">${input.dyn}</span>
    ${sort}
    ${more}
    <div class="product-grid">${cards(input.count, input.start)}</div>`;
}

function family(retailer: string, url: string): FamilyObservation {
  const sku = url.match(/-(\d+)\.html/i)?.[1] ?? pid(1);
  return {
    retailer,
    familyId: sku.slice(0, -4),
    productName: "Robe",
    canonicalProductUrl: url,
    category: "Robes",
    price: 40,
    currency: "EUR",
    imageUrl: null,
    colorIdentifiers: ["0001"],
    colorNames: ["NOIR"],
    patternLabels: [],
    distinctColorOrPatternCount: 1,
    sizeOptions: ["36"],
    lengthOptions: null,
    observedAt: "2026-12-10T12:00:00.000Z",
    brand: null,
    variants: [{ colorId: "0001", optionId: "36", lengthId: null, state: "UNKNOWN" }],
  };
}

async function collect(input: {
  categoryUrl: string;
  retailerId: string;
  pages: Record<number, string>;
  popularityPages?: Record<number, string>;
  popularityRule?: string | null;
  failExtraction?: boolean;
}) {
  const fetched: string[] = [];
  const result = await runAssignedCollection({
    categoryUrls: [input.categoryUrl],
    retailerId: input.retailerId,
    popularityRule: input.popularityRule,
    fetchPage: async (url) => {
      fetched.push(url);
      const parsed = new URL(url);
      if (parsed.pathname.endsWith(".html")) return { status: 200, html: "<html></html>", url };
      const page = Number(parsed.searchParams.get("page") ?? "1");
      const popularity = parsed.searchParams.get("srule") === "Meilleures_ventes";
      const html = (popularity ? input.popularityPages : input.pages)?.[page] ?? "<html><title>Robes</title></html>";
      return { status: 200, html, url };
    },
    readProduct: (_html, url) => (input.failExtraction ? { error: "unreadable product" } : { observation: family(input.retailerId, url) }),
    submitBatch: async () => undefined,
    shouldStop: async () => "continue",
  });
  return { result, fetched };
}

describe("shared SFRA completion correction", () => {
  it("learns sz from the recorded base64 grid url and does not navigate to UpdateGrid", () => {
    const encoded = gridData(54, 54);
    const decoded = decodeSfraDataUrl(encoded);
    assert.equal(decoded?.includes("start=54"), true);
    assert.equal(decoded?.includes("sz=54"), true);
    const html = listingPage({
      total: 134,
      count: 2,
      start: 1,
      dyn: 2,
      nextHref: "?page=2",
      nextStart: 54,
      pageSize: 54,
    });
    const next = listingContinuation(html, BONOBO);
    assert.equal(next.kind, "next");
    assert.equal(next.pageSize, 54);
    assert.equal(next.url?.includes("page=2"), true);
    assert.equal(next.url?.includes("Search-UpdateGrid"), false);
    const finalHtml = listingPage({ total: 134, count: 26, start: 109, dyn: 26 });
    const open = listingContinuation(finalHtml, `${BONOBO}?page=3`);
    assert.equal(open.kind, "unresolved");
    assert.equal(open.evidence, "declared_mismatch");
    assert.equal(open.completion.clause, "offset_unknown");
    const closed = listingContinuation(finalHtml, `${BONOBO}?page=3`, { knownPageSize: 54, enumeratedBefore: 108 });
    assert.equal(closed.kind, "end");
    assert.equal(closed.evidence, "declared_count");
    assert.equal(closed.completion.expectedFinalCount, 26);
    assert.equal(closed.completion.actualFinalCount, 26);
    assert.equal(closed.completion.renderedCount, 26);
    assert.equal(closed.completion.renderedCountDisagrees, false);
  });

  it("closes a Bonobo-style three-page listing when the carried page size is recovered", async () => {
    const pages = {
      1: listingPage({ total: 10, count: 4, start: 1, dyn: 4, nextHref: "?page=2", nextStart: 4, pageSize: 4 }),
      2: listingPage({ total: 10, count: 4, start: 5, dyn: 4, nextHref: "?page=3", nextStart: 8, pageSize: 4 }),
      3: listingPage({ total: 10, count: 2, start: 9, dyn: 2 }),
    };
    const { result, fetched } = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages });
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(result.categories[0]?.declaredListingCount, 10);
    assert.equal(result.categories[0]?.enumeratedProductLinks, 10);
    assert.equal(result.categories[0]?.pagesRead, 3);
    assert.equal(result.categories[0]?.coverageReason, "natural_end");
    assert.equal(result.categories[0]?.completion?.clause, "declared_count");
    assert.equal(result.categories[0]?.completion?.identity, "color_card");
    assert.equal(result.categories[0]?.completion?.uniqueIdentities, 10);
    assert.equal(result.categories[0]?.completion?.expectedFinalCount, 2);
    assert.equal(result.categories[0]?.completion?.actualFinalCount, 2);
    assert.equal(result.categories[0]?.popularity.attempted, false);
    assert.equal(result.categories[0]?.popularity.terminalReason, "not_provided");
    assert.equal(fetched.filter((url) => url.includes(".html")).length, 10);
    assert.equal(fetched.some((url) => url.includes("Search-UpdateGrid")), false);
  });

  it("keeps equal product-link and declared counts unresolved when the page size was not recovered", async () => {
    const pages = {
      1: listingPage({ total: 3, count: 2, start: 1, dyn: 2, nextHref: "?page=2", dataUrl: "absent" }),
      2: listingPage({ total: 3, count: 1, start: 3, dyn: 1 }),
    };
    const { result } = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages });
    assert.equal(result.categories[0]?.declaredListingCount, 3);
    assert.equal(result.categories[0]?.enumeratedProductLinks, 3);
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.categories[0]?.coverageReason, "declared_mismatch");
    assert.equal(result.categories[0]?.completion?.clause, "offset_unknown");
    assert.equal(result.categories[0]?.completion?.uniqueIdentities, 3);
  });

  it("rejects duplicate color-card identities when the unique product links equal the declared total", () => {
    const html = `<span class="paging-product-max-size">2</span>
      <span class="paging-product-dyn-size">2</span>
      <div class="product-grid">
        <div class="product product-tile" data-pid="${pid(1)}"><a href="/robe-${pid(1)}.html">A</a></div>
        <div class="product product-tile" data-pid="${pid(1)}"><a href="/robe-${pid(2)}.html">B</a></div>
      </div>`;
    const end = listingContinuation(html, BONOBO);
    assert.equal(end.enumeratedLinks, 2);
    assert.equal(end.declaredCount, 2);
    assert.equal(end.kind, "unresolved");
    assert.equal(end.completion.clause, "rendered_count_disagrees");
  });

  it("rejects a card that has a product link and no color identity", () => {
    const html = `<span class="paging-product-max-size">2</span>
      <span class="paging-product-dyn-size">2</span>
      <div class="product-grid">
        <div class="product product-tile" data-pid="${pid(1)}"><a href="/robe-${pid(1)}.html">A</a></div>
        <div class="product product-tile"><a href="/robe-${pid(2)}.html">B</a></div>
      </div>`;
    const end = listingContinuation(html, BONOBO);
    assert.equal(end.enumeratedLinks, 2);
    assert.equal(end.declaredCount, 2);
    assert.equal(end.kind, "unresolved");
    assert.equal(end.completion.clause, "missing_card_identity");
  });

  it("closes a plain grid url and a Breal-style sales listing without extra product requests", async () => {
    const plain = {
      1: listingPage({
        total: 6,
        count: 4,
        start: 1,
        dyn: 4,
        nextHref: "?page=2",
        nextStart: 4,
        pageSize: 4,
        dataUrl: "plain",
      }),
      2: listingPage({ total: 6, count: 2, start: 5, dyn: 2 }),
    };
    const valid = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages: plain });
    assert.equal(valid.result.completeCategoryCoverage, true);
    assert.equal(valid.result.categories[0]?.completion?.clause, "declared_count");

    const sales = {
      1: listingPage({
        total: 6,
        count: 4,
        start: 1,
        dyn: 4,
        nextHref: "?srule=Meilleures_ventes&page=2",
        nextStart: 4,
        pageSize: 4,
        srule: "Meilleures_ventes",
        sort: "confirmed",
      }),
      2: listingPage({ total: 6, count: 2, start: 5, dyn: 2, srule: "Meilleures_ventes", sort: "confirmed" }),
    };
    const breal = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      pages: sales,
      popularityPages: sales,
      popularityRule: "Meilleures_ventes",
    });
    assert.equal(breal.result.completeCategoryCoverage, true);
    assert.equal(breal.result.categories[0]?.pagesRead, 2);
    assert.equal(breal.result.categories[0]?.declaredListingCount, 6);
    assert.equal(breal.result.categories[0]?.enumeratedProductLinks, 6);
    assert.equal(breal.result.categories[0]?.popularity.attempted, true);
    assert.equal(breal.result.categories[0]?.popularity.sortDiscovered, true);
    assert.equal(breal.result.categories[0]?.popularity.sortConfirmed, true);
    assert.equal(breal.result.categories[0]?.popularity.pagesRead, 2);
    assert.equal(breal.result.categories[0]?.popularity.declaredDenominator, 6);
    assert.equal(breal.result.categories[0]?.popularity.enumeratedDenominator, 6);
    assert.equal(breal.result.categories[0]?.popularity.terminalReason, "declared_count");
    assert.equal(breal.result.categories[0]?.popularity.ranking, "accepted");
    assert.equal(breal.result.families.every((item) => item.popularity?.complete === true), true);
    assert.equal(breal.result.families.every((item) => item.popularity?.ruleId === "Meilleures_ventes"), true);
    assert.equal(breal.fetched.filter((url) => url.includes(".html")).length, 6);
  });

  it("rejects a Breal popularity walk that does not confirm the sales rule or the final page", async () => {
    const unconfirmed = {
      1: listingPage({
        total: 2,
        count: 2,
        start: 1,
        dyn: 2,
        srule: "Meilleures_ventes",
        sort: "other",
      }),
    };
    const hidden = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      pages: unconfirmed,
      popularityPages: unconfirmed,
      popularityRule: "Meilleures_ventes",
    });
    assert.equal(hidden.result.categories[0]?.popularity.sortDiscovered, true);
    assert.equal(hidden.result.categories[0]?.popularity.sortConfirmed, false);
    assert.equal(hidden.result.categories[0]?.popularity.terminalReason, "sort_unconfirmed");
    assert.equal(hidden.result.categories[0]?.popularity.ranking, "rejected");
    assert.equal(hidden.result.families.every((item) => item.popularity == null), true);

    const mismatched = {
      1: listingPage({
        total: 6,
        count: 4,
        start: 1,
        dyn: 4,
        nextHref: "?srule=Meilleures_ventes&page=2",
        nextStart: 4,
        pageSize: 4,
        srule: "Meilleures_ventes",
        sort: "confirmed",
      }),
      2: listingPage({ total: 6, count: 1, start: 5, dyn: 4, srule: "Meilleures_ventes", sort: "confirmed" }),
    };
    const rejected = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      pages: {
        1: listingPage({ total: 2, count: 2, start: 1, dyn: 2 }),
      },
      popularityPages: mismatched,
      popularityRule: "Meilleures_ventes",
    });
    assert.equal(rejected.result.categories[0]?.popularity.ranking, "rejected");
    assert.equal(rejected.result.categories[0]?.popularity.terminalReason, "declared_mismatch");
    assert.equal(rejected.result.categories[0]?.popularity.pagesRead, 2);
    assert.equal(rejected.result.families.every((item) => item.popularity == null), true);
  });

  it("keeps a failed product read from completing coverage", async () => {
    const pages = { 1: listingPage({ total: 1, count: 1, start: 1, dyn: 1 }) };
    const { result } = await collect({
      categoryUrl: BONOBO,
      retailerId: "bonoboplanet.com",
      pages,
      failExtraction: true,
    });
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.categories[0]?.coverageReason, "extraction_failure");
    assert.equal(result.categories[0]?.enumeratedProductLinks, 1);
    assert.equal(result.categories[0]?.declaredListingCount, 1);
  });
});

describe("secondary rendered-count evidence", () => {
  it("completes the live Bonobo remainder 108 + 26 = 134 when the display counter disagrees", async () => {
    const pages = {
      1: listingPage({ total: 134, count: 54, start: 1, dyn: 54, nextHref: "?page=2", nextStart: 54, pageSize: 54 }),
      2: listingPage({ total: 134, count: 54, start: 55, dyn: 54, nextHref: "?page=3", nextStart: 108, pageSize: 54 }),
      3: listingPage({ total: 134, count: 26, start: 109, dyn: 54 }),
    };
    const finalUrl = `${BONOBO}?page=3`;
    const prior = new Set(Array.from({ length: 108 }, (_, index) => pid(index + 1)));
    const terminal = listingContinuation(pages[3], finalUrl, {
      knownPageSize: 54,
      enumeratedBefore: 108,
      priorColorIdentities: prior,
    });
    assert.equal(terminal.kind, "end");
    assert.equal(terminal.evidence, "declared_count");
    assert.equal(terminal.completion.clause, "declared_count");
    assert.equal(terminal.completion.expectedFinalCount, 26);
    assert.equal(terminal.completion.actualFinalCount, 26);
    assert.equal(terminal.completion.declaredTotal, 134);
    assert.equal(terminal.completion.identity, "color_card");
    assert.equal(terminal.completion.renderedCount, 54);
    assert.equal(terminal.completion.renderedCountDisagrees, true);
    const withoutContinuity = listingContinuation(pages[3], finalUrl, { knownPageSize: 54 });
    assert.equal(withoutContinuity.kind, "unresolved");
    assert.equal(withoutContinuity.evidence, "declared_mismatch");
    assert.equal(withoutContinuity.completion.clause, "rendered_count_disagrees");

    const { result, fetched } = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages });
    const category = result.categories[0];
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(category?.coverageReason, "natural_end");
    assert.equal(category?.pagesRead, 3);
    assert.equal(category?.declaredListingCount, 134);
    assert.equal(category?.enumeratedProductLinks, 134);
    assert.equal(category?.completion?.clause, "declared_count");
    assert.equal(category?.completion?.expectedFinalCount, 26);
    assert.equal(category?.completion?.actualFinalCount, 26);
    assert.equal(category?.completion?.declaredTotal, 134);
    assert.equal(category?.completion?.uniqueIdentities, 134);
    assert.equal(category?.completion?.identity, "color_card");
    assert.equal(category?.completion?.renderedCount, 54);
    assert.equal(category?.completion?.renderedCountDisagrees, true);
    assert.equal(category?.popularity.attempted, false);
    assert.equal(category?.popularity.terminalReason, "not_provided");
    assert.equal(category?.popularity.ranking, "rejected");
    assert.equal(fetched.filter((url) => url.includes(".html")).length, 134);
    assert.equal(fetched.some((url) => url.includes("Search-UpdateGrid")), false);
    const finish = parseCategoryCoverageDiagnostic(companionCategoryFinish(category!));
    assert.equal(finish?.reason, "natural_end");
    assert.equal(finish?.completion?.renderedCount, 54);
    assert.equal(finish?.completion?.renderedCountDisagrees, true);
    assert.equal(JSON.stringify(finish).includes(pid(1)), false);
  });

  it("rejects the same remainder when an authoritative condition fails", async () => {
    const shortPages = {
      1: listingPage({ total: 134, count: 54, start: 1, dyn: 54, nextHref: "?page=2", nextStart: 54, pageSize: 54 }),
      2: listingPage({ total: 134, count: 54, start: 55, dyn: 54, nextHref: "?page=3", nextStart: 108, pageSize: 54 }),
      3: listingPage({ total: 134, count: 25, start: 109, dyn: 54 }),
    };
    const short = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages: shortPages });
    assert.equal(short.result.completeCategoryCoverage, false);
    assert.equal(short.result.categories[0]?.coverageReason, "declared_mismatch");
    assert.equal(short.result.categories[0]?.completion?.clause, "rendered_count_disagrees");
    assert.equal(short.result.categories[0]?.completion?.actualFinalCount, 25);
    assert.equal(short.result.categories[0]?.completion?.renderedCountDisagrees, true);

    const overlapped = {
      1: listingPage({ total: 134, count: 54, start: 1, dyn: 54, nextHref: "?page=2", nextStart: 54, pageSize: 54 }),
      2: listingPage({ total: 134, count: 54, start: 55, dyn: 54, nextHref: "?page=3", nextStart: 108, pageSize: 54 }),
      3: listingPage({ total: 134, count: 26, start: 108, dyn: 54 }),
    };
    const duplicate = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages: overlapped });
    assert.equal(duplicate.result.completeCategoryCoverage, false);
    assert.equal(duplicate.result.categories[0]?.completion?.clause, "rendered_count_disagrees");
    assert.equal(duplicate.result.categories[0]?.completion?.uniqueIdentities, 133);
    assert.equal(duplicate.result.categories[0]?.completion?.actualFinalCount, 26);

    const gapped = listingContinuation(listingPage({ total: 134, count: 26, start: 109, dyn: 54 }), `${BONOBO}?page=3`, {
      knownPageSize: 54,
      enumeratedBefore: 0,
      priorColorIdentities: new Set(Array.from({ length: 108 }, (_, index) => pid(index + 1))),
    });
    assert.equal(gapped.completion.clause, "offset_gap");
    assert.equal(gapped.evidence, "declared_mismatch");

    const missing = listingContinuation(
      `<span class="paging-product-max-size">134</span>
        <span class="paging-product-dyn-size">54</span>
        <div class="product-grid">${cards(25, 109)}<div class="product product-tile"><a href="/robe-missing.html">Missing</a></div></div>`,
      `${BONOBO}?page=3`,
      {
        knownPageSize: 54,
        enumeratedBefore: 108,
        priorColorIdentities: new Set(Array.from({ length: 108 }, (_, index) => pid(index + 1))),
      },
    );
    assert.equal(missing.completion.clause, "missing_card_identity");

    const premature = await collect({
      categoryUrl: BONOBO,
      retailerId: "bonoboplanet.com",
      pages: {
        1: listingPage({ total: 134, count: 54, start: 1, dyn: 40 }),
      },
    });
    assert.equal(premature.result.completeCategoryCoverage, false);
    assert.equal(premature.result.categories[0]?.completion?.clause, "rendered_count_disagrees");
  });

  it("accepts a confirmed Bréal popularity walk when only the secondary counter disagrees", async () => {
    const sales = {
      1: listingPage({
        total: 6,
        count: 4,
        start: 1,
        dyn: 4,
        nextHref: "?srule=Meilleures_ventes&page=2",
        nextStart: 4,
        pageSize: 4,
        srule: "Meilleures_ventes",
        sort: "confirmed",
      }),
      2: listingPage({ total: 6, count: 2, start: 5, dyn: 4, srule: "Meilleures_ventes", sort: "confirmed" }),
    };
    const breal = await collect({
      categoryUrl: BREAL,
      retailerId: "breal.net",
      pages: sales,
      popularityPages: sales,
      popularityRule: "Meilleures_ventes",
    });
    assert.equal(breal.result.completeCategoryCoverage, true);
    assert.equal(breal.result.categories[0]?.completion?.clause, "declared_count");
    assert.equal(breal.result.categories[0]?.completion?.renderedCount, 4);
    assert.equal(breal.result.categories[0]?.completion?.renderedCountDisagrees, true);
    assert.equal(breal.result.categories[0]?.completion?.uniqueIdentities, 6);
    assert.equal(breal.result.categories[0]?.popularity.sortConfirmed, true);
    assert.equal(breal.result.categories[0]?.popularity.terminalReason, "declared_count");
    assert.equal(breal.result.categories[0]?.popularity.ranking, "accepted");
    assert.equal(breal.result.categories[0]?.popularity.enumeratedDenominator, 6);
    assert.equal(breal.result.families.every((item) => item.popularity?.complete === true), true);
    assert.equal(breal.result.families.every((item) => item.popularity?.ruleId === "Meilleures_ventes"), true);
  });

  it("keeps missing color-level size evidence visible", () => {
    const reading = watchingReading();
    reading.availability = {
      confirmedInventory: false,
      state: "observed",
      available: 4,
      unavailable: 1,
      unknown: 0,
      conflicting: 0,
      observedColors: 1,
      knownColors: 2,
    };
    const text = availabilitySentences(reading, getTenantMessages("en").monitor.commercial).join(" ");
    assert.match(text, /Size evidence covers 1 of 2 colors/);
    assert.equal(reading.availability.observedColors, 1);
    assert.equal(reading.availability.knownColors, 2);
  });
});

describe("bounded completion diagnostics", () => {
  it("persists the terminal clause and drops unbounded or legacy-incompatible noise", async () => {
    const pages = {
      1: listingPage({ total: 3, count: 2, start: 1, dyn: 2, nextHref: "?page=2", nextStart: 2, pageSize: 2 }),
      2: listingPage({ total: 3, count: 1, start: 3, dyn: 1 }),
    };
    const { result } = await collect({ categoryUrl: BONOBO, retailerId: "bonoboplanet.com", pages });
    const finish = companionCategoryFinish(result.categories[0]!);
    const parsed = parseCategoryCoverageDiagnostic(finish);
    assert.equal(parsed?.completion?.clause, "declared_count");
    assert.equal(parsed?.completion?.renderedCount, 1);
    assert.equal(parsed?.completion?.renderedCountDisagrees, false);
    assert.equal(parsed?.popularity?.terminalReason, "not_provided");
    assert.equal(JSON.stringify(parsed).includes("<"), false);
    assert.equal(JSON.stringify(parsed).includes(pid(1)), false);
    const legacy = parseCategoryCoverageDiagnostic({
      categoryUrl: BONOBO,
      reason: "declared_mismatch",
      pagesRead: 3,
      declaredListingCount: 134,
      enumeratedProductLinks: 134,
    });
    assert.equal(legacy?.completion, undefined);
    assert.equal(legacy?.popularity, undefined);
    const earlierFinish = parseCategoryCoverageDiagnostic({
      categoryUrl: BONOBO,
      reason: "natural_end",
      pagesRead: 1,
      declaredListingCount: 1,
      enumeratedProductLinks: 1,
      completion: {
        clause: "declared_count",
        expectedFinalCount: 1,
        actualFinalCount: 1,
        declaredTotal: 1,
        uniqueIdentities: 1,
        identity: "color_card",
        termination: "declared_count",
      },
    });
    assert.equal(earlierFinish?.completion?.clause, "declared_count");
    assert.equal(earlierFinish?.completion?.renderedCount, undefined);
    assert.equal(earlierFinish?.completion?.renderedCountDisagrees, undefined);
    const unboundedCounter = parseCategoryCoverageDiagnostic({
      ...finish,
      completion: { ...finish.completion, renderedCount: 100001, renderedCountDisagrees: true },
    });
    assert.equal(unboundedCounter?.completion?.clause, "declared_count");
    assert.equal(unboundedCounter?.completion?.renderedCount, undefined);
    assert.equal(unboundedCounter?.completion?.renderedCountDisagrees, true);
    const noisy = parseCategoryCoverageDiagnostic({
      ...finish,
      completion: { ...finish.completion, clause: "<script>" },
    });
    assert.equal(noisy?.reason, "natural_end");
    assert.equal(noisy?.completion, undefined);
    const merged = mergeCategoryCoverageDiagnostics([legacy!], [finish]);
    assert.equal(merged[0]?.completion?.clause, "declared_count");
    assert.equal(merged[0]?.enumeratedProductLinks, 3);
  });
});

describe("worth watching semantics", () => {
  it("separates unsupported, missing, zero, and a qualifying count in six languages", () => {
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["bonobo"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["breal"], candidates: 0, observedStates: ["missing"] }),
      { state: "incomplete" },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["breal"], candidates: 0, observedStates: ["reported"] }),
      { state: "evaluated", candidates: 0 },
    );
    assert.deepEqual(
      summarizeWorthWatching({ loading: false, sourceIds: ["breal"], candidates: 2, observedStates: ["reported"] }),
      { state: "evaluated", candidates: 2 },
    );
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["toscane"], candidates: 0, observedStates: [] }), {
      state: "evaluated",
      candidates: 0,
    });
    const expected = {
      en: ["Not provided by retailer", "Popularity position unavailable"],
      fr: ["Non fourni par le détaillant", "Position de popularité indisponible"],
      es: ["No proporcionado por el minorista", "Posición de popularidad no disponible"],
      it: ["Non fornito dal rivenditore", "Posizione di popolarità non disponibile"],
      de: ["Vom Händler nicht bereitgestellt", "Beliebtheitsposition nicht verfügbar"],
      pt: ["Não fornecido pelo retalhista", "Posição de popularidade indisponível"],
    };
    for (const language of ORGANIZATION_LANGUAGES) {
      const commercial = getTenantMessages(language).monitor.commercial;
      assert.equal(commercial.popularityNotProvided, expected[language][0]);
      assert.equal(commercial.popularityIncomplete, expected[language][1]);
      const unsupported = renderToStaticMarkup(
        createElement(IntelligenceResults, view(language, ["bonobo"], [], [])),
      );
      const missing = renderToStaticMarkup(
        createElement(IntelligenceResults, view(language, ["breal"], ["missing"], [])),
      );
      assert.match(unsupported, new RegExp(escapeRegExp(expected[language][0])));
      assert.match(missing, new RegExp(escapeRegExp(expected[language][1])));
      assert.match(unsupported, /data-popularity-support="unsupported"/);
      assert.match(missing, /data-popularity-support="incomplete"/);
    }
    const zero = renderToStaticMarkup(
      createElement(IntelligenceResults, view("en", ["breal"], ["reported"], [])),
    );
    assert.match(zero, /data-popularity-support="evaluated"/);
    assert.match(zero, /data-summary-count="0"/);
    const qualified = renderToStaticMarkup(
      createElement(IntelligenceResults, view("en", ["breal"], ["reported"], [watchingReading()])),
    );
    assert.match(qualified, /data-popularity-support="evaluated"/);
    assert.match(qualified, /data-summary-count="1"/);
  });
});

describe("weekly and companion compatibility", () => {
  it("keeps Toscane public, 0.4.0 optional fields, and unknown variant states", async () => {
    assert.equal(companionVersionAccepted("0.4.0"), true);
    assert.equal(companionVersionAccepted("0.4.1"), true);
    assert.equal(browserPopularitySupport("toscane"), "server");
    assert.equal(weeklyReadOrganization("toscane", ORG), null);
    assert.equal(readBrowserFamilyEvidence({}, "bonobo"), null);
    const unknown = readBrowserFamilyEvidence(
      { variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "UNKNOWN" }] },
      "bonobo",
    );
    assert.equal(unknown?.variants[0]?.state, "UNKNOWN");
    const previous = process.env.ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES;
    process.env.ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES = "on";
    try {
      const skipped = await persistBrowserWeeklyBaseline({
        store: createMemoryMonitorStore(),
        organizationId: ORG,
        registeredSourceId: "toscane",
        selection: { mode: "categories", categoryUrls: [BONOBO], categoryIds: ["robes"] },
        observations: [],
        reports: [],
        now: "2026-12-10T12:00:00.000Z",
        complete: true,
      });
      assert.equal(skipped.action, "skipped");
      const partial = await persistBrowserWeeklyBaseline({
        store: createMemoryMonitorStore(),
        organizationId: ORG,
        registeredSourceId: "bonobo",
        selection: { mode: "categories", categoryUrls: [BONOBO], categoryIds: ["robes"] },
        observations: [],
        reports: [],
        now: "2026-12-10T12:00:00.000Z",
        complete: false,
      });
      assert.equal(partial.action, "skipped");
    } finally {
      if (previous === undefined) delete process.env.ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES;
      else process.env.ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES = previous;
    }
  });
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function view(
  language: (typeof ORGANIZATION_LANGUAGES)[number],
  executionSourceIds: readonly string[],
  popularityStates: readonly string[],
  analysisWatching: readonly CommercialReading[],
) {
  return {
    copy: getTenantMessages(language).monitor,
    locale: language,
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
      retailers: ["Bréal"],
      categories: ["Robes"],
      wholeCatalog: false,
      executedAt: "2026-12-10T12:00:00.000Z",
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
    analysisWatching,
    executionSourceIds,
    popularityStates,
  };
}

function watchingReading(): CommercialReading {
  return {
    sourceId: "breal",
    retailer: "Bréal",
    productUrl: "https://www.breal.net/robe-36125282222001111.html",
    observedAt: "2026-12-10T12:00:00.000Z",
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 1 },
    assortment: { status: "initial", added: null, removed: null },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 1,
      unavailable: 0,
      unknown: 1,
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
      priorAmount: null,
      direction: null,
      origin: "observed",
    },
  };
}
