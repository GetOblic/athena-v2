/**
 * Comparability fingerprints and numerical comparison guards.
 * Ranked Commercial Signal Score and Offer and Purchasability Score are incompatible.
 */

import type {
  ComparabilityFingerprint,
  ScoreV2ComparisonResult,
  ScoreV2EvaluationResult,
} from "@/services/monitor/scoreV2/types";

export function fingerprintsEqual(left: ComparabilityFingerprint, right: ComparabilityFingerprint): boolean {
  return left.canonical === right.canonical;
}

export function compareScoreV2Readings(
  left: ScoreV2EvaluationResult,
  right: ScoreV2EvaluationResult,
): ScoreV2ComparisonResult {
  const reasons: string[] = [];
  if (!left.published || !right.published) {
    reasons.push("WITHHELD_SCORE");
  }
  if (left.fingerprint.scoreType !== right.fingerprint.scoreType) {
    reasons.push("INCOMPATIBLE_SCORE_TYPE");
  }
  if (left.fingerprint.profileId !== right.fingerprint.profileId) {
    reasons.push("INCOMPATIBLE_PROFILE");
  }
  if (left.fingerprint.historicalDepth !== right.fingerprint.historicalDepth) {
    reasons.push("INCOMPATIBLE_HISTORICAL_DEPTH");
  }
  if (left.fingerprint.interpretation !== right.fingerprint.interpretation) {
    reasons.push("INCOMPATIBLE_INTERPRETATION");
  }
  if (left.fingerprint.identityAuthority !== right.fingerprint.identityAuthority) {
    reasons.push("INCOMPATIBLE_IDENTITY_AUTHORITY");
  }
  if (left.fingerprint.scope !== right.fingerprint.scope) {
    reasons.push("PUBLIC_PRIVATE_SCOPE_INCOMPATIBLE");
  }
  if (left.fingerprint.rankingUniverse !== right.fingerprint.rankingUniverse) {
    reasons.push("INCOMPATIBLE_RANKING_UNIVERSE");
  }
  if (left.fingerprint.methodologyVersion !== right.fingerprint.methodologyVersion) {
    reasons.push("INCOMPATIBLE_METHODOLOGY");
  }
  if (left.profileSwitch.switched || right.profileSwitch.switched) {
    reasons.push("PROFILE_SWITCH");
  }
  return {
    comparable: reasons.length === 0 && fingerprintsEqual(left.fingerprint, right.fingerprint),
    reasons,
  };
}

export function numericalScoreOrder(
  left: ScoreV2EvaluationResult,
  right: ScoreV2EvaluationResult,
): { allowed: boolean; comparison: number | null; reasons: string[] } {
  const comparability = compareScoreV2Readings(left, right);
  if (!comparability.comparable || left.published == null || right.published == null) {
    return { allowed: false, comparison: null, reasons: comparability.reasons };
  }
  return {
    allowed: true,
    comparison: left.published.displayedScore - right.published.displayedScore,
    reasons: [],
  };
}
