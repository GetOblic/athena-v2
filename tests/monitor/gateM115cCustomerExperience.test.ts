/**
 * GATE M11.5C customer experience and commercial clarity.
 * Presentation and copy only. No scoring, selection, or acquisition changes.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CommercialCardBadges } from "../../components/monitor/CommercialCardBadges";
import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { ScoreV2Indicators } from "../../components/monitor/ScoreV2Indicators";
import {
  CARD_FACE_BADGE_LIMIT,
  commercialCardFaceBadges,
} from "../../lib/monitor/commercialCardPresentation";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import { commercialSentenceText } from "../../lib/monitor/commercialLanguage";
import type { CustomerScoreV2Reading } from "../../lib/monitor/scoreV2Result";
import { interpolateTenantMessage } from "../../lib/tenantI18n/interpolate";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { en } from "../../lib/tenantI18n/messages/en";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";

const COPIES = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

function keysOf(value: unknown, prefix = ""): string[] {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  );
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1] ?? "").sort();
}

function commercial(overrides: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: "https://www.pamelascott.com/products/ranked-dress",
    observedAt: "2026-12-14T08:00:00.000Z",
    cycle: "compared",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "changed", added: 1, removed: 1 },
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
        uniqueFamilyRank: false,
        granularity: "color_card",
        state: "reported",
      },
    ],
    price: {
      status: "comparable",
      amount: "79.00",
      currency: "EUR",
      priorAmount: "79.00",
      direction: "unchanged",
      origin: "observed",
    },
    colourEvolution: { status: "qualified", added: 1, removed: 1 },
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
    familyIdentity: "pamela-scott:ranked",
    scope: "public",
    scoreType: "COMMERCIAL_SIGNAL_SCORE",
    profileId: "CSS-EVOL-AMA-v1",
    interpretation: "ranked_commercial_signal",
    withheld: false,
    withholdingReasons: [],
    adapterReasons: [],
    published: {
      scoreType: "COMMERCIAL_SIGNAL_SCORE",
      profileId: "CSS-EVOL-AMA-v1",
      interpretation: "ranked_commercial_signal",
      customerLabel: "Commercial Signal Score",
      rawScore: 81,
      displayedScore: 81,
      scale: 100,
      band: "Pronounced",
    },
    familyEligibility: {
      A01: { eligible: true, reasons: [] },
      B01: { eligible: true, reasons: [] },
      C08: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
      C04: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
      B02B03: { eligible: false, reasons: [] },
      A02: { eligible: true, reasons: [] },
      persistence: { eligible: false, reasons: ["PERSISTENCE_SERIES_INCOMPLETE"] },
    },
    familyScores: { S_A: 0.8, S_B: 0.8, S_C: 0.9, S_D: null },
    contributingFamilies: ["A", "B", "C"],
    components: [],
    qualifiers: [],
    evidenceQuality: {
      assessmentCutoff: "2026-12-14T12:00:00.000Z",
      assessmentTimestamp: "2026-12-14T08:00:00.000Z",
      profile: 0.8,
      profileBand: "High",
      coverage: 0.8,
      factors: null,
      eligibleCoverageMembers: ["A01", "B01"],
      ineligibleCoverageMembers: ["C08"],
      selectedProfileId: "CSS-EVOL-AMA-v1",
    },
    coverage: {
      evidenceQualityCoverage: 0.8,
      weeklyCyclesUsed: ["2026-W50", "2026-W51"],
      v1Fallback: false,
      overlappingCategoryRows: 0,
      excludedAfterCutoff: 0,
    },
    historicalDepth: "two-cycle",
    currentFreshness: {
      evaluationTimestamp: "2026-12-14T12:00:00.000Z",
      latestAcquiredAt: "2026-12-14T08:00:00.000Z",
      ageDays: 2,
      freshness: 0.8,
    },
    fingerprint: "ranked",
    v1Fallback: false,
    globalNumericalRanking: null,
    qualifiedAvailabilityMovement: null,
  };
}

describe("GATE M11.5C customer experience", () => {
  it("keeps six-locale Monitor keys and placeholders aligned", () => {
    const englishKeys = keysOf(monitorCopyEn);
    for (const copy of COPIES) {
      assert.deepEqual(keysOf(copy), englishKeys);
    }
    const interpolated = [
      monitorCopyEn.intelligence.cardFace.colourCardRankOf,
      monitorCopyEn.intelligence.cardFace.variantsAvailable,
      monitorCopyEn.commercial.colourAvailabilityEstablished,
      monitorCopyEn.commercial.sizeAvailabilityEstablished,
      monitorCopyEn.commercial.rangeAddedMany,
      monitorCopyEn.commercial.popularityPosition,
    ];
    for (const copy of COPIES) {
      assert.deepEqual(placeholders(copy.intelligence.cardFace.colourCardRankOf), placeholders(interpolated[0]!));
      assert.deepEqual(placeholders(copy.intelligence.cardFace.variantsAvailable), placeholders(interpolated[1]!));
      assert.deepEqual(placeholders(copy.commercial.colourAvailabilityEstablished), placeholders(interpolated[2]!));
      assert.deepEqual(placeholders(copy.commercial.sizeAvailabilityEstablished), placeholders(interpolated[3]!));
      assert.equal(copy.commercial.unnamedColour.trim().length > 0, true);
      assert.notEqual(copy.subtitle, "");
    }
    for (const language of ORGANIZATION_LANGUAGES) {
      const monitor = getTenantMessages(language).monitor;
      const rendered = interpolateTenantMessage(monitor.intelligence.cardFace.colourCardRankOf, {
        ordinal: "1st",
        denominator: "70",
      });
      assert.equal(rendered.includes("{"), false);
    }
    assert.equal(monitorCopyFr.intelligence.metrics.models, "Produits analysés");
    assert.equal(monitorCopyFr.commercial.breadth, "Couleurs et motifs");
    assert.equal(monitorCopyFr.intelligence.scoreV2.details, "Comprendre ce score");
    assert.match(monitorCopyFr.intelligence.scoreV2.withheldSignalsPresent, /ne sont pas affichés/);
    assert.doesNotMatch(monitorCopyEs.intelligence.scoreV2.withheldSignalsPresent, /retuvieron/);
    assert.doesNotMatch(monitorCopyIt.intelligence.scoreV2.withheldSignalsPresent, /trattenuti/);
    assert.doesNotMatch(monitorCopyDe.intelligence.scoreV2.withheldSignalsPresent, /zurückgehalten/);
    assert.doesNotMatch(monitorCopyPt.intelligence.scoreV2.withheldSignalsPresent, /retidos/);
  });

  it("uses the approved Monitor introduction, empty state and creation guidance", () => {
    assert.equal(monitorCopyEn.title, "Market Intelligence");
    assert.equal(
      monitorCopyEn.subtitle,
      "Understand what retailers offer, identify commercially interesting products and follow changes in their ranges, prices and availability.",
    );
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 0, modelsAnalyzed: 0, distinctSources: 0 },
        cards: [],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /How Monitor works/);
    assert.match(html, /Create your first Monitor/);
    assert.match(html, /Choose the retailers and product categories you want to follow/);
    assert.match(html, /Products analyzed/);
    assert.doesNotMatch(html, /Models analyzed/);
    assert.equal(
      monitorCopyEn.intelligence.stepGuidance.review,
      "Review your selections and name your Monitor. Once it is created, run your first intelligence analysis.",
    );
    assert.match(monitorCopyEn.intelligence.saveConfigurationNote, /remain unchanged until a new analysis is completed/);
    assert.match(
      monitorCopyEn.intelligence.capabilities.BESTSELLER_INTELLIGENCE.description,
      /where reliable information is available/,
    );
  });

  it("explains scores in customer language without engineering revision identifiers", () => {
    const html = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: score(),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
        infoLabel: en.monitor.intelligence.explanations.moreInformation,
        limitedCoverageNote: en.monitor.commercial.limitedCoverageNote,
      }),
    );
    assert.match(html, /Understand this score/);
    assert.match(html, /An assessment of the strength of qualified observed commercial signals/);
    assert.match(html, /Information coverage/);
    assert.match(html, /Limited information coverage/);
    assert.match(html, /data-monitor-info/);
    assert.doesNotMatch(html, /M8\.3A|M8\.5A|Score details|Observation freshness/);
    assert.equal(monitorCopyEn.intelligence.scoreV2.offerPurchasability, "Offer & Purchasability Score");
    assert.match(monitorCopyEn.intelligence.scoreV2.bestsellerExplanation, /does not represent verified sales/);
  });

  it("keeps colour-listing rank distinct, suppresses zero movement and caps badges at three", () => {
    const mixed = commercial();
    const badges = commercialCardFaceBadges({ commercial: mixed, scoreV2: score() });
    assert.equal(badges.length <= CARD_FACE_BADGE_LIMIT, true);
    const html = renderToStaticMarkup(
      createElement(CommercialCardBadges, {
        commercial: mixed,
        scoreV2: score(),
        copy: en.monitor.intelligence.cardFace,
        locale: "en",
      }),
    );
    assert.match(html, /1 colour added · 1 colour removed/);
    assert.doesNotMatch(html, /\+0|−0|-0|0 added|0 removed/);
    assert.match(html, /12th of 80 colour listings/);
    assert.doesNotMatch(html, /12th of 80 product/);
    const insights = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: mixed,
        copy: en.monitor.commercial,
        locale: "en",
        explanations: en.monitor.intelligence.explanations,
      }),
    );
    assert.match(insights, /Colours &amp; patterns|Colours & patterns/);
    assert.match(insights, /1 colour added/);
    assert.match(insights, /1 colour removed/);
    assert.match(insights, /12 of 80 colour listings/);
    assert.match(insights, /data-monitor-info/);
    assert.doesNotMatch(insights, /\+0\.00|−0\.00/);
    const unchanged = commercialSentenceText(
      commercial({
        assortment: { status: "unchanged", added: 0, removed: 0 },
        colourEvolution: { status: "qualified", added: 0, removed: 0 },
        price: {
          status: "comparable",
          amount: "79.00",
          currency: "EUR",
          priorAmount: "79.00",
          direction: "unchanged",
          origin: "observed",
        },
      }),
      [],
      en.monitor.commercial,
    );
    assert.doesNotMatch(unchanged, /0 added|0 removed|Price decreased|Price increased/);
  });

  it("keeps missing information distinct from zero and preserves analysis labels", () => {
    const missing = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          evidence: "missing",
          observedAt: null,
          breadth: { state: "missing", colorCount: null },
          assortment: { status: "missing", added: null, removed: null },
          availability: {
            confirmedInventory: false,
            state: "missing",
            available: null,
            unavailable: null,
            unknown: null,
            conflicting: null,
          },
          popularity: [],
          price: { status: "missing", amount: null, currency: null, priorAmount: null, direction: null, origin: null },
        }),
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(missing, /Information unavailable/);
    assert.doesNotMatch(missing, /0 colours|0\/0|No observed change/);
    const results = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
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
          monitorName: "M11.5C",
          execution: "historical",
          retailers: ["Pamela Scott"],
          categories: ["Dresses"],
          wholeCatalog: false,
          executedAt: "2026-12-14T08:00:00.000Z",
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
      }),
    );
    assert.match(results, /Analysis date/);
    assert.match(results, /Analysis status/);
    assert.match(results, /The analysis date tells you when these intelligence results were generated/);
    assert.match(results, /These results reflect previously collected evidence/);
    assert.match(results, /data-score-type-static/);
    assert.doesNotMatch(results, /<select[^>]*aria-label="Score type"/);
    assert.match(results, /Lowest price/);
    const card = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "obs-1",
          sourceId: "pamela-scott",
          retailer: "Pamela Scott",
          productName: "Ranked dress",
          category: "Dresses",
          priceAmount: "79.00",
          currency: "EUR",
          observedAt: "2026-12-14T08:00:00.000Z",
          productUrl: "https://www.pamelascott.com/products/ranked-dress",
          imageUrl: null,
          score: {
            scoreType: "BESTSELLER_SCORE",
            methodologyVersion: 1,
            score: 5,
            maximumScore: 5,
            classificationKey: "exceptional",
            derivation: "read_time_current_methodology",
          },
          changes: [],
          scoreV2: score(),
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        commercial: commercial(),
        commercialCopy: en.monitor.commercial,
        scoreV2Copy: en.monitor.intelligence.scoreV2,
        cardFaceCopy: en.monitor.intelligence.cardFace,
        explanations: en.monitor.intelligence.explanations,
      }),
    );
    assert.match(card, /View retailer product/);
    assert.match(card, /Last observed/);
    assert.match(card, /Commercial insights/);
    assert.doesNotMatch(card, /Open product|Models analyzed/);
  });
});
