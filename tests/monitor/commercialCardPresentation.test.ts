/**
 * M9.7A customer card-face presentation.
 * Local fixtures only. Reuses existing detectors. No scoring changes.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import { ProductLifecycleIndicators } from "../../components/monitor/ProductLifecycleIndicators";
import {
  commercialCardFaceBadges,
  exactPriceReductionPercent,
} from "../../lib/monitor/commercialCardPresentation";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerScoreV2Reading } from "../../lib/monitor/scoreV2Result";
import { en } from "../../lib/tenantI18n/messages/en";
import { fr } from "../../lib/tenantI18n/messages/fr";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";

function commercial(overrides: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: "https://www.pamelascott.com/products/ranked-dress",
    observedAt: "2026-12-14T08:00:00.000Z",
    cycle: "compared",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "unchanged", added: 0, removed: 0 },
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
    price: {
      status: "comparable",
      amount: "49.00",
      currency: "EUR",
      priorAmount: "49.00",
      direction: "unchanged",
      origin: "observed",
    },
    ...overrides,
  };
}

function score(overrides: Partial<CustomerScoreV2Reading> = {}): CustomerScoreV2Reading {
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
      rawScore: 87,
      displayedScore: 87,
      scale: 100,
      band: "Pronounced",
    },
    familyEligibility: {
      A01: { eligible: true, reasons: [] },
      B01: { eligible: true, reasons: [] },
      C08: { eligible: true, reasons: [] },
      C04: { eligible: true, reasons: [] },
      B02B03: { eligible: true, reasons: [] },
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
      profile: 0.9,
      profileBand: "High",
      coverage: 1,
      factors: null,
      eligibleCoverageMembers: ["A01", "B01", "C08"],
      ineligibleCoverageMembers: ["D01"],
      selectedProfileId: "CSS-EVOL-AMA-v1",
    },
    coverage: {
      evidenceQualityCoverage: 1,
      weeklyCyclesUsed: ["2026-W50", "2026-W51"],
      v1Fallback: false,
      overlappingCategoryRows: 0,
      excludedAfterCutoff: 0,
    },
    historicalDepth: "two-cycle",
    currentFreshness: {
      evaluationTimestamp: "2026-12-14T12:00:00.000Z",
      latestAcquiredAt: "2026-12-14T08:00:00.000Z",
      ageDays: 0.2,
      freshness: 0.99,
    },
    fingerprint: "ranked",
    v1Fallback: false,
    globalNumericalRanking: null,
    qualifiedAvailabilityMovement: { lossCount: 0, recoveryCount: 0 },
    ...overrides,
  };
}

const card = {
  observationId: "obs-ranked",
  sourceId: "pamela-scott",
  retailer: "Pamela Scott",
  productName: "Ranked dress",
  category: "Dresses",
  priceAmount: "49.00",
  currency: "EUR",
  observedAt: "2026-12-14T08:00:00.000Z",
  productUrl: "https://www.pamelascott.com/products/ranked-dress",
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

function renderCard(input: {
  commercial?: CommercialReading | null;
  scoreV2?: CustomerScoreV2Reading;
  lifecycle?: { firstObservedAt: string; latestObservedAt: string; observedSpanDays: number | null };
  localeCopy?: typeof en | typeof fr;
}) {
  const copy = input.localeCopy ?? en;
  return renderToStaticMarkup(
    createElement(IntelligenceProductCard, {
      card: {
        ...card,
        ...(input.scoreV2 ? { scoreV2: input.scoreV2 } : {}),
        ...(input.lifecycle ? { lifecycle: input.lifecycle } : {}),
      },
      copy: copy.monitor.intelligence.resultsView,
      locale: copy === fr ? "fr" : "en",
      imageUnavailable: copy.monitor.states.imageUnavailable,
      openProduct: copy.monitor.results.openProduct,
      observedAt: copy.monitor.results.observedAt,
      changeLabels: copy.monitor.changes,
      commercial: input.commercial === undefined ? commercial() : input.commercial,
      commercialCopy: copy.monitor.commercial,
      scoreV2Copy: copy.monitor.intelligence.scoreV2,
      lifecycleCopy: copy.monitor.intelligence.lifecycle,
      pricingCopy: copy.monitor.intelligence.pricing,
      catalogueCopy: copy.monitor.intelligence.catalogue,
      cardFaceCopy: copy.monitor.intelligence.cardFace,
      athenaPick: true,
      pickBadge: copy.monitor.commercial.pickBadge,
    }),
  );
}

describe("M9.7A commercial card presentation", () => {
  it("shows qualified popularity movement as prior to current rank, not the prior rank alone", () => {
    const badges = commercialCardFaceBadges({ commercial: commercial(), scoreV2: score() });
    assert.deepEqual(
      badges.map((badge) => badge.id),
      ["position-improvement", "colour-breadth", "variant-availability"],
    );
    const html = renderCard({ scoreV2: score() });
    assert.match(html, /Product popularity rank 8 → 4/);
    assert.doesNotMatch(html, /No qualified commercial badge/);
    assert.match(html, /data-supporting-details/);
    assert.match(html, /Commercial insights/);
    assert.match(html, /Athena Pick/);
    assert.match(html, /Athena Bestseller Score/);
    assert.match(html, /49.00 EUR/);
    assert.match(html, /View retailer product/);
    const face = html.slice(0, html.indexOf("data-supporting-details"));
    assert.doesNotMatch(face, /data-metric-tile="breadth"/);
    assert.match(html, /data-metric-tile="breadth"/);
    assert.match(html, /Product popularity rank 8 → 4 of 80/);
    assert.doesNotMatch(html, /↑ 8/);
  });

  it("does not treat colour-card ranking as product-family popularity", () => {
    const colourCard = commercial({
      sourceId: "toscane",
      retailer: "Toscane",
      popularity: [
        {
          category: "Pantalons",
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
    });
    const badges = commercialCardFaceBadges({
      commercial: colourCard,
      scoreV2: score({
        familyEligibility: {
          ...score().familyEligibility,
          C04: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
          C08: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
        },
        qualifiedAvailabilityMovement: null,
      }),
    });
    assert.equal(badges.some((badge) => badge.id === "position-improvement"), false);
    const rank = badges.find((badge) => badge.id === "popularity-rank");
    assert.equal(rank?.id === "popularity-rank" ? rank.granularity : null, "color_card");
    const html = renderCard({
      commercial: colourCard,
      scoreV2: score({
        scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
        interpretation: "offer_and_purchasability",
        published: {
          scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
          profileId: "CSS-SNAP-AB-v1",
          interpretation: "offer_and_purchasability",
          customerLabel: "Offer and Purchasability Score",
          rawScore: 76,
          displayedScore: 76,
          scale: 100,
          band: "Broad",
        },
        familyEligibility: {
          ...score().familyEligibility,
          C04: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
          C08: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
        },
        qualifiedAvailabilityMovement: null,
      }),
    });
    assert.match(html, /12th of 80 colour listings/);
    assert.doesNotMatch(html, /Product popularity rank 12/);
    assert.doesNotMatch(html, /Product popularity rank 15 → 12/);
  });

  it("uses actual assortment, availability and price values and skips fabricated percents", () => {
    assert.equal(
      exactPriceReductionPercent(
        { kind: "single", amount: "80.00", currency: "EUR" },
        { kind: "single", amount: "60.00", currency: "EUR" },
      ),
      25,
    );
    assert.equal(
      exactPriceReductionPercent(
        { kind: "single", amount: "79.00", currency: "EUR" },
        { kind: "single", amount: "59.00", currency: "EUR" },
      ),
      null,
    );
    assert.equal(
      exactPriceReductionPercent(
        { kind: "range", minAmount: "70.00", maxAmount: "90.00", currency: "EUR" },
        { kind: "range", minAmount: "50.00", maxAmount: "70.00", currency: "EUR" },
      ),
      null,
    );

    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          ...card,
          priceAmount: "59.00",
          scoreV2: score({
            familyEligibility: {
              ...score().familyEligibility,
              C04: { eligible: false, reasons: ["RANKING_MOVEMENT_INCOMPARABLE"] },
            },
            qualifiers: ["ASSORTMENT_EXPANSION"],
            qualifiedAvailabilityMovement: { lossCount: 2, recoveryCount: 0 },
          }),
          pricing: {
            selling: { kind: "single", amount: "59.00", currency: "EUR" },
            sellingObservedAt: "2026-12-14T08:00:00.000Z",
            sellingOrigin: "observed",
            reference: { kind: "single", amount: "79.00", currency: "EUR" },
            referenceMeaning: "previous_price",
            reduction: {
              prior: { kind: "single", amount: "79.00", currency: "EUR" },
              current: { kind: "single", amount: "59.00", currency: "EUR" },
              priorObservedAt: "2026-12-07T08:00:00.000Z",
              currentObservedAt: "2026-12-14T08:00:00.000Z",
            },
            restoration: null,
            fullPricePersistence: null,
          },
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        commercial: commercial({
          assortment: { status: "changed", added: 6, removed: 0 },
          colourEvolution: { status: "qualified", added: 1, removed: 0 },
          availability: {
            confirmedInventory: false,
            state: "observed",
            available: 6,
            unavailable: 2,
            unknown: 0,
            conflicting: 0,
          },
          popularity: [
            {
              category: "Dresses",
              position: 6,
              denominator: 80,
              priorPosition: 6,
              comparable: true,
              verifiedSales: false,
              uniqueFamilyRank: true,
              granularity: "product_card",
              state: "reported",
            },
          ],
        }),
        commercialCopy: en.monitor.commercial,
        scoreV2Copy: en.monitor.intelligence.scoreV2,
        pricingCopy: en.monitor.intelligence.pricing,
        cardFaceCopy: en.monitor.intelligence.cardFace,
      }),
    );
    assert.match(html, /2 product options became unavailable/);
    assert.match(html, /Price €79\.00 → €59\.00/);
    assert.doesNotMatch(html, /Price −25%/);
    assert.match(html, /1 colour added/);
    assert.doesNotMatch(html, /\+6 colours/);
    const badges = html.match(/data-commercial-card-badge="/g) ?? [];
    assert.equal(badges.length, 3);
  });

  it("fills remaining face space with snapshot facts when movement does not qualify", () => {
    const snapshot = commercial({
      cycle: "initial",
      assortment: { status: "initial", added: null, removed: null },
      popularity: [
        {
          category: "Pantalons",
          position: 15,
          denominator: 80,
          priorPosition: null,
          comparable: false,
          verifiedSales: false,
          uniqueFamilyRank: false,
          granularity: "color_card",
          state: "reported",
        },
      ],
    });
    const badges = commercialCardFaceBadges({
      commercial: snapshot,
      scoreV2: score({
        familyEligibility: {
          ...score().familyEligibility,
          C04: { eligible: false, reasons: ["RANKING_MOVEMENT_INCOMPARABLE"] },
          B02B03: { eligible: false, reasons: ["PERSISTENCE_SERIES_INCOMPLETE"] },
          A02: { eligible: false, reasons: ["PERSISTENCE_SERIES_INCOMPLETE"] },
        },
        qualifiedAvailabilityMovement: null,
      }),
    });
    assert.deepEqual(
      badges.map((badge) => badge.id),
      ["colour-breadth", "variant-availability", "popularity-rank"],
    );
    const html = renderCard({
      commercial: snapshot,
      scoreV2: score({
        qualifiedAvailabilityMovement: null,
        familyEligibility: {
          ...score().familyEligibility,
          C04: { eligible: false, reasons: ["RANKING_MOVEMENT_INCOMPARABLE"] },
        },
      }),
    });
    assert.match(html, /4 colours/);
    assert.match(html, /8\/8 options available/);
    assert.match(html, /15th of 80 colour listings/);
    assert.doesNotMatch(html, /No qualified commercial badge/);
  });

  it("shows no face badge when commercial evidence is missing", () => {
    const html = renderCard({
      commercial: commercial({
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
    });
    assert.doesNotMatch(html, /data-commercial-card-badges/);
    assert.doesNotMatch(html, /No qualified commercial badge/);
    assert.match(html, /Information unavailable/);
  });

  it("keeps a single observation from presenting a 0-day span", () => {
    const html = renderToStaticMarkup(
      createElement(ProductLifecycleIndicators, {
        reading: {
          firstObservedAt: "2026-12-14T08:00:00.000Z",
          latestObservedAt: "2026-12-14T08:00:00.000Z",
          observedSpanDays: 0,
        },
        copy: en.monitor.intelligence.lifecycle,
        locale: "en",
      }),
    );
    assert.match(html, /Tracking period/);
    assert.match(html, /Unknown/);
    assert.doesNotMatch(html, /0 days/);
  });

  it("localizes card-face copy and keeps Score V2 identities distinct", () => {
    const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    for (const copy of copies) {
      assert.equal(typeof copy.intelligence.cardFace.supportingDetails, "string");
      assert.equal(copy.intelligence.cardFace.popularityRankMove.includes("{prior}"), true);
      assert.equal(copy.intelligence.cardFace.colourCardRank.includes("{ordinal}"), true);
    }
    assert.equal(monitorCopyEn.intelligence.cardFace.supportingDetails, "Commercial insights");
    assert.notEqual(monitorCopyFr.intelligence.cardFace.supportingDetails, monitorCopyEn.intelligence.cardFace.supportingDetails);

    const french = renderCard({ scoreV2: score(), localeCopy: fr });
    assert.match(french, /Position de popularité du produit 8 → 4/);
    assert.match(french, /Informations commerciales/);
    assert.match(french, /Score de signal commercial/);

    const offer = renderCard({
      scoreV2: score({
        scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
        interpretation: "offer_and_purchasability",
        published: {
          scoreType: "OFFER_AND_PURCHASABILITY_SCORE",
          profileId: "CSS-SNAP-AB-v1",
          interpretation: "offer_and_purchasability",
          customerLabel: "Offer and Purchasability Score",
          rawScore: 76,
          displayedScore: 76,
          scale: 100,
          band: "Broad",
        },
      }),
    });
    assert.match(offer, /Offer &amp; Purchasability Score/);
    assert.match(offer, /#5eead4/);
    assert.match(offer, /Commercial Signal Score|Offer &amp; Purchasability Score/);
    const ranked = renderCard({ scoreV2: score() });
    assert.match(ranked, /#ff6600/);
    assert.match(ranked, /Pronounced commercial signal/);
    assert.match(ranked, /Last observed/);
    assert.match(ranked, /Understand this score/);
  });

  it("preserves results selection controls when the compact card is used", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: en.monitor,
        locale: "en",
        loading: false,
        results: [{ ...card, scoreV2: score() }],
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
        filterSources: [{ id: "pamela-scott", name: "Pamela Scott" }],
        filterCategories: [{ sourceId: "pamela-scott", value: "Dresses" }],
        scope: {
          monitorName: "M9.7A",
          execution: "latest",
          retailers: ["Pamela Scott"],
          categories: ["Dresses"],
          wholeCatalog: false,
          executedAt: "2026-12-14T08:00:00.000Z",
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
        commercialReadings: [commercial()],
      }),
    );
    assert.match(html, /data-intelligence-list/);
    assert.match(html, /data-reset-filters/);
    assert.match(html, /Product popularity rank 8 → 4/);
    assert.match(html, /Commercial insights/);
    assert.match(html, /Athena Bestseller Score/);
  });
});
