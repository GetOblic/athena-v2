/**
 * Score V2 deterministic engine tests.
 * Expected displayed scores were independently recomputed from the approved kernels.
 * These tests do not execute customer scoring and do not rewrite V1.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { bestsellerScoreForDistinctColorPatternCount } from "../../services/monitor/bestsellerScoreContract";
import { compareScoreV2Readings, numericalScoreOrder } from "../../services/monitor/scoreV2/compare";
import { evaluateScoreV2 } from "../../services/monitor/scoreV2/evaluate";
import {
  assortmentScore,
  freshnessFactor,
  halfUpDisplay,
  rankingScore,
} from "../../services/monitor/scoreV2/math";
import {
  PERSISTENCE_PRECEDENCE,
  SCORE_V2_PROFILE_CATALOGUE,
  SCORE_V2_WEIGHT_AUTHORITY,
  SNAPSHOT_PRECEDENCE,
  TWO_CYCLE_PRECEDENCE,
  assertCatalogueIntegrity,
  listScoreV2Profiles,
} from "../../services/monitor/scoreV2/methodology";
import { SCORE_V2_PROFILE_IDS } from "../../services/monitor/scoreV2/types";
import {
  CUTOFF,
  EVAL_NOW,
  T0,
  T1,
  T2,
  amaCycle,
  colourEvidence,
  colourIds,
  cycle,
  input,
  ranking,
  variants,
} from "./scoreV2Fixtures";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function evaluateAma(args: Parameters<typeof amaCycle>[0]) {
  return evaluateScoreV2(
    input({
      cycles: [amaCycle(args)],
    }),
  );
}

describe("Score V2 catalogue and weights", () => {
  it("keeps every precedence profile inside the approved catalogue and documents unvalidated weights", () => {
    assertCatalogueIntegrity();
    const catalogue = new Set(SCORE_V2_PROFILE_IDS);
    for (const id of [...SNAPSHOT_PRECEDENCE, ...TWO_CYCLE_PRECEDENCE, ...PERSISTENCE_PRECEDENCE]) {
      assert.equal(catalogue.has(id), true, id);
    }
    assert.equal(catalogue.has("CSS-EVOL-M-v1" as never), false);
    assert.equal(catalogue.has("CSS-PERS-AM-v1" as never), false);
    assert.equal(catalogue.has("CSS-PERS-MA-v1" as never), false);
    assert.equal(SCORE_V2_WEIGHT_AUTHORITY.empiricallyValidated, false);
    assert.equal(SCORE_V2_WEIGHT_AUTHORITY.kind, "expert_designed_unvalidated_heuristic");
    for (const profile of listScoreV2Profiles()) {
      const sum = Object.values(profile.weights).reduce((total, weight) => total + weight, 0);
      assert.equal(Math.abs(sum - 1) < 1e-12, true, profile.id);
    }
    assert.deepEqual(SCORE_V2_PROFILE_CATALOGUE["CSS-SNAP-AMA-v1"].weights, { A: 0.3, C: 0.6, B: 0.1 });
    assert.deepEqual(SCORE_V2_PROFILE_CATALOGUE["CSS-SNAP-AB-v1"].weights, { A: 0.6, B: 0.4 });
  });
});

describe("Score V2 kernels, bounds, and rounding", () => {
  it("keeps family scores inside mathematical bounds and saturates assortment at six", () => {
    assert.equal(assortmentScore(1), 0);
    assert.equal(assortmentScore(2), 0.2);
    assert.equal(assortmentScore(6), 1);
    assert.equal(assortmentScore(9), 1);
    assert.equal(rankingScore(1, 80), 1);
    assert.equal(rankingScore(80, 80), 0);
    assert.equal(halfUpDisplay(0.365), 37);
    assert.equal(halfUpDisplay(0.364), 36);
    assert.equal(halfUpDisplay(0.3559493670886076), 36);
  });
});

describe("Score V2 approved synthetic profiles", () => {
  it("scores ranked AMA fixture 9.1 as CSS 48", () => {
    const result = evaluateAma({ n: 6, position: 70, unavailable: 0, variantCount: 8 });
    assert.equal(result.published?.profileId, "CSS-SNAP-AMA-v1");
    assert.equal(result.published?.scoreType, "COMMERCIAL_SIGNAL_SCORE");
    assert.equal(result.published?.customerLabel, "Commercial Signal Score");
    assert.equal(result.unroundedFamilyScores.S_A, 1);
    assert.equal(result.unroundedFamilyScores.S_C, 10 / 79);
    assert.equal(result.published?.displayedScore, 48);
    assert.equal(result.published?.band, "Moderate");
  });

  it("scores ranked AMA fixture 9.2 as CSS 74", () => {
    const result = evaluateAma({ n: 2, position: 3 });
    assert.equal(result.published?.displayedScore, 74);
    assert.equal(result.published?.band, "Strong");
    assert.equal(result.published?.profileId, "CSS-SNAP-AMA-v1");
  });

  it("maps Commercial Signal Score bands from the accepted displayed-score thresholds", () => {
    const pronounced = evaluateAma({ n: 4, position: 10, unavailable: 0, variantCount: 8 });
    const strong = evaluateAma({ n: 4, position: 10, unavailable: 2, variantCount: 8 });
    const moderate = evaluateAma({ n: 6, position: 70, unavailable: 0, variantCount: 8 });
    const limited = evaluateAma({ n: 4, position: 70 });
    assert.equal(pronounced.published?.displayedScore, 81);
    assert.equal(pronounced.published?.band, "Pronounced");
    assert.notEqual(pronounced.published?.band, "Strong");
    assert.equal(strong.published?.displayedScore, 79);
    assert.equal(strong.published?.band, "Strong");
    assert.equal(moderate.published?.displayedScore, 48);
    assert.equal(moderate.published?.band, "Moderate");
    assert.equal(limited.published?.displayedScore, 36);
    assert.equal(limited.published?.band, "Limited commercial signal");
  });

  it("limits ranked AMA availability span to 10 displayed points", () => {
    const full = evaluateAma({ n: 4, position: 10, unavailable: 0, variantCount: 8 });
    const quarter = evaluateAma({ n: 4, position: 10, unavailable: 2, variantCount: 8 });
    const half = evaluateAma({ n: 4, position: 10, unavailable: 4, variantCount: 8 });
    const none = evaluateAma({ n: 4, position: 10, unavailable: 8, variantCount: 8 });
    assert.equal(full.published?.displayedScore, 81);
    assert.equal(full.published?.band, "Pronounced");
    assert.equal(quarter.published?.displayedScore, 79);
    assert.equal(quarter.published?.band, "Strong");
    assert.equal(half.published?.displayedScore, 76);
    assert.equal(half.published?.band, "Strong");
    assert.equal(none.published?.displayedScore, 71);
    assert.equal(none.published?.band, "Strong");
    assert.equal(none.familyScores.S_B, 0);
  });

  it("publishes Offer and Purchasability Score separately from ranked CSS", () => {
    const ab = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(8, 0),
            ranking: ranking(70, 80, { support: "unsupported", position: null, denominator: null }),
          }),
        ],
      }),
    );
    const poor = evaluateAma({ n: 4, position: 70 });
    assert.equal(ab.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(ab.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(ab.published?.customerLabel, "Offer and Purchasability Score");
    assert.equal(ab.published?.displayedScore, 76);
    assert.equal(ab.published?.band, "Broad");
    assert.equal(poor.published?.displayedScore, 36);
    assert.equal(numericalScoreOrder(ab, poor).allowed, false);
    assert.equal(compareScoreV2Readings(ab, poor).comparable, false);
  });

  it("scores SNAP-AM, SNAP-M, and SNAP-MA from the approved examples", () => {
    const am = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    const amPoor = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            ranking: ranking(70, 80),
          }),
        ],
      }),
    );
    const rankOnly = evaluateScoreV2(
      input({
        cycles: [cycle({ cycleId: "W51", acquiredAt: T1, ranking: ranking(70, 80) })],
      }),
    );
    const ma = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            availability: variants(8, 0),
            ranking: ranking(3, 80),
          }),
        ],
      }),
    );
    assert.equal(am.published?.profileId, "CSS-SNAP-AM-v1");
    assert.equal(am.published?.displayedScore, 77);
    assert.equal(amPoor.published?.displayedScore, 32);
    assert.equal(rankOnly.published?.profileId, "CSS-SNAP-M-v1");
    assert.equal(rankOnly.published?.displayedScore, 13);
    assert.equal(ma.published?.profileId, "CSS-SNAP-MA-v1");
    assert.equal(ma.published?.displayedScore, 98);
  });

  it("publishes contradiction flags without rewriting family scores", () => {
    const result = evaluateAma({ n: 6, position: 4, unavailable: 4, variantCount: 8 });
    assert.equal(result.published?.displayedScore, 93);
    assert.equal(result.familyScores.S_B, 0.5);
    assert.equal(result.qualifiers.includes("STRONG_RANK_LOW_PURCHASABILITY"), true);
  });
});

describe("Score V2 missing versus explicitly negative evidence", () => {
  it("does not treat missing ranking as poor ranking or missing availability as unpurchasable", () => {
    const missingRank = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(8, 0),
            ranking: ranking(1, 80, { support: "not_provided", position: null, denominator: null }),
          }),
        ],
      }),
    );
    const lastPlace = evaluateAma({ n: 4, position: 80 });
    const unknownAvailability = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(8, 0, "UNKNOWN"),
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    assert.equal(missingRank.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(missingRank.familyEligibility.C08.eligible, false);
    assert.equal(lastPlace.familyScores.S_C, 0);
    assert.equal(lastPlace.published?.profileId, "CSS-SNAP-AMA-v1");
    assert.equal(unknownAvailability.familyEligibility.B01.eligible, false);
    assert.equal(unknownAvailability.familyScores.S_B, null);
    assert.equal(unknownAvailability.published?.profileId, "CSS-SNAP-AM-v1");
  });

  it("withholds assortment-only and availability-only scores", () => {
    const assortmentOnly = evaluateScoreV2(
      input({
        cycles: [cycle({ cycleId: "W51", acquiredAt: T1, colour: colourEvidence(colourIds(4)) })],
      }),
    );
    const availabilityOnly = evaluateScoreV2(
      input({
        cycles: [cycle({ cycleId: "W51", acquiredAt: T1, availability: variants(4, 0) })],
      }),
    );
    assert.equal(assortmentOnly.published, null);
    assert.equal(assortmentOnly.withholdingReasons.includes("ASSORTMENT_ONLY_WITHHELD"), true);
    assert.equal(availabilityOnly.published, null);
    assert.equal(availabilityOnly.withholdingReasons.includes("AVAILABILITY_ONLY_WITHHELD"), true);
  });
});

describe("Score V2 ranking and availability edge cases", () => {
  it("withholds single-product ranking universes and never divides by d-1 = 0", () => {
    const sole = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(4, 0),
            ranking: ranking(1, 1),
          }),
        ],
      }),
    );
    assert.equal(sole.familyEligibility.C08.eligible, false);
    assert.equal(sole.familyEligibility.C08.reasons.includes("RANKING_SINGLE_PRODUCT_UNIVERSE"), true);
    assert.equal(sole.familyScores.S_C, null);
    assert.equal(sole.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(sole.qualifiers.includes("SINGLE_RANKED_PRODUCT"), true);

    const movement = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(colourIds(4), { acquiredAt: T0 }),
            availability: { ...variants(4, 0), acquiredAt: T0 },
            ranking: ranking(1, 1, { acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(4, 0),
            ranking: ranking(1, 1),
          }),
        ],
      }),
    );
    assert.equal(movement.familyEligibility.C04.eligible, false);
    assert.equal(movement.familyEligibility.C08.reasons.includes("RANKING_SINGLE_PRODUCT_UNIVERSE"), true);
    assert.equal(movement.published?.profileId, "CSS-EVOL-AB-v1");
    assert.equal(movement.familyScores.S_C, null);
  });

  it("fails closed on empty, unknown, and conflicting availability", () => {
    const empty = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: { universeEstablished: true, origin: "observed", acquiredAt: T1, variants: [] },
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    const conflict = evaluateAma({ n: 4, position: 10 });
    const conflicting = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(4, 0, "CONFLICTING"),
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    assert.equal(empty.familyEligibility.B01.reasons.includes("AVAILABILITY_UNIVERSE_EMPTY"), true);
    assert.equal(empty.published?.profileId, "CSS-SNAP-AM-v1");
    assert.equal(conflicting.familyEligibility.B01.reasons.includes("AVAILABILITY_CONFLICTING"), true);
    assert.equal(conflict.familyEligibility.B01.eligible, true);
  });

  it("withholds scored availability movement when the variant universe changes", () => {
    const result = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(colourIds(4), { acquiredAt: T0 }),
            availability: { ...variants(4, 0), acquiredAt: T0 },
            ranking: ranking(12, 80, { acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: {
              universeEstablished: true,
              origin: "observed",
              acquiredAt: T1,
              variants: [
                { variantId: "v1", state: "AVAILABLE" },
                { variantId: "v2", state: "UNAVAILABLE" },
                { variantId: "v5", state: "AVAILABLE" },
              ],
            },
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    assert.equal(result.familyEligibility.B02B03.eligible, false);
    assert.equal(result.familyEligibility.B02B03.reasons.includes("AVAILABILITY_UNIVERSE_CHANGED"), true);
    assert.equal(result.published?.profileId, "CSS-EVOL-AM-v1");
    assert.equal(result.qualifiers.includes("DESCRIPTIVE_VARIANT_UNIVERSE_CHANGE"), true);
    assert.equal(result.descriptiveAvailabilityTransitions.some((item) => item.kind === "entered"), true);
  });
});

describe("Score V2 longitudinal profiles and colour identity", () => {
  it("scores two-cycle AMA when rank movement and identical availability universes pass", () => {
    const result = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          amaCycle({ n: 4, position: 12, acquiredAt: T0, cycleId: "W50" }),
          amaCycle({ n: 4, position: 10, acquiredAt: T1, cycleId: "W51" }),
        ],
      }),
    );
    assert.equal(result.published?.profileId, "CSS-EVOL-AMA-v1");
    assert.equal(result.historicalDepth, "two-cycle");
    const snapshot = rankingScore(10, 80);
    const move = (12 - 10) / 79;
    const evolved = snapshot + 0.15 * move;
    const raw = 0.28 * 0.6 + 0.62 * evolved + 0.1 * 1;
    assert.equal(result.published?.displayedScore, halfUpDisplay(raw));
  });

  it("scores colour expansion from current breadth only, with no expansion bonus", () => {
    const result = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(["navy", "black"], { acquiredAt: T0 }),
            ranking: ranking(20, 80, { acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(["navy", "black", "ivory", "red"]),
            ranking: ranking(20, 80),
          }),
        ],
      }),
    );
    assert.equal(result.published?.profileId, "CSS-EVOL-AM-v1");
    assert.equal(result.familyScores.S_A, 0.6);
    assert.equal(result.published?.displayedScore, 70);
    assert.equal(result.qualifiers.includes("ASSORTMENT_EXPANSION"), true);
  });

  it("accepts qualified name-based snapshot breadth and refuses longitudinal expansion from names", () => {
    const snapshot = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(["Navy", "Black", "Ivory", "Red"], {
              authority: "source_provided_colour_name",
            }),
            availability: variants(4, 0),
            ranking: ranking(1, 80, { support: "unsupported", position: null, denominator: null }),
          }),
        ],
      }),
    );
    const renamed = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(["Navy", "Black"], {
              authority: "source_provided_colour_name",
              acquiredAt: T0,
            }),
            availability: { ...variants(4, 0), acquiredAt: T0 },
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(["Navy Blue", "Black", "Ivory"], {
              authority: "source_provided_colour_name",
            }),
            availability: variants(4, 0),
          }),
        ],
      }),
    );
    assert.equal(snapshot.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(snapshot.qualifiers.includes("NAME_BASED_COLOUR_IDENTITY"), true);
    assert.equal(snapshot.fingerprint.identityAuthority, "source_provided_colour_name");
    assert.equal(renamed.familyEligibility.A02.eligible, false);
    assert.equal(
      renamed.familyEligibility.A02.reasons.includes("COLOUR_NAME_LONGITUDINAL_EXPANSION_NOT_INFERRED"),
      true,
    );
    assert.equal(renamed.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(renamed.qualifiers.includes("ASSORTMENT_EXPANSION"), false);
  });

  it("does not merge colour-name synonyms or case variants", () => {
    const result = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(["Navy", "navy", "NAVY"], { authority: "source_provided_colour_name" }),
            availability: variants(3, 0),
            ranking: ranking(1, 80, { support: "unsupported", position: null, denominator: null }),
          }),
        ],
      }),
    );
    assert.equal(result.v1ColourCount, 3);
    assert.equal(result.familyScores.S_A, 0.4);
  });

  it("scores persistence AMA from the corrected latest-movement sequence", () => {
    const result = evaluateScoreV2(
      input({
        assessmentCutoff: T2,
        evaluationTimestamp: T2,
        cycles: [
          amaCycle({ n: 4, position: 5, acquiredAt: T0, cycleId: "W50" }),
          amaCycle({ n: 4, position: 4, acquiredAt: T1, cycleId: "W51" }),
          amaCycle({ n: 4, position: 5, acquiredAt: T2, cycleId: "W52" }),
        ],
      }),
    );
    assert.equal(result.published?.profileId, "CSS-PERS-AMA-v1");
    assert.equal(result.published?.displayedScore, 90);
    assert.ok(Math.abs((result.unroundedFamilyScores.S_C ?? 0) - 0.9974683544303797) < 1e-12);
  });

  it("scores EVOL-MA, EVOL-AB, and PERS-AB from the approved catalogue", () => {
    const evolMa = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            availability: { ...variants(8, 0), acquiredAt: T0 },
            ranking: ranking(5, 80, { acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            availability: variants(8, 0),
            ranking: ranking(3, 80),
          }),
        ],
      }),
    );
    const evolAb = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(colourIds(4), { acquiredAt: T0 }),
            availability: { ...variants(8, 0), acquiredAt: T0 },
            ranking: ranking(1, 80, { support: "unsupported", position: null, denominator: null, acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            availability: variants(8, 0),
            ranking: ranking(1, 80, { support: "unsupported", position: null, denominator: null }),
          }),
        ],
      }),
    );
    const persAb = evaluateScoreV2(
      input({
        assessmentCutoff: T2,
        evaluationTimestamp: T2,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(colourIds(4), { acquiredAt: T0 }),
            availability: { ...variants(8, 0), acquiredAt: T0 },
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4), { acquiredAt: T1 }),
            availability: { ...variants(8, 0), acquiredAt: T1 },
          }),
          cycle({
            cycleId: "W52",
            acquiredAt: T2,
            colour: colourEvidence(colourIds(4), { acquiredAt: T2 }),
            availability: { ...variants(8, 0), acquiredAt: T2 },
          }),
        ],
      }),
    );
    assert.equal(evolMa.published?.profileId, "CSS-EVOL-MA-v1");
    assert.equal(evolAb.published?.profileId, "CSS-EVOL-AB-v1");
    assert.equal(evolAb.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(evolAb.published?.displayedScore, 78);
    assert.equal(persAb.published?.profileId, "CSS-PERS-AB-v1");
    assert.equal(persAb.published?.displayedScore, 80);
  });

  it("falls back instead of inventing missing persistence profiles", () => {
    const result = evaluateScoreV2(
      input({
        assessmentCutoff: T2,
        evaluationTimestamp: T2,
        cycles: [
          cycle({
            cycleId: "W50",
            acquiredAt: T0,
            colour: colourEvidence(colourIds(4), { acquiredAt: T0 }),
            ranking: ranking(10, 80, { acquiredAt: T0 }),
          }),
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4), { acquiredAt: T1 }),
            ranking: ranking(9, 80, { acquiredAt: T1 }),
          }),
          cycle({
            cycleId: "W52",
            acquiredAt: T2,
            colour: colourEvidence(colourIds(4), { acquiredAt: T2 }),
            ranking: ranking(8, 80, { acquiredAt: T2 }),
          }),
        ],
      }),
    );
    assert.equal(result.published?.profileId, "CSS-EVOL-AM-v1");
    assert.notEqual(result.published?.profileId, "CSS-PERS-AM-v1");
  });
});

describe("Score V2 profile switch, freshness, and scope", () => {
  it("detects a profile switch and withholds CSS delta", () => {
    const previous = evaluateScoreV2(
      input({
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            colour: colourEvidence(colourIds(4)),
            ranking: ranking(10, 80),
          }),
        ],
      }),
    );
    const current = evaluateScoreV2(
      input({
        previousReading: {
          profileId: previous.published!.profileId,
          scoreType: previous.published!.scoreType,
          displayedScore: previous.published!.displayedScore,
          fingerprint: previous.fingerprint.canonical,
          assessmentCutoff: CUTOFF,
        },
        cycles: [amaCycle({ n: 4, position: 10 })],
      }),
    );
    assert.equal(previous.published?.displayedScore, 77);
    assert.equal(current.published?.displayedScore, 81);
    assert.equal(current.profileSwitch.switched, true);
    assert.equal(current.profileSwitch.cssDeltaWithheld, true);
    assert.equal(compareScoreV2Readings(previous, current).comparable, false);
  });

  it("reproduces historical EQ against an immutable cutoff and computes current freshness separately", () => {
    const historical = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        evaluationTimestamp: T1,
        cycles: [amaCycle({ n: 4, position: 10, acquiredAt: T1 })],
      }),
    );
    const laterQuery = evaluateScoreV2(
      input({
        assessmentCutoff: T1,
        evaluationTimestamp: "2027-01-10T00:00:00.000Z",
        cycles: [amaCycle({ n: 4, position: 10, acquiredAt: T1 })],
      }),
    );
    assert.equal(historical.evidenceQuality.factors?.freshnessAtAssessment, 1);
    assert.equal(laterQuery.evidenceQuality.profile, historical.evidenceQuality.profile);
    assert.equal(laterQuery.published?.rawScore, historical.published?.rawScore);
    assert.equal(laterQuery.currentFreshness.freshness, 0.2);
    assert.equal(historical.currentFreshness.freshness, 1);
    assert.equal(freshnessFactor(14), 1 - (6 / 13) * 0.6);
  });

  it("keeps public and private readings incomparable", () => {
    const publicReading = evaluateAma({ n: 4, position: 10 });
    const privateReading = evaluateScoreV2(
      input({
        scope: "private",
        organizationId: "org-1",
        cycles: [amaCycle({ n: 4, position: 10 })],
      }),
    );
    assert.equal(publicReading.published?.displayedScore, privateReading.published?.displayedScore);
    assert.equal(compareScoreV2Readings(publicReading, privateReading).comparable, false);
    assert.equal(
      compareScoreV2Readings(publicReading, privateReading).reasons.includes("PUBLIC_PRIVATE_SCOPE_INCOMPATIBLE"),
      true,
    );
  });

  it("requires explicit timestamps and never uses implicit system time", () => {
    const missing = evaluateScoreV2(
      input({
        assessmentCutoff: "",
        evaluationTimestamp: "",
        cycles: [amaCycle({ n: 4, position: 10 })],
      }),
    );
    assert.equal(missing.published, null);
    assert.equal(missing.withholdingReasons.includes("ASSESSMENT_CUTOFF_REQUIRED"), true);
    const source = readFileSync(path.join(ROOT, "services/monitor/scoreV2/evaluate.ts"), "utf8");
    assert.equal(source.includes("Date.now"), false);
    assert.equal(source.includes("new Date("), false);
  });
});

describe("Score V2 correlation, coverage, and V1 preservation", () => {
  it("keeps Evidence Quality and Coverage Evidence separate and excludes price and L03 from CSS", () => {
    const narrow = evaluateScoreV2(
      input({
        cycles: [cycle({ cycleId: "W51", acquiredAt: T1, ranking: ranking(3, 80) })],
      }),
    );
    const withPriceAndL03 = evaluateScoreV2(
      input({
        l03Present: true,
        cycles: [
          cycle({
            cycleId: "W51",
            acquiredAt: T1,
            ranking: ranking(3, 80),
            price: { sellingPriceObserved: true, origin: "observed", acquiredAt: T1 },
          }),
        ],
      }),
    );
    assert.equal(narrow.published?.profileId, "CSS-SNAP-M-v1");
    assert.equal(narrow.evidenceQuality.coverage, 0.25);
    assert.equal(narrow.evidenceQuality.profileBand, "High");
    assert.equal(withPriceAndL03.published?.displayedScore, narrow.published?.displayedScore);
    assert.equal(withPriceAndL03.familyScores.S_D, null);
    assert.equal(withPriceAndL03.qualifiers.includes("L03_ANALYSIS_ONLY"), true);
    assert.equal(withPriceAndL03.evidenceQuality.coverage, 0.5);
    assert.equal(withPriceAndL03.components.every((component) => component.family !== ("D" as never)), true);
  });

  it("does not add an independent colour-expansion bonus or score C02 beside C08", () => {
    const source = readFileSync(path.join(ROOT, "services/monitor/scoreV2/evaluate.ts"), "utf8");
    assert.equal(source.includes("0.08"), false);
    assert.equal(source.includes("S_D"), true);
    const catalogue = readFileSync(path.join(ROOT, "services/monitor/scoreV2/methodology.ts"), "utf8");
    assert.equal(catalogue.includes("colourExpansionBonus: false"), true);
    assert.equal(catalogue.includes("l03Scored: false"), true);
    assert.equal(catalogue.includes("pricingScored: false"), true);
  });

  it("preserves the V1 Bestseller Score contract and customer execution path", () => {
    assert.equal(bestsellerScoreForDistinctColorPatternCount(4)?.score, 5);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(3)?.score, 4);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(2)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);
    const v1 = readFileSync(path.join(ROOT, "services/monitor/bestsellerScoreContract.ts"), "utf8");
    const intelligence = readFileSync(path.join(ROOT, "services/monitor/intelligenceScore.ts"), "utf8");
    const index = readFileSync(path.join(ROOT, "services/monitor/index.ts"), "utf8");
    assert.equal(v1.includes("distinctColorPatternCount >= 4"), true);
    assert.equal(intelligence.includes("scoreV2"), false);
    assert.equal(index.includes("scoreV2"), false);
    assert.equal(intelligence.includes("deriveBestsellerScore"), true);
    assert.equal(intelligence.includes("BESTSELLER_SCORE"), true);
  });
});
