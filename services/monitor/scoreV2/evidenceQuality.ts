/**
 * Evidence Quality and Coverage Evidence.
 * EQ never multiplies a commercial score. Historical freshness uses the assessment cutoff.
 */

import {
  EQ_WEIGHTS,
  IDENTITY_AUTHORITY_FACTOR,
  type ProfileDefinition,
} from "@/services/monitor/scoreV2/methodology";
import { freshnessFactor } from "@/services/monitor/scoreV2/math";
import { elapsedDays } from "@/services/monitor/scoreV2/time";
import type {
  ColourIdentityAuthority,
  CycleObservation,
  EvidenceQualityBand,
  EvidenceQualityFactors,
  EvidenceQualityReading,
  ObservationOrigin,
  ScoreV2HistoricalDepth,
  ScoreV2ProfileId,
} from "@/services/monitor/scoreV2/types";

export function evidenceQualityBand(value: number): EvidenceQualityBand {
  if (value >= 0.8) return "High";
  if (value >= 0.6) return "Medium";
  if (value >= 0.4) return "Low";
  return "Insufficient";
}

export function originFactor(origins: readonly ObservationOrigin[]): number {
  if (origins.length === 0 || origins.every((origin) => origin === "absent")) return 0.4;
  if (origins.every((origin) => origin === "observed")) return 1;
  if (origins.every((origin) => origin === "cached")) return 0.4;
  return 0.55;
}

export function conflictFactor(hasScoringConflict: boolean, hasDisplayResidual: boolean): number {
  if (hasScoringConflict) return 0;
  if (hasDisplayResidual) return 0.5;
  return 1;
}

export function comparabilityFactor(
  depth: ScoreV2HistoricalDepth | "none",
  requiredComparisonFailed: boolean,
): number {
  if (requiredComparisonFailed) return 0;
  if (depth === "two-cycle" || depth === "three-cycle") return 1;
  if (depth === "snapshot") return 0.7;
  return 0;
}

export function coverageEvidence(eligible: {
  A01: boolean;
  B01: boolean;
  C08: boolean;
  D01: boolean;
}): {
  coverage: number;
  eligibleCoverageMembers: Array<"A01" | "B01" | "C08" | "D01">;
  ineligibleCoverageMembers: Array<"A01" | "B01" | "C08" | "D01">;
} {
  const members: Array<"A01" | "B01" | "C08" | "D01"> = ["A01", "B01", "C08", "D01"];
  const eligibleCoverageMembers = members.filter((member) => eligible[member]);
  const ineligibleCoverageMembers = members.filter((member) => !eligible[member]);
  return {
    coverage: eligibleCoverageMembers.length / 4,
    eligibleCoverageMembers,
    ineligibleCoverageMembers,
  };
}

function requiredFieldCount(profile: ProfileDefinition | null): number {
  if (!profile) return 4;
  let count = profile.requiredFamilies.length;
  if (profile.requiresRankMovement) count += 1;
  if (profile.requiresAvailabilityEvolution) count += 1;
  if (profile.requiresAssortmentQualifier) count += 1;
  if (profile.requiresPersistence) count += 1;
  return count;
}

function recoveredFieldCount(input: {
  profile: ProfileDefinition | null;
  A01: boolean;
  B01: boolean;
  C08: boolean;
  C04: boolean;
  B02B03: boolean;
  A02: boolean;
  persistence: boolean;
}): number {
  const profile = input.profile;
  if (!profile) {
    return [input.A01, input.B01, input.C08].filter(Boolean).length;
  }
  let recovered = 0;
  if (profile.requiredFamilies.includes("A") && input.A01) recovered += 1;
  if (profile.requiredFamilies.includes("B") && input.B01) recovered += 1;
  if (profile.requiredFamilies.includes("C") && input.C08) recovered += 1;
  if (profile.requiresRankMovement && input.C04) recovered += 1;
  if (profile.requiresAvailabilityEvolution && input.B02B03) recovered += 1;
  if (profile.requiresAssortmentQualifier && input.A02) recovered += 1;
  if (profile.requiresPersistence && input.persistence) recovered += 1;
  return recovered;
}

export function profileCompleteness(input: {
  profile: ProfileDefinition | null;
  A01: boolean;
  B01: boolean;
  C08: boolean;
  C04: boolean;
  B02B03: boolean;
  A02: boolean;
  persistence: boolean;
}): number {
  const required = requiredFieldCount(input.profile);
  if (required === 0) return 0;
  return recoveredFieldCount(input) / required;
}

export function latestAcquiredAt(cycles: readonly CycleObservation[]): string | null {
  const stamps = cycles
    .map((cycle) => cycle.acquiredAt)
    .filter((value) => value)
    .sort();
  return stamps.length > 0 ? stamps[stamps.length - 1]! : null;
}

export function buildEvidenceQuality(input: {
  assessmentCutoff: string;
  assessmentTimestamp: string | null;
  assessmentTimestampMs: number | null;
  latestAcquiredAtMs: number | null;
  identityAuthority: ColourIdentityAuthority;
  completeness: number;
  origins: readonly ObservationOrigin[];
  scoringConflict: boolean;
  displayResidualConflict: boolean;
  depth: ScoreV2HistoricalDepth | "none";
  requiredComparisonFailed: boolean;
  selectedProfileId: ScoreV2ProfileId | null;
  coverageEligible: { A01: boolean; B01: boolean; C08: boolean; D01: boolean };
}): EvidenceQualityReading {
  const coverage = coverageEvidence(input.coverageEligible);
  if (input.assessmentTimestampMs == null || input.latestAcquiredAtMs == null) {
    return {
      assessmentCutoff: input.assessmentCutoff,
      assessmentTimestamp: input.assessmentTimestamp,
      profile: null,
      profileBand: null,
      coverage: coverage.coverage,
      factors: null,
      eligibleCoverageMembers: coverage.eligibleCoverageMembers,
      ineligibleCoverageMembers: coverage.ineligibleCoverageMembers,
      selectedProfileId: input.selectedProfileId,
    };
  }
  const ageDays = Math.max(0, elapsedDays(input.assessmentTimestampMs, input.latestAcquiredAtMs));
  const factors: EvidenceQualityFactors = {
    identity: IDENTITY_AUTHORITY_FACTOR[input.identityAuthority],
    completeness: input.completeness,
    origin: originFactor(input.origins),
    conflict: conflictFactor(input.scoringConflict, input.displayResidualConflict),
    freshnessAtAssessment: freshnessFactor(ageDays),
    comparability: comparabilityFactor(input.depth, input.requiredComparisonFailed),
  };
  const profile =
    EQ_WEIGHTS.identity * factors.identity +
    EQ_WEIGHTS.completeness * factors.completeness +
    EQ_WEIGHTS.origin * factors.origin +
    EQ_WEIGHTS.conflict * factors.conflict +
    EQ_WEIGHTS.freshness * factors.freshnessAtAssessment +
    EQ_WEIGHTS.comparability * factors.comparability;
  return {
    assessmentCutoff: input.assessmentCutoff,
    assessmentTimestamp: input.assessmentTimestamp,
    profile,
    profileBand: evidenceQualityBand(profile),
    coverage: coverage.coverage,
    factors,
    eligibleCoverageMembers: coverage.eligibleCoverageMembers,
    ineligibleCoverageMembers: coverage.ineligibleCoverageMembers,
    selectedProfileId: input.selectedProfileId,
  };
}
