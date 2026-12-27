/**
 * GATE M7.6A — product card and Athena Pick price presentation.
 * Currency is shown only with a numeric amount. Missing amounts use the existing placeholder.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import type { PickEntry } from "../../lib/monitor/athenaPicks";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { en } from "../../lib/tenantI18n/messages/en";

const PLACEHOLDER = "—";

function cardModel(
  priceAmount: string | null,
  currency: string | null,
  observationId = "obs",
): CustomerIntelligenceResult {
  return {
    observationId,
    sourceId: "marks-and-spencer",
    retailer: "Marks & Spencer",
    productName: "Cotton shirt",
    category: "shirts",
    priceAmount,
    currency,
    observedAt: "2026-12-02T10:00:00.000Z",
    productUrl: "https://www.marksandspencer.com/cotton-shirt",
    imageUrl: "https://www.marksandspencer.com/cotton-shirt.jpg",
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
}

function renderCard(priceAmount: string | null, currency: string | null): string {
  return renderToStaticMarkup(
    createElement(IntelligenceProductCard, {
      card: cardModel(priceAmount, currency),
      copy: en.monitor.intelligence.resultsView,
      locale: "en",
      imageUnavailable: en.monitor.states.imageUnavailable,
      openProduct: en.monitor.results.openProduct,
      observedAt: en.monitor.results.observedAt,
      changeLabels: en.monitor.changes,
    }),
  );
}

function cardPriceText(html: string): string {
  const match = html.match(/<p class="text-white\/85 hyphens-none break-normal">([^<]*)<\/p>/);
  assert.ok(match, "standard opportunity card price line");
  return match[1] ?? "";
}

function pickEntry(priceAmount: string | null, currency: string | null): PickEntry {
  return {
    result: cardModel(priceAmount, currency, "pick"),
    reading: null,
  };
}

function renderPicks(priceAmount: string | null, currency: string | null): string {
  return renderToStaticMarkup(
    createElement(IntelligenceResults, {
      copy: en.monitor,
      locale: "en",
      loading: false,
      results: [cardModel(priceAmount, currency, "pick")],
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
      distribution: { exceptional: 0, strong: 1, emerging: 0 },
      filterSources: [],
      filterCategories: [],
      scope: {
        monitorName: "M&S shirts",
        execution: "latest",
        retailers: ["Marks & Spencer"],
        categories: ["shirts"],
        wholeCatalog: false,
        executedAt: "2026-12-02T10:00:00.000Z",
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
      analysisPicks: [pickEntry(priceAmount, currency)],
    }),
  );
}

function pickPriceText(html: string): string {
  const match = html.match(/data-pick-price[^>]*>([^<]*)</);
  assert.ok(match, "Athena Pick price line");
  return match[1] ?? "";
}

describe("price presentation", () => {
  it("renders a numeric GBP price on the standard opportunity card", () => {
    const html = renderCard("39.00", "GBP");
    assert.equal(cardPriceText(html), "39.00 GBP");
    assert.match(html, /data-intelligence-card="obs"/);
    assert.match(html, /data-product-portrait/);
    assert.match(html, /data-score="4"/);
    assert.match(html, /href="https:\/\/www.marksandspencer.com\/cotton-shirt"/);
  });

  it("renders a numeric EUR price on the standard opportunity card", () => {
    assert.equal(cardPriceText(renderCard("40.00", "EUR")), "40.00 EUR");
  });

  it("uses the missing-price placeholder when the card amount is null and currency is GBP", () => {
    const html = renderCard(null, "GBP");
    assert.equal(cardPriceText(html), PLACEHOLDER);
    assert.doesNotMatch(html, />GBP</);
  });

  it("uses the missing-price placeholder when the card amount is null and currency is EUR", () => {
    const html = renderCard(null, "EUR");
    assert.equal(cardPriceText(html), PLACEHOLDER);
    assert.doesNotMatch(html, />EUR</);
  });

  it("uses the missing-price placeholder when the card amount and currency are both missing", () => {
    assert.equal(cardPriceText(renderCard(null, null)), PLACEHOLDER);
  });

  it("preserves a valid zero amount on the standard opportunity card", () => {
    assert.equal(cardPriceText(renderCard("0", "GBP")), "0 GBP");
    assert.equal(cardPriceText(renderCard("0.00", "EUR")), "0.00 EUR");
  });

  it("renders Athena Pick prices with the same numeric, missing, and zero rules", () => {
    assert.equal(pickPriceText(renderPicks("39.00", "GBP")), "39.00 GBP");
    assert.equal(pickPriceText(renderPicks("40.00", "EUR")), "40.00 EUR");
    assert.equal(pickPriceText(renderPicks(null, "GBP")), PLACEHOLDER);
    assert.equal(pickPriceText(renderPicks(null, "EUR")), PLACEHOLDER);
    assert.equal(pickPriceText(renderPicks(null, null)), PLACEHOLDER);
    assert.equal(pickPriceText(renderPicks("0", "GBP")), "0 GBP");
    const missingGbp = renderPicks(null, "GBP");
    assert.match(missingGbp, /data-athena-pick="pick"/);
    assert.match(missingGbp, /data-pick-name/);
    assert.match(missingGbp, /data-pick-thumb/);
    assert.doesNotMatch(missingGbp.slice(missingGbp.indexOf("data-athena-picks"), missingGbp.indexOf("data-score-distribution")), />GBP</);
  });
});
