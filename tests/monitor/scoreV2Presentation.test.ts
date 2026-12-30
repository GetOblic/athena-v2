/**
 * Score V2 customer presentation.
 * Local fixtures only. No retailer acquisition.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { ScoreV2Indicators } from "../../components/monitor/ScoreV2Indicators";
import type { CustomerScoreV2Reading } from "../../lib/monitor/scoreV2Result";
import { en } from "../../lib/tenantI18n/messages/en";
import { resolveWholeCatalogCategoryScope } from "../../services/monitor/scoreV2/wholeCatalogScope";

function reading(overrides: Partial<CustomerScoreV2Reading> = {}): CustomerScoreV2Reading {
  return {
    interpretationRevision: "M8.5A",
    methodologyId: "COMMERCIAL_SIGNAL_SCORE",
    methodologyVersion: 1,
    methodologyRevision: "M8.3A",
    adapterRevision: "M8.4C",
    assessmentCutoff: "2026-12-14T12:00:00.000Z",
    evaluationTimestamp: "2026-12-14T12:00:00.000Z",
    familyIdentity: "toscane:offer-four",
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
      rawScore: 72.4,
      displayedScore: 72,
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
      freshness: 0.99,
    },
    fingerprint: "offer",
    v1Fallback: false,
    globalNumericalRanking: null,
    ...overrides,
  };
}

const card = {
  observationId: "obs",
  sourceId: "toscane",
  retailer: "Toscane",
  productName: "Pantalon",
  category: "Pantalons",
  priceAmount: "49.00",
  currency: "EUR",
  observedAt: "2026-12-14T08:00:00.000Z",
  productUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-offer-four-coul-1.htm",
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

describe("Score V2 presentation", () => {
  it("keeps the original card unchanged when no Score V2 reading is present", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card,
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        scoreV2Copy: en.monitor.intelligence.scoreV2,
      }),
    );
    assert.match(html, /Athena Bestseller Score/);
    assert.doesNotMatch(html, /data-score-v2/);
    assert.doesNotMatch(html, /Commercial Signal Score|Offer &amp; Purchasability Score/);
  });

  it("shows an eligible Offer and Purchasability Score beside the preserved V1 score", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: { ...card, scoreV2: reading() },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        scoreV2Copy: en.monitor.intelligence.scoreV2,
      }),
    );
    assert.match(html, /Athena Bestseller Score/);
    assert.match(html, /Offer &amp; Purchasability Score/);
    assert.match(html, /data-score-v2-type="OFFER_AND_PURCHASABILITY_SCORE"/);
    assert.match(html, /data-score-v2-value="72"/);
    assert.match(html, /text-xl/);
    assert.match(html, /Broad offer and purchasability/);
    assert.match(html, /Evidence quality/);
    assert.match(html, /Observation history depth/);
    assert.match(html, /Last observed/);
    assert.doesNotMatch(html, /Last observed · Last observed|Last observed: Last observed/);
    assert.match(html, /Not verified sales, demand, or a prediction/);
    assert.match(html, /Understand this score/);
    const surface = html.slice(0, html.indexOf("data-score-v2-details"));
    assert.doesNotMatch(surface, /Contributing commercial evidence|Assortment · Purchasability|Basis of this score/);
    assert.match(html, /Contributing commercial evidence/);
    assert.match(html, /Assortment · Purchasability/);
    assert.match(html, /Basis of this score/);
    assert.doesNotMatch(html, /CSS-SNAP-AB-v1/);
    assert.doesNotMatch(html, /verified sales volume|predictive probability/i);
  });

  it("keeps Commercial Signal Score visually distinct from Offer and Purchasability Score", () => {
    const html = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: reading({
          scoreType: "COMMERCIAL_SIGNAL_SCORE",
          interpretation: "ranked_commercial_signal",
          published: {
            scoreType: "COMMERCIAL_SIGNAL_SCORE",
            profileId: "CSS-SNAP-AMA-v1",
            interpretation: "ranked_commercial_signal",
            customerLabel: "Commercial Signal Score",
            rawScore: 81.2,
            displayedScore: 81,
            scale: 100,
            band: "Pronounced",
          },
          contributingFamilies: ["A", "B", "C"],
        }),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
      }),
    );
    assert.match(html, /Commercial Signal Score/);
    assert.match(html, /data-score-v2-type="COMMERCIAL_SIGNAL_SCORE"/);
    assert.match(html, /data-score-v2-value="81"/);
    assert.match(html, /Pronounced commercial signal/);
    assert.match(html, /#ff6600/);
    assert.doesNotMatch(html, /Strong commercial signal/);
    assert.doesNotMatch(html, /Offer &amp; Purchasability Score/);
  });

  it("uses a subdued unavailable-score border and keeps Athena Picks compact", () => {
    const withheld = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: reading({
          withheld: true,
          published: null,
          scoreType: null,
          interpretation: "none",
        }),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
      }),
    );
    assert.match(withheld, /Score unavailable/);
    assert.match(withheld, /rgba\(255,255,255,0\.10\)/);
    assert.doesNotMatch(withheld, /rgba\(255,255,255,0\.45\)66/);

    const compact = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: reading({
          scoreType: "COMMERCIAL_SIGNAL_SCORE",
          interpretation: "ranked_commercial_signal",
          published: {
            scoreType: "COMMERCIAL_SIGNAL_SCORE",
            profileId: "CSS-SNAP-AMA-v1",
            interpretation: "ranked_commercial_signal",
            customerLabel: "Commercial Signal Score",
            rawScore: 86,
            displayedScore: 86,
            scale: 100,
            band: "Pronounced",
          },
        }),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
        compact: true,
      }),
    );
    assert.match(compact, /data-score-v2-compact="true"/);
    assert.match(compact, /data-score-v2-value="86"/);
    assert.match(compact, /Commercial Signal Score/);
    assert.doesNotMatch(compact, /rounded-2xl|Understand this score|Evidence quality|Contributing commercial evidence/);

    const picks = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [{ ...card, scoreV2: reading() }],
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
          monitorName: "QA",
          execution: "latest",
          retailers: ["Toscane"],
          categories: ["Pantalons"],
          wholeCatalog: false,
          executedAt: "2026-12-14T12:00:00.000Z",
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
        modelsAnalyzed: 1,
        detectedOpportunities: 1,
        executionSourceIds: ["toscane"],
        analysisPicks: [
          {
            result: { ...card, scoreV2: reading() },
            reading: {
              sourceId: "toscane",
              retailer: "Toscane",
              productUrl: card.productUrl,
              observedAt: card.observedAt,
              cycle: "initial",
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
              popularity: [],
              price: {
                status: "initial",
                amount: "49.00",
                currency: "EUR",
                priorAmount: null,
                direction: null,
                origin: "observed",
              },
            },
          },
        ],
      }),
    );
    const pickRow = picks.slice(picks.indexOf("data-athena-picks"), picks.indexOf("data-score-distribution"));
    assert.match(pickRow, /data-pick-score="5"/);
    assert.match(pickRow, /Pantalon/);
    assert.match(pickRow, /49.00 EUR/);
    assert.match(pickRow, /View intelligence/);
    assert.match(pickRow, /data-score-v2-compact="true"/);
    assert.doesNotMatch(pickRow, /rounded-2xl border px-3 py-2/);
    assert.match(picks, /Athena Bestseller Score/);
  });

  it("does not present withheld or stale evidence as a zero or a newly acquired observation", () => {
    const withheld = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: reading({
          withheld: true,
          published: null,
          scoreType: null,
          interpretation: "none",
          adapterReasons: ["WHOLE_CATALOG_SCOPE_UNESTABLISHED"],
        }),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
      }),
    );
    assert.match(withheld, /Score unavailable/);
    assert.equal(withheld.split("Score unavailable").length - 1, 1);
    assert.match(withheld, /Whole-catalog commercial evidence could not be established/);
    assert.doesNotMatch(withheld, /data-score-v2-value="0"/);
    const stale = renderToStaticMarkup(
      createElement(ScoreV2Indicators, {
        reading: reading({
          currentFreshness: {
            evaluationTimestamp: "2027-01-13T12:00:00.000Z",
            latestAcquiredAt: "2026-12-14T08:00:00.000Z",
            ageDays: 30,
            freshness: 0.2,
          },
        }),
        copy: en.monitor.intelligence.scoreV2,
        locale: "en",
      }),
    );
    assert.match(stale, /Historical observation/);
    assert.match(stale, /2026/);
    assert.doesNotMatch(stale, /Last observed · Last observed|Last observed: Last observed/);
    assert.doesNotMatch(stale, /newly acquired|just observed/i);
  });
});

describe("Whole-catalog Score V2 scope", () => {
  it("refuses to infer category scope from an empty execution record", () => {
    const resolved = resolveWholeCatalogCategoryScope({
      registeredSourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      organizationScope: null,
      soleSource: true,
      weeklyEvidence: { kind: "legacy" },
      facts: [{ sourceId: "toscane", categoryIds: [] }],
      cursor: { version: 1, sources: [{ sourceId: "toscane", phase: "extract", nextIndex: 0, categoryUrl: null }] },
      diagnostics: [],
    });
    assert.equal(resolved.established, false);
  });

  it("uses execution cursor categories and ignores the whole_catalog sentinel", () => {
    const resolved = resolveWholeCatalogCategoryScope({
      registeredSourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      organizationScope: null,
      soleSource: true,
      weeklyEvidence: { kind: "legacy" },
      facts: [{ sourceId: "toscane", categoryIds: ["whole_catalog"] }],
      cursor: {
        version: 1,
        sources: [
          {
            sourceId: "toscane",
            phase: "extract",
            nextIndex: 0,
            categoryUrl: null,
            familyCategories: { "catalog-scoped": ["fr/pantalons-c-6.htm"] },
          },
        ],
      },
      diagnostics: [],
    });
    assert.equal(resolved.established, true);
    assert.deepEqual(resolved.categoryKeys, ["fr/pantalons-c-6.htm"]);
  });
});
