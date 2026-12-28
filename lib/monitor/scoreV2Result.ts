/**
 * Optional customer Score V2 reading.
 * This contract is separate from the V1 Bestseller Score.
 * It does not define a global numerical ranking across incompatible profiles.
 */

import type {
  CurrentFreshnessReading,
  EvidenceQualityReading,
  FamilyEligibility,
  ScoreComponent,
  ScoreV2FamilyId,
  ScoreV2HistoricalDepth,
  ScoreV2ProfileId,
  ScoreV2Qualifier,
  ScoreV2ScoreType,
  ScoreV2WithholdingReason,
} from "@/services/monitor/scoreV2/types";

export const SCORE_V2_CUSTOMER_READ_REVISION = "M8.5A" as const;

export type CustomerScoreV2Published = {
  scoreType: ScoreV2ScoreType;
  profileId: ScoreV2ProfileId;
  interpretation: "ranked_commercial_signal" | "offer_and_purchasability";
  customerLabel: "Commercial Signal Score" | "Offer and Purchasability Score";
  rawScore: number;
  displayedScore: number;
  scale: 100;
  band: string;
};

export type CustomerScoreV2Reading = {
  interpretationRevision: typeof SCORE_V2_CUSTOMER_READ_REVISION;
  methodologyId: "COMMERCIAL_SIGNAL_SCORE";
  methodologyVersion: 1;
  methodologyRevision: "M8.3A";
  adapterRevision: "M8.4C";
  assessmentCutoff: string;
  evaluationTimestamp: string;
  familyIdentity: string;
  scope: "public" | "private";
  scoreType: ScoreV2ScoreType | null;
  profileId: ScoreV2ProfileId | null;
  interpretation: "ranked_commercial_signal" | "offer_and_purchasability" | "none";
  withheld: boolean;
  withholdingReasons: ScoreV2WithholdingReason[];
  adapterReasons: string[];
  published: CustomerScoreV2Published | null;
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
  contributingFamilies: ScoreV2FamilyId[];
  components: ScoreComponent[];
  qualifiers: ScoreV2Qualifier[];
  evidenceQuality: EvidenceQualityReading;
  coverage: {
    evidenceQualityCoverage: number;
    weeklyCyclesUsed: string[];
    v1Fallback: boolean;
    overlappingCategoryRows: number;
    excludedAfterCutoff: number;
  };
  historicalDepth: ScoreV2HistoricalDepth | "none";
  currentFreshness: CurrentFreshnessReading;
  fingerprint: string;
  v1Fallback: boolean;
  globalNumericalRanking: null;
  /**
   * Read-time B02/B03 counts from existing availability-transition detection.
   * Null when availability evolution is not qualified. Not a scoring input.
   */
  qualifiedAvailabilityMovement?: {
    lossCount: number;
    recoveryCount: number;
  } | null;
};
