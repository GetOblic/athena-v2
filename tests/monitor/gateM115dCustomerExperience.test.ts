/**
 * GATE M11.5D surgical UX refinements.
 * Presentation and copy only. No scoring, selection, or acquisition changes.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { JSDOM } from "jsdom";

import { CommercialCardBadges } from "../../components/monitor/CommercialCardBadges";
import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { MonitorInfoDisclosure } from "../../components/monitor/MonitorInfoDisclosure";
import { ProductLifecycleIndicators } from "../../components/monitor/ProductLifecycleIndicators";
import { ScoreV2Indicators } from "../../components/monitor/ScoreV2Indicators";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import { formatMonitorDate, formatMonitorDateTime } from "../../lib/monitor/monitorDate";
import type { CustomerScoreV2Reading } from "../../lib/monitor/scoreV2Result";
import { scoreV2CustomerReadEnabled } from "../../services/monitor/scoreV2/customerReadGate";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { en } from "../../lib/tenantI18n/messages/en";

const COPIES = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

function keysOf(value: unknown, prefix = ""): string[] {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

function commercial(overrides: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: "https://www.pamelascott.com/products/ranked-dress",
    observedAt: "2026-12-09T08:00:00.000Z",
    cycle: "compared",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "initial", added: null, removed: null },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 8,
      unavailable: 0,
      unknown: 0,
      conflicting: 0,
    },
    popularity: [
      {
        category: "Dresses",
        position: 12,
        denominator: 80,
        priorPosition: 15,
        comparable: true,
        verifiedSales: false,
        uniqueFamilyRank: true,
        granularity: "product_card",
        state: "reported",
      },
    ],
    price: {
      status: "initial",
      amount: "79.00",
      currency: "EUR",
      priorAmount: null,
      direction: null,
      origin: "observed",
    },
    ...overrides,
  };
}

function score(): CustomerScoreV2Reading {
  return {
    interpretationRevision: "M8.5A",
    methodologyId: "COMMERCIAL_SIGNAL_SCORE",
    methodologyVersion: 1,
    methodologyRevision: "M8.3A",
    adapterRevision: "M8.4C",
    assessmentCutoff: "2026-12-14T12:00:00.000Z",
    evaluationTimestamp: "2026-12-14T12:00:00.000Z",
    familyIdentity: "pamela-scott:offer",
    scope: "public",
    scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
    profileId: "CSS-SNAP-AB-v1",
    interpretation: "offer_and_purchasability",
    withheld: false,
    withholdingReasons: [],
    adapterReasons: [],
    published: {
      scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
      profileId: "CSS-SNAP-AB-v1",
      interpretation: "offer_and_purchasability",
      customerLabel: "Offer and Purchasability Score",
      rawScore: 64.2,
      displayedScore: 64,
      scale: 100,
      band: "Broad",
    },
    familyEligibility: {
      A01: { eligible: true, reasons: [] },
      B01: { eligible: true, reasons: [] },
      C08: { eligible: false, reasons: ["RANKING_NOT_PROVIDED"] },
      C04: { eligible: false, reasons: ["RANKING_NOT_PROVIDED"] },
      B02B03: { eligible: false, reasons: ["PROFILE_MINIMUM_FAILED"] },
      A02: { eligible: false, reasons: ["PROFILE_MINIMUM_FAILED"] },
      persistence: { eligible: false, reasons: ["PERSISTENCE_SERIES_INCOMPLETE"] },
    },
    familyScores: { S_A: 0.8, S_B: 0.7, S_C: null, S_D: null },
    contributingFamilies: ["A", "B"],
    components: [],
    qualifiers: [],
    evidenceQuality: {
      assessmentCutoff: "2026-12-14T12:00:00.000Z",
      assessmentTimestamp: "2026-12-14T08:00:00.000Z",
      profile: 0.82,
      profileBand: "High",
      coverage: 0.75,
      factors: null,
      eligibleCoverageMembers: ["A01", "B01"],
      ineligibleCoverageMembers: ["C08", "D01"],
      selectedProfileId: "CSS-SNAP-AB-v1",
    },
    coverage: {
      evidenceQualityCoverage: 0.75,
      weeklyCyclesUsed: ["2026-W51"],
      v1Fallback: false,
      overlappingCategoryRows: 1,
      excludedAfterCutoff: 0,
    },
    historicalDepth: "snapshot",
    currentFreshness: {
      evaluationTimestamp: "2026-12-14T12:00:00.000Z",
      latestAcquiredAt: "2026-12-14T08:00:00.000Z",
      ageDays: 0.2,
      freshness: 1,
    },
    fingerprint: "offer",
    v1Fallback: false,
    globalNumericalRanking: null,
    qualifiedAvailabilityMovement: null,
  };
}

describe("GATE M11.5D surgical UX refinements", () => {
  it("keeps six-locale Monitor keys aligned and uses the approved editorial labels", () => {
    const englishKeys = keysOf(monitorCopyEn);
    for (const copy of COPIES) {
      assert.deepEqual(keysOf(copy), englishKeys);
      assert.equal(copy.history.analyzed.includes("famil"), false);
      assert.match(copy.commercial.variantBreadthMany, /\{count\}/);
      assert.equal(copy.commercial.currentPrice.trim().length > 0, true);
      assert.equal(copy.intelligence.automaticMethodNote.trim().length > 0, true);
      assert.equal(copy.intelligence.cardFace.popularityRankMove.includes("{prior}"), true);
    }
    assert.equal(monitorCopyEn.history.analyzed, "Products analyzed");
    assert.equal(monitorCopyEn.commercial.variantBreadthMany, "{count} identified product options");
    assert.equal(monitorCopyEn.commercial.initial, "First reading — no earlier comparable data");
    assert.equal(monitorCopyEn.commercial.currentPrice, "Current price");
    assert.equal(monitorCopyEn.commercial.price, "Price changes");
    assert.match(monitorCopyEn.intelligence.automaticMethodNote, /collection|collected/);
    assert.match(monitorCopyEn.commercial.watchingPositionMany, /colour listings/);
    assert.equal(monitorCopyEn.intelligence.cardFace.popularityRankMove, "Product popularity rank {prior} → {position}");
    assert.equal(
      monitorCopyEn.intelligence.explanations.coloursAndPatterns,
      "The number of distinct colours or patterns Athena observed for this product.",
    );
    for (const copy of COPIES) {
      assert.equal(copy.intelligence.explanations.coloursAndPatterns.trim().length > 0, true);
      assert.notEqual(copy.intelligence.explanations.coloursAndPatterns, copy.intelligence.explanations.productOptions);
    }
  });

  it("does not enable Score V2 customer read unless the environment value is exactly on", () => {
    assert.equal(scoreV2CustomerReadEnabled({}), false);
    assert.equal(scoreV2CustomerReadEnabled({ ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ: "true" }), false);
    assert.equal(scoreV2CustomerReadEnabled({ ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ: "on" }), true);
    const html = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: score(),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en-US",
        infoLabel: en.monitor.intelligence.explanations.moreInformation,
      }),
    );
    assert.match(html, /Offer &amp; Purchasability Score|Offer & Purchasability Score/);
    assert.match(html, />64</);
    const card = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "obs-score",
          sourceId: "pamela-scott",
          retailer: "Pamela Scott",
          productName: "Tregging uni.",
          category: "Trousers",
          priceAmount: "79.00",
          currency: "EUR",
          observedAt: "2026-12-09T08:00:00.000Z",
          productUrl: "https://www.pamelascott.com/products/tregging",
          imageUrl: null,
          score: null,
          changes: [],
          scoreV2: score(),
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en-US",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        scoreV2Copy: en.monitor.intelligence.scoreV2,
        explanations: en.monitor.intelligence.explanations,
      }),
    );
    assert.match(card, /Offer &amp; Purchasability Score|Offer & Purchasability Score/);
    assert.match(card, />64</);
  });

  it("aggregates unnamed colour availability without repeating unavailable names", () => {
    const unnamed = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          colourAvailability: [
            {
              label: null,
              observed: 2,
              available: 1,
              unavailable: 1,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 1, total: 2 },
            },
            {
              label: null,
              observed: 2,
              available: 2,
              unavailable: 0,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 2, total: 2 },
            },
          ],
        }),
        copy: en.monitor.commercial,
        locale: "en-US",
      }),
    );
    assert.match(unnamed, /2 unnamed colours — 3 of 4 options available/);
    assert.match(unnamed, /Individual colour names are unavailable in this observation/);
    assert.equal(unnamed.match(/Colour name unavailable/g)?.length ?? 0, 0);

    const mixed = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          colourAvailability: [
            {
              label: "Navy",
              observed: 2,
              available: 2,
              unavailable: 0,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 2, total: 2 },
            },
            {
              label: null,
              observed: 2,
              available: 1,
              unavailable: 1,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 1, total: 2 },
            },
          ],
        }),
        copy: en.monitor.commercial,
        locale: "en-US",
      }),
    );
    assert.match(mixed, /Navy — 2 of 2 options available/);
    assert.match(mixed, /1 unnamed colour — 1 of 2 options available/);
    assert.match(mixed, /Individual colour names are unavailable in this observation/);

    const duplicate = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          availability: {
            confirmedInventory: false,
            state: "observed",
            available: 3,
            unavailable: 1,
            unknown: 0,
            conflicting: 0,
          },
          colourAvailability: [
            {
              label: null,
              observed: 2,
              available: 1,
              unavailable: 1,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 1, total: 2 },
            },
            {
              label: null,
              observed: 2,
              available: 2,
              unavailable: 0,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 2, total: 2 },
            },
          ],
        }),
        copy: en.monitor.commercial,
        locale: "en-US",
      }),
    );
    assert.doesNotMatch(duplicate, /2 unnamed colours — 3 of 4 options available/);
    assert.match(duplicate, /Individual colour names are unavailable in this observation/);
  });

  it("uses current price, first-reading copy, heading info icons and unambiguous dates", () => {
    const initial = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial(),
        copy: en.monitor.commercial,
        locale: "en-US",
        explanations: en.monitor.intelligence.explanations,
      }),
    );
    assert.match(initial, /Current price/);
    assert.match(initial, /First reading — no earlier comparable data/);
    assert.doesNotMatch(initial, /Price changes/);
    assert.match(initial, /data-monitor-info/);
    assert.match(formatMonitorDate("2026-12-09T08:00:00.000Z", "en-US"), /2026/);
    assert.match(formatMonitorDateTime("2026-12-09T08:00:00.000Z", "en-US"), /2026/);
    assert.match(initial, /Dec 9, 2026|9 Dec 2026/);

    const compared = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          assortment: { status: "unchanged", added: 0, removed: 0 },
          price: {
            status: "comparable",
            amount: "79.00",
            currency: "EUR",
            priorAmount: "69.00",
            direction: "increased",
            origin: "observed",
          },
        }),
        copy: en.monitor.commercial,
        locale: "en-US",
      }),
    );
    assert.match(compared, /Price changes/);

    const infoDisclosureProps: ComponentProps<typeof MonitorInfoDisclosure> = {
      label: "More information",
      heading: "Available options",
      children: "Athena records whether product options appeared available.",
    };
    const info = renderToStaticMarkup(createElement(MonitorInfoDisclosure, infoDisclosureProps));
    assert.match(info, /Available options/);
    assert.match(info, /aria-label="Available options. More information"/);
    assert.match(info, /<details/);
    assert.match(info, /<summary/);
  });

  it("explains unavailable product totals, clarifies automatic analysis and keeps card alignment surgical", () => {
    const dashboard = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 1, modelsAnalyzed: 0, distinctSources: 1 },
        cards: [
          {
            id: "m1",
            name: "Toscane",
            capability: "Bestseller Intelligence",
            retailers: "Toscane",
            scope: "Trousers",
            status: "Not analyzed yet",
            lastAnalysis: null,
            modelsAnalyzed: null,
            acquisition: "automatic",
          },
        ],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(dashboard, /Unavailable until a completed analysis is available/);
    assert.match(dashboard, /Automatic analysis describes how Athena collected the observations/);

    const resultsSource = readFileSync(new URL("../../components/monitor/IntelligenceResults.tsx", import.meta.url), "utf8");
    const cardSource = readFileSync(new URL("../../components/monitor/IntelligenceProductCard.tsx", import.meta.url), "utf8");
    assert.match(resultsSource, /items-start gap-4 sm:grid-cols-2 xl:grid-cols-3" data-intelligence-list/);
    assert.match(resultsSource, /items-stretch gap-x-8 gap-y-8 sm:grid-cols-2 sm:gap-y-0 xl:grid-cols-3" data-watching-grid/);
    assert.match(cardSource, /self-start/);
    assert.match(cardSource, /sm:grid-rows-subgrid/);

    const badges = renderToStaticMarkup(
      createElement(CommercialCardBadges, {
        commercial: commercial({
          popularity: [
            {
              category: "Dresses",
              position: 4,
              denominator: 80,
              priorPosition: 8,
              comparable: true,
              verifiedSales: false,
              uniqueFamilyRank: true,
              granularity: "product_card",
              state: "reported",
            },
          ],
        }),
        scoreV2: {
          ...score(),
          familyEligibility: {
            ...score().familyEligibility,
            C04: { eligible: true, reasons: [] },
          },
        },
        copy: en.monitor.intelligence.cardFace,
        locale: "en-US",
      }),
    );
    assert.match(badges, /Product popularity rank 8 → 4/);
  });

  it("keeps results grids from stretching neighbouring cards when insights expand", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en-US",
        loading: false,
        results: [],
        total: 0,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "price_asc",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 0, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "M11.5D",
          execution: "latest",
          retailers: ["Pamela Scott"],
          categories: ["Dresses"],
          wholeCatalog: false,
          executedAt: "2026-12-09T08:00:00.000Z",
          status: "completed",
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
        modelsAnalyzed: null,
      }),
    );
    assert.match(html, /data-models-analyzed-unavailable/);
    assert.match(html, /did not record a successful unique-product count/);
    assert.match(html, /Dec 9, 2026|9 Dec 2026/);
  });

  it("keeps commercial figures visible and parks contextual explanations below the tile grid", () => {
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial(),
        copy: en.monitor.commercial,
        locale: "en-US",
        explanations: en.monitor.intelligence.explanations,
      }),
    );
    assert.match(html, /data-commercial-info/);
    assert.match(html, /data-breadth-count="4"/);
    assert.match(html, /79\.00 EUR|EUR 79\.00|79.00/);
    assert.doesNotMatch(html, /data-commercial-info-panel/);
    assert.doesNotMatch(html, /The number of distinct colours or patterns Athena observed for this product/);
    assert.doesNotMatch(html, /Each distinct configuration is a product option/);
    const source = readFileSync(new URL("../../components/monitor/CommercialIndicators.tsx", import.meta.url), "utf8");
    assert.match(source, /data-commercial-info-panel/);
    assert.match(source, /w-full rounded-2xl/);
    assert.match(source, /explanations\.coloursAndPatterns/);
    assert.match(source, /explanations\.productOptions/);
    assert.doesNotMatch(source, /MonitorInfoDisclosure/);
  });

  it("does not repeat Last observed on the Score V2 freshness line", () => {
    const current = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: score(),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en-US",
      }),
    );
    assert.match(current, /Last observed/);
    assert.equal(current.split("Last observed").length - 1, 1);
    assert.match(current, /data-score-v2-freshness/);
    assert.match(current, />64</);
    assert.match(current, /Offer &amp; Purchasability Score|Offer & Purchasability Score/);

    const stale = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: {
          ...score(),
          currentFreshness: {
            evaluationTimestamp: "2026-12-30T12:00:00.000Z",
            latestAcquiredAt: "2026-12-09T20:10:00.000Z",
            ageDays: 21,
            freshness: 0.2,
          },
        },
        copy: en.monitor.intelligence.scoreV2,
        locale: "en-US",
      }),
    );
    assert.match(stale, /Historical observation · /);
    assert.match(stale, /21 days old/);
    assert.doesNotMatch(stale, /Last observed · Last observed|Last observed: Last observed/);
    assert.equal((stale.match(/Last observed/g) ?? []).length, 0);
  });
});

function ensureDom(): HTMLElement {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/monitor",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: window });
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: window.document });
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: window.navigator });
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.MutationObserver = window.MutationObserver;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return window.document.getElementById("root")!;
}

describe("GATE M11.5D contextual information interaction", () => {
  it("opens one full-width commercial explanation at a time and closes it from the same control", async () => {
    const container = ensureDom();
    const root: Root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(CommercialIndicators, {
          reading: commercial(),
          copy: en.monitor.commercial,
          locale: "en-US",
          explanations: en.monitor.intelligence.explanations,
        }),
      );
    });
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("[data-commercial-info]")];
    assert.equal(buttons.length, 3);
    assert.equal(container.querySelector("[data-breadth-count='4']")?.textContent, "4");
    await act(async () => {
      buttons[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const panel = container.querySelector("[data-commercial-info-panel]");
    assert.ok(panel);
    assert.equal(panel?.className.includes("w-full"), true);
    assert.equal(
      panel?.textContent,
      `${en.monitor.commercial.breadth}${en.monitor.intelligence.explanations.coloursAndPatterns}`,
    );
    assert.equal(container.querySelector("[data-breadth-count='4']")?.textContent, "4");
    assert.equal(buttons[0]?.getAttribute("aria-expanded"), "true");
    await act(async () => {
      buttons[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    assert.equal(container.querySelectorAll("[data-commercial-info-panel]").length, 1);
    assert.equal(
      container.querySelector("[data-commercial-info-panel]")?.textContent,
      `${en.monitor.commercial.availability}${en.monitor.intelligence.explanations.productOptions}`,
    );
    assert.equal(buttons[0]?.getAttribute("aria-expanded"), "false");
    assert.equal(buttons[1]?.getAttribute("aria-expanded"), "true");
    await act(async () => {
      buttons[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      buttons[1]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    assert.equal(container.querySelector("[data-commercial-info-panel]"), null);
    await act(async () => {
      buttons[2]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    assert.equal(
      container.querySelector("[data-commercial-info-panel]")?.textContent,
      `${en.monitor.commercial.popularity}${en.monitor.intelligence.explanations.popularityRank}`,
    );
    await act(async () => {
      root.unmount();
    });
  });

  it("hides the duplicated tracking-period qualification only while that explanation is open", () => {
    const html = renderToStaticMarkup(
      createElement(ProductLifecycleIndicators, {
        reading: {
          firstObservedAt: "2026-12-01T08:00:00.000Z",
          latestObservedAt: "2026-12-14T08:00:00.000Z",
          observedSpanDays: 13,
        },
        copy: en.monitor.intelligence.lifecycle,
        locale: "en-US",
        infoLabel: en.monitor.intelligence.explanations.moreInformation,
        trackingPeriodExplanation: en.monitor.intelligence.explanations.trackingPeriod,
      }),
    );
    assert.match(html, /Tracking period/);
    assert.match(html, /13 days/);
    assert.match(html, /data-lifecycle-qualification/);
    assert.match(html, /\[\[data-product-lifecycle\]:has\(\[data-monitor-info\]\[open\]\)_&amp;\]:hidden|\[\[data-product-lifecycle\]:has\(\[data-monitor-info\]\[open\]\)_&\]:hidden/);
    const source = readFileSync(new URL("../../components/monitor/ProductLifecycleIndicators.tsx", import.meta.url), "utf8");
    assert.match(source, /\[data-product-lifecycle\]:has\(\[data-monitor-info\]\[open\]\)_&\]:hidden/);
    const spanish = renderToStaticMarkup(
      createElement(ProductLifecycleIndicators, {
        reading: {
          firstObservedAt: "2026-12-01T08:00:00.000Z",
          latestObservedAt: "2026-12-14T08:00:00.000Z",
          observedSpanDays: 13,
        },
        copy: monitorCopyEs.intelligence.lifecycle,
        locale: "es",
        infoLabel: monitorCopyEs.intelligence.explanations.moreInformation,
        trackingPeriodExplanation: monitorCopyEs.intelligence.explanations.trackingPeriod,
      }),
    );
    assert.match(spanish, /Primera observación retenida/);
    assert.doesNotMatch(spanish, /\[data-monitor-info\]\[open\]/);
  });
});
