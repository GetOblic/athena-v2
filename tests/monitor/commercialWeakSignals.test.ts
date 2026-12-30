/**
 * M11.2 commercial weak-signal expansion.
 * Synthetic fixtures only. Not genuine production validation.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CommercialCardBadges } from "../../components/monitor/CommercialCardBadges";
import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { ProductLifecycleIndicators } from "../../components/monitor/ProductLifecycleIndicators";
import { commercialCardFaceBadges } from "../../lib/monitor/commercialCardPresentation";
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
import {
  colourAvailabilityOf,
  colourSetEvolution,
  familyLifecycleEvents,
  persistentVariantUnavailability,
  prominentRankingPersistence,
  repeatedAvailabilityCycles,
  variantBreadthOf,
} from "../../services/monitor/commercialWeakSignals";
import { familyReadingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { customerPricingIntelligenceReading } from "../../services/monitor/pricingIntelligence";
import { customerProductLifecycleReading } from "../../services/monitor/productLifecycle";
import type { WeeklyCycleGroup } from "../../services/monitor/wsi/commercialProjection";
import {
  buildMissingProductRecord,
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const CATEGORY = categoryKeyFromUrl(PANTALONS);
const FAMILY = "weak-01";
const URL = "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-weak-01-coul-1.htm";
const EARLIER = "2026-12-01T08:00:00.000Z";
const PRIOR = "2026-12-08T08:00:00.000Z";
const CURRENT = "2026-12-15T08:00:00.000Z";
const CUTOFF = "2026-12-15T18:00:00.000Z";

function variants(
  rows: Array<{ colorId: string; optionId: string; state: WeeklyVariantFact["state"] }>,
): WeeklyVariantFact[] {
  return rows.map((row) => ({
    optionId: row.optionId,
    ref: null,
    colorId: row.colorId,
    state: row.state,
  }));
}

function observed(input: {
  acquiredAt: string;
  colorIds: string[];
  variants: WeeklyVariantFact[];
  familyId?: string;
  sourceId?: string;
  coverageStatus?: "complete" | "partial";
  organizationId?: string | null;
  price?: string;
  popularity?: WeeklyProductRecord["payload"]["popularity"];
  prior?: WeeklyProductRecord | null;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: `syn-${input.familyId ?? FAMILY}-${input.acquiredAt}`,
    sourceId: SOURCE,
    registeredSourceId: input.sourceId ?? "toscane",
    familyId: input.familyId ?? FAMILY,
    canonicalUrl: URL,
    cycleKey: isoWeekCycleKey(input.acquiredAt),
    acquiredAt: input.acquiredAt,
    categoryKeys: [CATEGORY],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: input.colorIds,
    priceAmount: input.price ?? "69.00",
    currency: "EUR",
    variantRows: null,
    variants: input.variants,
    organizationId: input.organizationId ?? null,
    popularity: input.popularity ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

function group(overrides: Partial<WeeklyCycleGroup> = {}): WeeklyCycleGroup {
  return {
    registeredSourceId: "toscane",
    retailer: "Toscane",
    allowedCategoryKeys: [CATEGORY],
    current: [],
    previous: [],
    earlier: [],
    ...overrides,
  };
}

function commercial(overrides: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: "https://www.pamelascott.com/products/ranked-dress",
    observedAt: CURRENT,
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
        position: 19,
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
      amount: "79.00",
      currency: "EUR",
      priorAmount: "69.00",
      direction: "increased",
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
    assessmentCutoff: CUTOFF,
    evaluationTimestamp: CUTOFF,
    familyIdentity: "pamela-scott:ranked",
    scope: "public",
    scoreType: "COMMERCIAL_SIGNAL_SCORE",
    profileId: "CSS-EVOL-AMA-v1",
    interpretation: "ranked_commercial_signal",
    withheld: false,
    withholdingReasons: [],
    adapterReasons: [],
    published: null,
    familyEligibility: {
      A01: { eligible: true, reasons: [] },
      B01: { eligible: true, reasons: [] },
      C08: { eligible: true, reasons: [] },
      C04: { eligible: true, reasons: [] },
      B02B03: { eligible: true, reasons: [] },
      A02: { eligible: true, reasons: [] },
      persistence: { eligible: true, reasons: [] },
    },
    familyScores: { S_A: 0.8, S_B: 0.8, S_C: 0.9, S_D: null },
    contributingFamilies: ["A", "B", "C"],
    components: [],
    qualifiers: [],
    evidenceQuality: {
      assessmentCutoff: CUTOFF,
      assessmentTimestamp: CURRENT,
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
      weeklyCyclesUsed: ["2026-W49", "2026-W50", "2026-W51"],
      v1Fallback: false,
      overlappingCategoryRows: 0,
      excludedAfterCutoff: 0,
    },
    historicalDepth: "three-cycle",
    currentFreshness: {
      evaluationTimestamp: CUTOFF,
      latestAcquiredAt: CURRENT,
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

const BASE_VARIANTS = variants([
  { colorId: "c1", optionId: "36", state: "AVAILABLE" },
  { colorId: "c1", optionId: "38", state: "AVAILABLE" },
  { colorId: "c2", optionId: "36", state: "AVAILABLE" },
]);

describe("M11.2 colour-set commercial signals", () => {
  it("counts one added colour even when six variants were added", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE" },
        { colorId: "c2", optionId: "36", state: "AVAILABLE" },
        { colorId: "c2", optionId: "38", state: "AVAILABLE" },
        { colorId: "c2", optionId: "40", state: "AVAILABLE" },
        { colorId: "c2", optionId: "42", state: "AVAILABLE" },
        { colorId: "c2", optionId: "44", state: "AVAILABLE" },
        { colorId: "c2", optionId: "46", state: "AVAILABLE" },
      ]),
      prior,
    });
    const evolution = colourSetEvolution(prior, current);
    assert.deepEqual(evolution, { status: "qualified", added: 1, removed: 0 });
    assert.equal(current.payload.assortment.added?.length, 6);
    const badges = commercialCardFaceBadges({
      commercial: commercial({
        colourEvolution: evolution,
        assortment: { status: "changed", added: 6, removed: 0 },
      }),
      scoreV2: score(),
    });
    const expansion = badges.find((badge) => badge.id === "assortment-expansion");
    assert.equal(expansion?.id === "assortment-expansion" ? expansion.added : null, 1);
  });

  it("withholds colour contraction when coverage is partial and qualifies complete removals", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1", "c2"],
      variants: BASE_VARIANTS,
    });
    const complete = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE" },
        { colorId: "c1", optionId: "38", state: "AVAILABLE" },
      ]),
      prior,
    });
    assert.deepEqual(colourSetEvolution(prior, complete), { status: "qualified", added: 0, removed: 1 });
    const partial = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      coverageStatus: "partial",
      prior,
    });
    assert.equal(colourSetEvolution(prior, partial).status, "withheld");
  });

  it("records simultaneous colour additions and removals as separate facts", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1", "c2"],
      variants: BASE_VARIANTS,
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c3"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE" },
        { colorId: "c1", optionId: "38", state: "AVAILABLE" },
        { colorId: "c3", optionId: "36", state: "AVAILABLE" },
      ]),
      prior,
    });
    assert.deepEqual(colourSetEvolution(prior, current), { status: "qualified", added: 1, removed: 1 });
  });

  it("refuses longitudinal colour change for name-based Shopify identity", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      sourceId: "pamela-scott",
      colorIds: ["Black"],
      variants: variants([{ colorId: "Black", optionId: "v1", state: "AVAILABLE" }]),
    });
    const current = observed({
      acquiredAt: CURRENT,
      sourceId: "pamela-scott",
      colorIds: ["Black", "Navy"],
      variants: variants([
        { colorId: "Black", optionId: "v1", state: "AVAILABLE" },
        { colorId: "Navy", optionId: "v2", state: "AVAILABLE" },
      ]),
      prior,
    });
    assert.equal(colourSetEvolution(prior, current).status, "withheld");
  });
});

describe("M11.2 variant breadth and colour availability", () => {
  it("counts established variant identities and withholds an incomplete universe", () => {
    const established = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: BASE_VARIANTS,
    });
    assert.deepEqual(variantBreadthOf(established), { established: true, count: 3 });
    const incomplete = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    assert.deepEqual(variantBreadthOf(incomplete), { established: false, count: null });
  });

  it("groups colour availability and withholds a complete share when states are unknown or conflicting", () => {
    const established = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE" },
        { colorId: "c1", optionId: "38", state: "UNAVAILABLE" },
        { colorId: "c2", optionId: "36", state: "AVAILABLE" },
      ]),
    });
    const grouped = colourAvailabilityOf(established);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0]?.availableOfTotal?.available, 1);
    assert.equal(grouped[0]?.availableOfTotal?.total, 2);
    assert.equal(grouped[0]?.label, null);
    const incomplete = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE" },
        { colorId: "c1", optionId: "38", state: "UNKNOWN" },
        { colorId: "c1", optionId: "40", state: "CONFLICTING" },
      ]),
    });
    const withheld = colourAvailabilityOf(incomplete)[0];
    assert.equal(withheld?.availableOfTotal, null);
    assert.equal(withheld?.unknown, 1);
    assert.equal(withheld?.conflicting, 1);
    assert.equal(withheld?.coverage, "partial");
  });
});

describe("M11.2 three-cycle availability detectors", () => {
  const unavailable = (acquiredAt: string, prior: WeeklyProductRecord | null) =>
    observed({
      acquiredAt,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "UNAVAILABLE" }]),
      prior,
    });

  it("qualifies persistent variant unavailability across three genuine weeks", () => {
    const earlier = unavailable(EARLIER, null);
    const prior = unavailable(PRIOR, earlier);
    const current = unavailable(CURRENT, prior);
    assert.deepEqual(persistentVariantUnavailability(earlier, prior, current), {
      unavailableCount: 1,
      observationCount: 3,
    });
  });

  it("does not qualify persistence across unknown, missing, cached or reused observations", () => {
    const earlier = unavailable(EARLIER, null);
    const unknown = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "UNKNOWN" }]),
      prior: earlier,
    });
    const current = unavailable(CURRENT, unknown);
    assert.equal(persistentVariantUnavailability(earlier, unknown, current), null);
    assert.equal(persistentVariantUnavailability(earlier, null, current), null);
    const cached = weeklyProductFromCachedV1({
      id: "cached-week",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: URL,
      cycleKey: isoWeekCycleKey(PRIOR),
      observedAt: EARLIER,
      reusedAt: PRIOR,
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      colorIds: ["c1"],
      priceAmount: "69.00",
      currency: "EUR",
      createdAt: PRIOR,
    });
    assert.equal(persistentVariantUnavailability(earlier, cached, current), null);
  });

  it("qualifies repeated availability reversals and stays silent for unknown or one-way change", () => {
    const available = (acquiredAt: string, prior: WeeklyProductRecord | null) =>
      observed({
        acquiredAt,
        colorIds: ["c1"],
        variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
        prior,
      });
    const earlier = available(EARLIER, null);
    const prior = unavailable(PRIOR, earlier);
    const current = available(CURRENT, prior);
    assert.deepEqual(repeatedAvailabilityCycles(earlier, prior, current), {
      variantCount: 1,
      observationCount: 3,
      reversalCount: 2,
    });
    const unknownMid = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "UNKNOWN" }]),
      prior: earlier,
    });
    assert.equal(repeatedAvailabilityCycles(earlier, unknownMid, current), null);
    const stillAvailable = available(PRIOR, earlier);
    const laterUnavailable = unavailable(CURRENT, stillAvailable);
    assert.equal(repeatedAvailabilityCycles(earlier, stillAvailable, laterUnavailable), null);
  });

  it("rejects duplicate cycle keys", () => {
    const earlier = unavailable(EARLIER, null);
    const prior = unavailable(PRIOR, earlier);
    const duplicate = { ...unavailable(CURRENT, prior), cycleKey: prior.cycleKey };
    assert.equal(persistentVariantUnavailability(earlier, prior, duplicate), null);
  });
});

describe("M11.2 ranking, price and lifecycle", () => {
  it("exposes unique-family ranking deterioration and withholds colour-card ranks", () => {
    const badges = commercialCardFaceBadges({
      commercial: commercial(),
      scoreV2: score(),
    });
    assert.equal(badges.some((badge) => badge.id === "position-deterioration"), true);
    const colourCard = commercialCardFaceBadges({
      commercial: commercial({
        popularity: [
          {
            category: "Pantalons",
            position: 19,
            denominator: 80,
            priorPosition: 8,
            comparable: true,
            verifiedSales: false,
            uniqueFamilyRank: false,
            granularity: "color_card",
            state: "reported",
          },
        ],
      }),
      scoreV2: score({
        familyEligibility: {
          ...score().familyEligibility,
          C04: { eligible: false, reasons: ["RANKING_COLOUR_CARD_ONLY"] },
        },
      }),
    });
    assert.equal(colourCard.some((badge) => badge.id === "position-deterioration"), false);
  });

  it("exposes top-quartile persistence only for unique-family three-cycle ranks", () => {
    const rank = (acquiredAt: string, position: number, prior: WeeklyProductRecord | null) =>
      observed({
        acquiredAt,
        sourceId: "pamela-scott",
        colorIds: ["Black"],
        variants: variants([{ colorId: "Black", optionId: "v1", state: "AVAILABLE" }]),
        popularity: [
          {
            scopeKey: CATEGORY,
            position,
            denominator: 80,
            granularity: "product_card",
            sortValidated: true,
            complete: true,
            acquiredAt,
            representsUniqueFamilyRank: true,
            representsVerifiedSales: false,
          },
        ],
        prior,
      });
    const earlier = rank(EARLIER, 4, null);
    const prior = rank(PRIOR, 6, earlier);
    const current = rank(CURRENT, 5, prior);
    assert.deepEqual(prominentRankingPersistence(earlier, prior, current), {
      observationCount: 3,
      topQuartile: true,
    });
    const weak = rank(CURRENT, 40, prior);
    assert.equal(prominentRankingPersistence(earlier, prior, weak), null);
  });

  it("detects a comparable price increase and does not duplicate restoration", () => {
    const earlier = observed({
      acquiredAt: EARLIER,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      price: "79.00",
    });
    const reduced = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      price: "69.00",
      prior: earlier,
    });
    const restored = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      price: "79.00",
      prior: reduced,
    });
    const restoration = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ earlier: [earlier], previous: [reduced], current: [restored] })],
    });
    assert.equal(restoration.restoration != null, true);
    assert.equal(restoration.increase, null);
    const increased = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      price: "79.00",
      prior: observed({
        acquiredAt: PRIOR,
        colorIds: ["c1"],
        variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
        price: "69.00",
      }),
    });
    const priorIncrease = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      price: "69.00",
    });
    const increase = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [priorIncrease], current: [increased] })],
    });
    assert.equal(increase.increase?.current.kind === "single" ? increase.increase.current.amount : null, "79.00");
    const badges = commercialCardFaceBadges({
      commercial: commercial(),
      pricing: increase,
    });
    assert.equal(badges.some((badge) => badge.id === "price-increase"), true);
    assert.equal(badges.some((badge) => badge.id === "price-restoration"), false);
  });

  it("qualifies disappearance only under complete coverage and reappearance for the same family", () => {
    const earlier = observed({
      acquiredAt: EARLIER,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    const missing = buildMissingProductRecord({
      id: "missing-1",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: URL,
      cycleKey: isoWeekCycleKey(PRIOR),
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      createdAt: PRIOR,
      finalizedAt: PRIOR,
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    assert.equal(familyLifecycleEvents({ earlier, prior: missing, current: missing }).some((event) => event.kind === "disappearance"), true);
    const partialMissing = { ...missing, coverageStatus: "partial" as const, payload: { ...missing.payload, coverage: { status: "partial" as const, categoryKeys: [CATEGORY] } } };
    assert.equal(familyLifecycleEvents({ earlier, prior: earlier, current: partialMissing }).length, 0);
    const events = familyLifecycleEvents({ earlier, prior: missing, current });
    assert.equal(events.some((event) => event.kind === "reappearance"), true);
    const otherFamily = observed({
      acquiredAt: CURRENT,
      familyId: "other-family",
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    assert.equal(familyLifecycleEvents({ earlier, prior: missing, current: otherFamily }).some((event) => event.kind === "reappearance"), false);
  });

  it("keeps private weekly lifecycle evidence inside the organization", () => {
    const earlier = observed({
      acquiredAt: EARLIER,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      organizationId: ORG_A,
      sourceId: "breal",
    });
    const missing = buildMissingProductRecord({
      id: "missing-private",
      sourceId: SOURCE,
      registeredSourceId: "breal",
      familyId: FAMILY,
      canonicalUrl: URL,
      cycleKey: isoWeekCycleKey(PRIOR),
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      createdAt: PRIOR,
      organizationId: ORG_A,
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
      organizationId: ORG_A,
      sourceId: "breal",
    });
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_B,
      sourceId: "breal",
      familyId: FAMILY,
      facts: [],
      groups: [
        group({
          registeredSourceId: "breal",
          earlier: [earlier],
          previous: [missing],
          current: [current],
        }),
      ],
    });
    assert.equal(reading.reappearance, undefined);
  });
});

describe("M11.2 customer presentation", () => {
  it("caps badges at three and prefers movement over snapshots", () => {
    const badges = commercialCardFaceBadges({
      commercial: commercial({
        colourEvolution: { status: "qualified", added: 1, removed: 0 },
        assortment: { status: "changed", added: 6, removed: 0 },
      }),
      scoreV2: score({
        qualifiedAvailabilityMovement: { lossCount: 2, recoveryCount: 1 },
      }),
      pricing: {
        selling: { kind: "single", amount: "79.00", currency: "EUR" },
        sellingObservedAt: CURRENT,
        sellingOrigin: "observed",
        reference: null,
        referenceMeaning: null,
        reduction: null,
        restoration: null,
        increase: {
          prior: { kind: "single", amount: "69.00", currency: "EUR" },
          current: { kind: "single", amount: "79.00", currency: "EUR" },
          priorObservedAt: PRIOR,
          currentObservedAt: CURRENT,
        },
        fullPricePersistence: null,
      },
    });
    assert.equal(badges.length, 3);
    assert.deepEqual(
      badges.map((badge) => badge.id),
      ["availability-loss", "availability-recovery", "price-increase"],
    );
  });

  it("renders supporting details without opaque identifiers and localizes singular colour copy", () => {
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          colourEvolution: { status: "qualified", added: 1, removed: 1 },
          variantBreadth: { established: true, count: 3 },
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
          ],
          variantPersistence: { unavailableCount: 1, observationCount: 3 },
          repeatedAvailabilityCycles: { variantCount: 1, observationCount: 3, reversalCount: 2 },
          prominentRankingPersistence: { observationCount: 3, topQuartile: true },
        }),
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(html, /1 colour added/);
    assert.match(html, /1 colour removed/);
    assert.match(html, /3 identified product options/);
    assert.match(html, /1 unnamed colour — 1 of 2 options available/);
    assert.match(html, /Individual colour names are unavailable in this observation/);
    assert.doesNotMatch(html, /Colour name unavailable — 1 of 2 options available/);
    assert.match(html, /Among the highest-positioned listings across 3 comparable weekly observations/);
    assert.doesNotMatch(html, /secret-color|optionId|colorId|familyId/);
    const french = renderToStaticMarkup(
      createElement(CommercialCardBadges, {
        commercial: commercial({ colourEvolution: { status: "qualified", added: 1, removed: 0 } }),
        scoreV2: score(),
        copy: fr.monitor.intelligence.cardFace,
      }),
    );
    assert.match(french, /1 couleur ajoutée/);
    const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    for (const copy of copies) {
      assert.equal(copy.intelligence.cardFace.priceIncreasedAmounts.includes("{prior}"), true);
      assert.equal(copy.commercial.coloursRemovedOne.length > 0, true);
      assert.equal(copy.intelligence.lifecycle.reappearance.length > 0, true);
    }
  });

  it("shows reappearance in lifecycle details and keeps historical readings without new fields valid", () => {
    const html = renderToStaticMarkup(
      createElement(ProductLifecycleIndicators, {
        reading: {
          firstObservedAt: EARLIER,
          latestObservedAt: CURRENT,
          observedSpanDays: 14,
          reappearance: { missingAt: PRIOR, observedAt: CURRENT },
        },
        copy: en.monitor.intelligence.lifecycle,
        locale: "en",
      }),
    );
    assert.match(html, /Seen again in the monitored range/);
    const historical = commercial();
    assert.equal(historical.colourEvolution, undefined);
    const projected = familyReadingsFromWeeklyCycles([
      group({
        current: [
          observed({
            acquiredAt: CURRENT,
            colorIds: ["c1", "c2"],
            variants: BASE_VARIANTS,
          }),
        ],
      }),
    ]);
    assert.equal(projected[0]?.reading.variantBreadth?.established, true);
    assert.equal(JSON.stringify(projected[0]?.reading).includes("colorId"), false);
  });
});
