/**
 * Score V2 methodology catalogue, kernels, and fixed weights.
 * Weights are expert-designed, unvalidated heuristics. No empirical validation is claimed.
 * Pricing is not a scored family. L03 is excluded from numerical scoring.
 */

import {
  COMMERCIAL_SIGNAL_SCORE_TYPE,
  OFFER_AND_PURCHASABILITY_SCORE_TYPE,
  SCORE_V2_METHODOLOGY_ID,
  SCORE_V2_METHODOLOGY_REVISION,
  SCORE_V2_METHODOLOGY_VERSION,
  SCORE_V2_PROFILE_IDS,
  type ColourIdentityAuthority,
  type ScoreV2FamilyId,
  type ScoreV2HistoricalDepth,
  type ScoreV2ProfileId,
  type ScoreV2ScoreType,
} from "@/services/monitor/scoreV2/types";

export const SCORE_V2_WEIGHT_AUTHORITY = {
  kind: "expert_designed_unvalidated_heuristic",
  empiricallyValidated: false,
  statement:
    "Profile weights are expert-designed, unvalidated heuristics. They are not estimated from sales outcomes.",
} as const;

export const SCORE_V2_DISPLAY_ROUNDING = "half_up_floor_100R_plus_0.5" as const;

export const EQ_WEIGHTS = {
  identity: 0.25,
  completeness: 0.25,
  origin: 0.15,
  conflict: 0.15,
  freshness: 0.1,
  comparability: 0.1,
} as const;

export const IDENTITY_AUTHORITY_FACTOR: Record<ColourIdentityAuthority, number> = {
  source_color_or_variant_id: 1,
  mands_colourway: 0.9,
  source_provided_colour_name: 0.6,
  unknown: 0,
};

export type ProfileDefinition = {
  id: ScoreV2ProfileId;
  depth: ScoreV2HistoricalDepth;
  scoreType: ScoreV2ScoreType;
  interpretation: "ranked_commercial_signal" | "offer_and_purchasability";
  customerLabel: "Commercial Signal Score" | "Offer and Purchasability Score";
  requiredFamilies: readonly ScoreV2FamilyId[];
  requiresRanking: boolean;
  requiresRankMovement: boolean;
  requiresAvailabilityEvolution: boolean;
  requiresAssortmentQualifier: boolean;
  requiresPersistence: boolean;
  weights: Readonly<Partial<Record<ScoreV2FamilyId, number>>>;
};

export const SCORE_V2_PROFILE_CATALOGUE: Record<ScoreV2ProfileId, ProfileDefinition> = {
  "CSS-SNAP-M-v1": {
    id: "CSS-SNAP-M-v1",
    depth: "snapshot",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["C"],
    requiresRanking: true,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { C: 1 },
  },
  "CSS-SNAP-AM-v1": {
    id: "CSS-SNAP-AM-v1",
    depth: "snapshot",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["A", "C"],
    requiresRanking: true,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { A: 0.4, C: 0.6 },
  },
  "CSS-SNAP-AMA-v1": {
    id: "CSS-SNAP-AMA-v1",
    depth: "snapshot",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["A", "C", "B"],
    requiresRanking: true,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { A: 0.3, C: 0.6, B: 0.1 },
  },
  "CSS-SNAP-MA-v1": {
    id: "CSS-SNAP-MA-v1",
    depth: "snapshot",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["C", "B"],
    requiresRanking: true,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { C: 0.9, B: 0.1 },
  },
  "CSS-SNAP-AB-v1": {
    id: "CSS-SNAP-AB-v1",
    depth: "snapshot",
    scoreType: OFFER_AND_PURCHASABILITY_SCORE_TYPE,
    interpretation: "offer_and_purchasability",
    customerLabel: "Offer and Purchasability Score",
    requiredFamilies: ["A", "B"],
    requiresRanking: false,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { A: 0.6, B: 0.4 },
  },
  "CSS-EVOL-AM-v1": {
    id: "CSS-EVOL-AM-v1",
    depth: "two-cycle",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["A", "C"],
    requiresRanking: true,
    requiresRankMovement: true,
    requiresAvailabilityEvolution: false,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { A: 0.35, C: 0.65 },
  },
  "CSS-EVOL-AMA-v1": {
    id: "CSS-EVOL-AMA-v1",
    depth: "two-cycle",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["A", "C", "B"],
    requiresRanking: true,
    requiresRankMovement: true,
    requiresAvailabilityEvolution: true,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { A: 0.28, C: 0.62, B: 0.1 },
  },
  "CSS-EVOL-MA-v1": {
    id: "CSS-EVOL-MA-v1",
    depth: "two-cycle",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["C", "B"],
    requiresRanking: true,
    requiresRankMovement: true,
    requiresAvailabilityEvolution: true,
    requiresAssortmentQualifier: false,
    requiresPersistence: false,
    weights: { C: 0.88, B: 0.12 },
  },
  "CSS-EVOL-AB-v1": {
    id: "CSS-EVOL-AB-v1",
    depth: "two-cycle",
    scoreType: OFFER_AND_PURCHASABILITY_SCORE_TYPE,
    interpretation: "offer_and_purchasability",
    customerLabel: "Offer and Purchasability Score",
    requiredFamilies: ["A", "B"],
    requiresRanking: false,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: true,
    requiresAssortmentQualifier: true,
    requiresPersistence: false,
    weights: { A: 0.55, B: 0.45 },
  },
  "CSS-PERS-AMA-v1": {
    id: "CSS-PERS-AMA-v1",
    depth: "three-cycle",
    scoreType: COMMERCIAL_SIGNAL_SCORE_TYPE,
    interpretation: "ranked_commercial_signal",
    customerLabel: "Commercial Signal Score",
    requiredFamilies: ["A", "C", "B"],
    requiresRanking: true,
    requiresRankMovement: true,
    requiresAvailabilityEvolution: true,
    requiresAssortmentQualifier: false,
    requiresPersistence: true,
    weights: { A: 0.25, C: 0.65, B: 0.1 },
  },
  "CSS-PERS-AB-v1": {
    id: "CSS-PERS-AB-v1",
    depth: "three-cycle",
    scoreType: OFFER_AND_PURCHASABILITY_SCORE_TYPE,
    interpretation: "offer_and_purchasability",
    customerLabel: "Offer and Purchasability Score",
    requiredFamilies: ["A", "B"],
    requiresRanking: false,
    requiresRankMovement: false,
    requiresAvailabilityEvolution: true,
    requiresAssortmentQualifier: false,
    requiresPersistence: true,
    weights: { A: 0.5, B: 0.5 },
  },
};

/**
 * Persistence precedence uses only catalogue members.
 * PERS-AM, PERS-MA, PERS-M, and EVOL-M are not approved profiles and are not invented.
 */
export const SNAPSHOT_PRECEDENCE: readonly ScoreV2ProfileId[] = [
  "CSS-SNAP-AMA-v1",
  "CSS-SNAP-AM-v1",
  "CSS-SNAP-MA-v1",
  "CSS-SNAP-M-v1",
  "CSS-SNAP-AB-v1",
];

export const TWO_CYCLE_PRECEDENCE: readonly ScoreV2ProfileId[] = [
  "CSS-EVOL-AMA-v1",
  "CSS-EVOL-AM-v1",
  "CSS-EVOL-MA-v1",
  "CSS-EVOL-AB-v1",
];

export const PERSISTENCE_PRECEDENCE: readonly ScoreV2ProfileId[] = [
  "CSS-PERS-AMA-v1",
  "CSS-PERS-AB-v1",
];

export const WITHDRAWN_PROFILE_IDS = ["CSS-EVOL-AMAP-v1", "CSS-PERS-AMAP-v1"] as const;

export function listScoreV2Profiles(): ProfileDefinition[] {
  return SCORE_V2_PROFILE_IDS.map((id) => SCORE_V2_PROFILE_CATALOGUE[id]);
}

export function getScoreV2Profile(id: string): ProfileDefinition | null {
  if ((SCORE_V2_PROFILE_IDS as readonly string[]).includes(id)) {
    return SCORE_V2_PROFILE_CATALOGUE[id as ScoreV2ProfileId];
  }
  return null;
}

export function assertCatalogueIntegrity(): void {
  const referenced = [...SNAPSHOT_PRECEDENCE, ...TWO_CYCLE_PRECEDENCE, ...PERSISTENCE_PRECEDENCE];
  for (const id of referenced) {
    if (!SCORE_V2_PROFILE_CATALOGUE[id]) {
      throw new Error(`Profile precedence references missing catalogue member ${id}.`);
    }
  }
  for (const profile of listScoreV2Profiles()) {
    const weights = Object.values(profile.weights);
    const sum = weights.reduce((total, weight) => total + weight, 0);
    if (Math.abs(sum - 1) > 1e-12) {
      throw new Error(`Profile ${profile.id} weights must sum to 1.`);
    }
    if (weights.some((weight) => weight <= 0 || weight > 1)) {
      throw new Error(`Profile ${profile.id} weights must lie in (0, 1].`);
    }
    if (profile.requiredFamilies.some((family) => profile.weights[family] == null)) {
      throw new Error(`Profile ${profile.id} is missing a required family weight.`);
    }
  }
  const eqSum =
    EQ_WEIGHTS.identity +
    EQ_WEIGHTS.completeness +
    EQ_WEIGHTS.origin +
    EQ_WEIGHTS.conflict +
    EQ_WEIGHTS.freshness +
    EQ_WEIGHTS.comparability;
  if (Math.abs(eqSum - 1) > 1e-12) {
    throw new Error("Evidence Quality weights must sum to 1.");
  }
}

export const SCORE_V2_METHODOLOGY = {
  methodologyId: SCORE_V2_METHODOLOGY_ID,
  methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
  methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
  weightAuthority: SCORE_V2_WEIGHT_AUTHORITY,
  displayRounding: SCORE_V2_DISPLAY_ROUNDING,
  pricingScored: false,
  colourExpansionBonus: false,
  l03Scored: false,
  assortmentOnlyCss: false,
  availabilityOnlyCss: false,
} as const;
