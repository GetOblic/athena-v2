/**
 * Score V2 typed contracts.
 * Commercial Signal Score and Offer and Purchasability Score are distinct output types.
 * Callers supply already-normalized evidence. This module has no I/O.
 */

export const SCORE_V2_METHODOLOGY_ID = "COMMERCIAL_SIGNAL_SCORE" as const;
export const SCORE_V2_METHODOLOGY_VERSION = 1 as const;
export const SCORE_V2_METHODOLOGY_REVISION = "M8.3A" as const;

export const COMMERCIAL_SIGNAL_SCORE_TYPE = "COMMERCIAL_SIGNAL_SCORE" as const;
export const OFFER_AND_PURCHASABILITY_SCORE_TYPE = "OFFER_AND_PURCHASABILITY_SCORE" as const;

export type ScoreV2ScoreType =
  | typeof COMMERCIAL_SIGNAL_SCORE_TYPE
  | typeof OFFER_AND_PURCHASABILITY_SCORE_TYPE;

export const SCORE_V2_PROFILE_IDS = [
  "CSS-SNAP-M-v1",
  "CSS-SNAP-AM-v1",
  "CSS-SNAP-AMA-v1",
  "CSS-SNAP-MA-v1",
  "CSS-SNAP-AB-v1",
  "CSS-EVOL-AM-v1",
  "CSS-EVOL-AMA-v1",
  "CSS-EVOL-MA-v1",
  "CSS-EVOL-AB-v1",
  "CSS-PERS-AMA-v1",
  "CSS-PERS-AB-v1",
] as const;

export type ScoreV2ProfileId = (typeof SCORE_V2_PROFILE_IDS)[number];

export type ScoreV2HistoricalDepth = "snapshot" | "two-cycle" | "three-cycle";

export type ScoreV2Scope = "public" | "private";

export type ScoreV2FamilyId = "A" | "B" | "C";

export type ScoreV2SignalId = "A01" | "A02" | "A04" | "B01" | "B02" | "B03" | "B05" | "C04" | "C06" | "C08" | "D01" | "D02" | "L03";

export type ColourIdentityAuthority =
  | "source_color_or_variant_id"
  | "mands_colourway"
  | "source_provided_colour_name"
  | "unknown";

export type VariantAvailabilityState = "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "CONFLICTING";

export type ObservationOrigin = "observed" | "cached" | "mixed" | "absent";

export type CoverageStatus = "complete" | "partial" | "failed" | "missed" | "open";

export type RankingSupport =
  | "supported"
  | "unsupported"
  | "not_provided"
  | "unverified"
  | "incomplete";

export type RankingGranularity = "product_card" | "color_card";

export type ScoreV2WithholdingReason =
  | "ASSESSMENT_CUTOFF_REQUIRED"
  | "EVALUATION_TIMESTAMP_REQUIRED"
  | "INVALID_TIMESTAMP"
  | "OBSERVATION_AFTER_ASSESSMENT_CUTOFF"
  | "EVALUATION_BEFORE_ASSESSMENT"
  | "IDENTITY_AUTHORITY_UNKNOWN"
  | "IDENTITY_CONFLICT"
  | "CACHED_ORIGIN"
  | "COVERAGE_INCOMPLETE"
  | "LIFECYCLE_ABSENCE"
  | "PUBLIC_PRIVATE_SCOPE_INVALID"
  | "ASSORTMENT_PARTIAL_RECOVERY"
  | "ASSORTMENT_EMPTY"
  | "COLOUR_NAME_LONGITUDINAL_EXPANSION_NOT_INFERRED"
  | "COLOUR_SET_INCOMPARABLE"
  | "AVAILABILITY_UNIVERSE_EMPTY"
  | "AVAILABILITY_UNKNOWN"
  | "AVAILABILITY_CONFLICTING"
  | "AVAILABILITY_STATE_MISSING"
  | "AVAILABILITY_UNIVERSE_CHANGED"
  | "AVAILABILITY_INTERSECTION_EMPTY"
  | "RANKING_UNSUPPORTED"
  | "RANKING_NOT_PROVIDED"
  | "RANKING_UNVERIFIED"
  | "RANKING_INCOMPLETE"
  | "RANKING_COLOUR_CARD_ONLY"
  | "RANKING_SINGLE_PRODUCT_UNIVERSE"
  | "RANKING_POSITION_INVALID"
  | "RANKING_MOVEMENT_INCOMPARABLE"
  | "RANKING_DENOMINATOR_CHANGED"
  | "PERSISTENCE_SERIES_INCOMPLETE"
  | "PROFILE_MINIMUM_FAILED"
  | "EQ_PROFILE_INSUFFICIENT"
  | "NO_ELIGIBLE_PROFILE"
  | "ASSORTMENT_ONLY_WITHHELD"
  | "AVAILABILITY_ONLY_WITHHELD"
  | "PRICE_UNSCORED"
  | "L03_EXCLUDED_FROM_SCORING";

export type ScoreV2Qualifier =
  | "ASSORTMENT_EXPANSION"
  | "ASSORTMENT_CONTRACTION"
  | "ASSORTMENT_CHURN"
  | "AVAILABILITY_CHURN"
  | "PERSISTENT_UNPURCHASABLE"
  | "STRONG_RANK_LOW_PURCHASABILITY"
  | "BROAD_ASSORTMENT_WEAK_RANK"
  | "RANK_DETERIORATION"
  | "DESCRIPTIVE_VARIANT_UNIVERSE_CHANGE"
  | "SINGLE_RANKED_PRODUCT"
  | "PRICING_DESCRIPTIVE_ONLY"
  | "PROFILE_SWITCH"
  | "NAME_BASED_COLOUR_IDENTITY"
  | "L03_ANALYSIS_ONLY";

export type EvidenceQualityBand = "High" | "Medium" | "Low" | "Insufficient";

export type RankedScoreBand = "Limited commercial signal" | "Moderate" | "Strong" | "Pronounced";

export type OfferScoreBand =
  | "Limited offer/purchasability"
  | "Moderate"
  | "Broad"
  | "Full";

export type ColourIdentityEvidence = {
  authority: ColourIdentityAuthority;
  identities: readonly string[];
  complete: boolean;
  conflict: boolean;
  origin: ObservationOrigin;
  acquiredAt: string | null;
};

export type VariantObservation = {
  variantId: string;
  state: VariantAvailabilityState;
};

export type AvailabilityEvidence = {
  variants: readonly VariantObservation[];
  universeEstablished: boolean;
  origin: ObservationOrigin;
  acquiredAt: string | null;
};

export type RankingEvidence = {
  support: RankingSupport;
  position: number | null;
  denominator: number | null;
  uniqueFamilyRank: boolean;
  granularity: RankingGranularity | null;
  rankingRule: string | null;
  categoryIdentity: string | null;
  pagesComplete: boolean;
  origin: ObservationOrigin;
  acquiredAt: string | null;
};

export type PriceEvidence = {
  sellingPriceObserved: boolean;
  origin: ObservationOrigin;
  acquiredAt: string | null;
};

export type CycleObservation = {
  cycleId: string;
  acquiredAt: string;
  coverage: CoverageStatus;
  origin: ObservationOrigin;
  colour: ColourIdentityEvidence | null;
  availability: AvailabilityEvidence | null;
  ranking: RankingEvidence | null;
  price: PriceEvidence | null;
};

export type ScoreV2PreviousReading = {
  profileId: ScoreV2ProfileId;
  scoreType: ScoreV2ScoreType;
  displayedScore: number | null;
  fingerprint: string;
  assessmentCutoff: string;
};

export type ScoreV2EvaluationInput = {
  assessmentCutoff: string;
  evaluationTimestamp: string;
  scope: ScoreV2Scope;
  organizationId: string | null;
  familyIdentity: string;
  lifecycleAbsence: boolean;
  cycles: readonly CycleObservation[];
  previousReading?: ScoreV2PreviousReading | null;
  l03Present?: boolean;
};

export type FamilyEligibility = {
  eligible: boolean;
  reasons: ScoreV2WithholdingReason[];
};

export type SignalHistoricalDepth = {
  signalId: ScoreV2SignalId;
  depth: ScoreV2HistoricalDepth | "none";
  firstComparableAcquiredAt: string | null;
  latestComparableAcquiredAt: string | null;
  elapsedDays: number | null;
  cycleCount: number;
  comparableCycleCount: number;
};

export type ScoreComponent = {
  family: ScoreV2FamilyId;
  kernel: string;
  unrounded: number;
  weight: number;
  contribution: number;
};

export type DescriptiveAvailabilityTransition = {
  variantId: string;
  priorState: VariantAvailabilityState | null;
  currentState: VariantAvailabilityState | null;
  kind: "loss" | "recovery" | "unchanged" | "entered" | "exited" | "incomparable";
};

export type EvidenceQualityFactors = {
  identity: number;
  completeness: number;
  origin: number;
  conflict: number;
  freshnessAtAssessment: number;
  comparability: number;
};

export type EvidenceQualityReading = {
  assessmentCutoff: string;
  assessmentTimestamp: string | null;
  profile: number | null;
  profileBand: EvidenceQualityBand | null;
  coverage: number;
  factors: EvidenceQualityFactors | null;
  eligibleCoverageMembers: Array<"A01" | "B01" | "C08" | "D01">;
  ineligibleCoverageMembers: Array<"A01" | "B01" | "C08" | "D01">;
  selectedProfileId: ScoreV2ProfileId | null;
};

export type CurrentFreshnessReading = {
  evaluationTimestamp: string;
  latestAcquiredAt: string | null;
  ageDays: number | null;
  freshness: number | null;
};

export type ComparabilityFingerprint = {
  methodologyId: typeof SCORE_V2_METHODOLOGY_ID;
  methodologyVersion: typeof SCORE_V2_METHODOLOGY_VERSION;
  methodologyRevision: typeof SCORE_V2_METHODOLOGY_REVISION;
  scoreType: ScoreV2ScoreType | null;
  profileId: ScoreV2ProfileId | null;
  historicalDepth: ScoreV2HistoricalDepth | null;
  rankingUniverse: string | null;
  identityAuthority: ColourIdentityAuthority;
  scope: ScoreV2Scope;
  interpretation: "ranked_commercial_signal" | "offer_and_purchasability" | "none";
  canonical: string;
};

export type ProfileSwitchReading = {
  switched: boolean;
  previousProfileId: ScoreV2ProfileId | null;
  currentProfileId: ScoreV2ProfileId | null;
  cssDeltaWithheld: boolean;
};

export type PublishedScoreV2 = {
  scoreType: ScoreV2ScoreType;
  methodologyId: typeof SCORE_V2_METHODOLOGY_ID;
  methodologyVersion: typeof SCORE_V2_METHODOLOGY_VERSION;
  methodologyRevision: typeof SCORE_V2_METHODOLOGY_REVISION;
  profileId: ScoreV2ProfileId;
  interpretation: "ranked_commercial_signal" | "offer_and_purchasability";
  customerLabel: "Commercial Signal Score" | "Offer and Purchasability Score";
  rawScore: number;
  displayedScore: number;
  scale: 100;
  band: RankedScoreBand | OfferScoreBand;
  weightsAreUnvalidatedHeuristics: true;
  representsVerifiedSalesVolume: false;
  representsStatisticalConfidence: false;
};

export type ScoreV2EvaluationResult = {
  published: PublishedScoreV2 | null;
  withheld: boolean;
  withholdingReasons: ScoreV2WithholdingReason[];
  selectedProfileId: ScoreV2ProfileId | null;
  familyEligibility: {
    A01: FamilyEligibility;
    B01: FamilyEligibility;
    C08: FamilyEligibility;
    C04: FamilyEligibility;
    B02B03: FamilyEligibility;
    A02: FamilyEligibility;
    persistence: FamilyEligibility;
  };
  familyScores: {
    S_A: number | null;
    S_B: number | null;
    S_C: number | null;
    S_D: null;
  };
  unroundedFamilyScores: {
    S_A: number | null;
    S_B_snapshot: number | null;
    S_B: number | null;
    S_C_snapshot: number | null;
    S_C: number | null;
  };
  components: ScoreComponent[];
  qualifiers: ScoreV2Qualifier[];
  descriptiveAvailabilityTransitions: DescriptiveAvailabilityTransition[];
  evidenceQuality: EvidenceQualityReading;
  currentFreshness: CurrentFreshnessReading;
  historicalDepth: ScoreV2HistoricalDepth | "none";
  signalDepths: SignalHistoricalDepth[];
  fingerprint: ComparabilityFingerprint;
  profileSwitch: ProfileSwitchReading;
  v1ColourCount: number | null;
};

export type ScoreV2ComparisonResult = {
  comparable: boolean;
  reasons: string[];
};
