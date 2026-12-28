/**
 * Deterministic Score V2 evaluation.
 * Historical readings use an explicit assessment cutoff.
 * Current freshness uses an explicit evaluation timestamp.
 * No database, network, or implicit system time.
 */

import {
  PERSISTENCE_PRECEDENCE,
  SCORE_V2_PROFILE_CATALOGUE,
  SNAPSHOT_PRECEDENCE,
  TWO_CYCLE_PRECEDENCE,
  assertCatalogueIntegrity,
  type ProfileDefinition,
} from "@/services/monitor/scoreV2/methodology";
import {
  assortmentScore,
  availabilityEvolutionScore,
  freshnessFactor,
  halfUpDisplay,
  purchasabilityScore,
  rankingEvolutionScore,
  rankingMovement,
  rankingPersistenceScore,
  rankingScore,
  weightedRawScore,
} from "@/services/monitor/scoreV2/math";
import { elapsedDays, isOnOrBefore, parseExplicitTimestamp } from "@/services/monitor/scoreV2/time";
import {
  colourCount,
  colourSetChange,
  describeAvailabilityTransitions,
  distinctExactIdentities,
  eligibility,
  evaluateAssortmentQualifier,
  evaluateAssortmentSnapshot,
  evaluateAvailabilityEvolution,
  evaluateAvailabilitySnapshot,
  evaluateRankingMovement,
  evaluateRankingSnapshot,
  intersectionPurchasability,
  rankingUniverseKey,
  snapshotPurchasability,
} from "@/services/monitor/scoreV2/eligibility";
import {
  buildEvidenceQuality,
  latestAcquiredAt,
  profileCompleteness,
} from "@/services/monitor/scoreV2/evidenceQuality";
import type {
  ComparabilityFingerprint,
  CurrentFreshnessReading,
  CycleObservation,
  FamilyEligibility,
  OfferScoreBand,
  PublishedScoreV2,
  RankedScoreBand,
  ScoreComponent,
  ScoreV2EvaluationInput,
  ScoreV2EvaluationResult,
  ScoreV2HistoricalDepth,
  ScoreV2ProfileId,
  ScoreV2Qualifier,
  ScoreV2WithholdingReason,
  SignalHistoricalDepth,
} from "@/services/monitor/scoreV2/types";
import {
  SCORE_V2_METHODOLOGY_ID,
  SCORE_V2_METHODOLOGY_REVISION,
  SCORE_V2_METHODOLOGY_VERSION,
} from "@/services/monitor/scoreV2/types";

assertCatalogueIntegrity();

function uniqueReasons(reasons: ScoreV2WithholdingReason[]): ScoreV2WithholdingReason[] {
  return [...new Set(reasons)];
}

function sortCycles(cycles: readonly CycleObservation[]): CycleObservation[] {
  return [...cycles].sort((left, right) => {
    const leftMs = parseExplicitTimestamp(left.acquiredAt) ?? 0;
    const rightMs = parseExplicitTimestamp(right.acquiredAt) ?? 0;
    if (leftMs !== rightMs) return leftMs - rightMs;
    return left.cycleId.localeCompare(right.cycleId);
  });
}

function includedCycles(
  cycles: readonly CycleObservation[],
  cutoffMs: number,
): { included: CycleObservation[]; afterCutoff: boolean; invalid: boolean } {
  const included: CycleObservation[] = [];
  let afterCutoff = false;
  let invalid = false;
  for (const cycle of cycles) {
    const acquiredMs = parseExplicitTimestamp(cycle.acquiredAt);
    if (acquiredMs == null) {
      invalid = true;
      continue;
    }
    if (!isOnOrBefore(acquiredMs, cutoffMs)) {
      afterCutoff = true;
      continue;
    }
    included.push(cycle);
  }
  return { included: sortCycles(included), afterCutoff, invalid };
}

function comparableObservedCycles(cycles: readonly CycleObservation[]): CycleObservation[] {
  return cycles.filter((cycle) => cycle.coverage === "complete" && cycle.origin === "observed");
}

function rankedBand(score: number): RankedScoreBand {
  if (score >= 80) return "Pronounced";
  if (score >= 60) return "Strong";
  if (score >= 40) return "Moderate";
  return "Limited commercial signal";
}

function offerBand(score: number): OfferScoreBand {
  if (score >= 80) return "Full";
  if (score >= 60) return "Broad";
  if (score >= 40) return "Moderate";
  return "Limited offer/purchasability";
}

function signalDepth(
  signalId: SignalHistoricalDepth["signalId"],
  stamps: string[],
): SignalHistoricalDepth {
  const unique = [...new Set(stamps)].sort();
  const comparableCycleCount = unique.length;
  const depth: SignalHistoricalDepth["depth"] =
    comparableCycleCount >= 3 ? "three-cycle" : comparableCycleCount === 2 ? "two-cycle" : comparableCycleCount === 1 ? "snapshot" : "none";
  const first = unique[0] ?? null;
  const latest = unique[unique.length - 1] ?? null;
  const firstMs = parseExplicitTimestamp(first);
  const latestMs = parseExplicitTimestamp(latest);
  return {
    signalId,
    depth,
    firstComparableAcquiredAt: first,
    latestComparableAcquiredAt: latest,
    elapsedDays: firstMs != null && latestMs != null ? elapsedDays(latestMs, firstMs) : null,
    cycleCount: stamps.length,
    comparableCycleCount,
  };
}

function profileEligible(
  profile: ProfileDefinition,
  state: {
    A01: FamilyEligibility;
    B01: FamilyEligibility;
    C08: FamilyEligibility;
    C04: FamilyEligibility;
    B02B03: FamilyEligibility;
    A02: FamilyEligibility;
    persistence: FamilyEligibility;
  },
): boolean {
  if (profile.requiredFamilies.includes("A") && !state.A01.eligible) return false;
  if (profile.requiredFamilies.includes("B") && !state.B01.eligible) return false;
  if (profile.requiredFamilies.includes("C") && !state.C08.eligible) return false;
  if (profile.requiresRanking && !state.C08.eligible) return false;
  if (!profile.requiresRanking && state.C08.eligible) return false;
  if (profile.id === "CSS-SNAP-MA-v1" && state.A01.eligible) return false;
  if (profile.id === "CSS-EVOL-MA-v1" && state.A01.eligible) return false;
  if (profile.requiresRankMovement && !state.C04.eligible) return false;
  if (profile.requiresAvailabilityEvolution && !state.B02B03.eligible) return false;
  if (profile.requiresAssortmentQualifier && !state.A02.eligible) return false;
  if (profile.requiresPersistence && !state.persistence.eligible) return false;
  return true;
}

function selectProfile(state: {
  A01: FamilyEligibility;
  B01: FamilyEligibility;
  C08: FamilyEligibility;
  C04: FamilyEligibility;
  B02B03: FamilyEligibility;
  A02: FamilyEligibility;
  persistence: FamilyEligibility;
  comparableCycleCount: number;
}): ScoreV2ProfileId | null {
  if (state.comparableCycleCount >= 3) {
    for (const id of PERSISTENCE_PRECEDENCE) {
      if (profileEligible(SCORE_V2_PROFILE_CATALOGUE[id], state)) return id;
    }
  }
  if (state.comparableCycleCount >= 2) {
    for (const id of TWO_CYCLE_PRECEDENCE) {
      if (profileEligible(SCORE_V2_PROFILE_CATALOGUE[id], state)) return id;
    }
  }
  for (const id of SNAPSHOT_PRECEDENCE) {
    if (profileEligible(SCORE_V2_PROFILE_CATALOGUE[id], state)) return id;
  }
  return null;
}

function emptyResult(
  input: ScoreV2EvaluationInput,
  reasons: ScoreV2WithholdingReason[],
): ScoreV2EvaluationResult {
  const fingerprint: ComparabilityFingerprint = {
    methodologyId: SCORE_V2_METHODOLOGY_ID,
    methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
    methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
    scoreType: null,
    profileId: null,
    historicalDepth: null,
    rankingUniverse: null,
    identityAuthority: "unknown",
    scope: input.scope,
    interpretation: "none",
    canonical: [
      SCORE_V2_METHODOLOGY_ID,
      String(SCORE_V2_METHODOLOGY_VERSION),
      "none",
      "none",
      "none",
      input.scope,
    ].join("|"),
  };
  return {
    published: null,
    withheld: true,
    withholdingReasons: uniqueReasons(reasons),
    selectedProfileId: null,
    familyEligibility: {
      A01: eligibility(false, reasons),
      B01: eligibility(false, reasons),
      C08: eligibility(false, reasons),
      C04: eligibility(false, reasons),
      B02B03: eligibility(false, reasons),
      A02: eligibility(false, reasons),
      persistence: eligibility(false, reasons),
    },
    familyScores: { S_A: null, S_B: null, S_C: null, S_D: null },
    unroundedFamilyScores: {
      S_A: null,
      S_B_snapshot: null,
      S_B: null,
      S_C_snapshot: null,
      S_C: null,
    },
    components: [],
    qualifiers: [],
    descriptiveAvailabilityTransitions: [],
    evidenceQuality: {
      assessmentCutoff: input.assessmentCutoff,
      assessmentTimestamp: null,
      profile: null,
      profileBand: null,
      coverage: 0,
      factors: null,
      eligibleCoverageMembers: [],
      ineligibleCoverageMembers: ["A01", "B01", "C08", "D01"],
      selectedProfileId: null,
    },
    currentFreshness: {
      evaluationTimestamp: input.evaluationTimestamp,
      latestAcquiredAt: null,
      ageDays: null,
      freshness: null,
    },
    historicalDepth: "none",
    signalDepths: [],
    fingerprint,
    profileSwitch: {
      switched: false,
      previousProfileId: input.previousReading?.profileId ?? null,
      currentProfileId: null,
      cssDeltaWithheld: false,
    },
    v1ColourCount: null,
  };
}

export function evaluateScoreV2(input: ScoreV2EvaluationInput): ScoreV2EvaluationResult {
  const cutoffMs = parseExplicitTimestamp(input.assessmentCutoff);
  const evaluationMs = parseExplicitTimestamp(input.evaluationTimestamp);
  const gateReasons: ScoreV2WithholdingReason[] = [];
  if (cutoffMs == null) gateReasons.push(input.assessmentCutoff ? "INVALID_TIMESTAMP" : "ASSESSMENT_CUTOFF_REQUIRED");
  if (evaluationMs == null) {
    gateReasons.push(input.evaluationTimestamp ? "INVALID_TIMESTAMP" : "EVALUATION_TIMESTAMP_REQUIRED");
  }
  if (input.scope === "public" && input.organizationId) gateReasons.push("PUBLIC_PRIVATE_SCOPE_INVALID");
  if (input.scope === "private" && !input.organizationId) gateReasons.push("PUBLIC_PRIVATE_SCOPE_INVALID");
  if (cutoffMs != null && evaluationMs != null && evaluationMs < cutoffMs) {
    gateReasons.push("EVALUATION_BEFORE_ASSESSMENT");
  }
  if (gateReasons.length > 0 || cutoffMs == null || evaluationMs == null) {
    return emptyResult(input, gateReasons);
  }

  const filtered = includedCycles(input.cycles, cutoffMs);
  if (filtered.invalid) return emptyResult(input, ["INVALID_TIMESTAMP"]);
  const cycles = filtered.included;
  if (cycles.length === 0) {
    return emptyResult(
      input,
      filtered.afterCutoff ? ["OBSERVATION_AFTER_ASSESSMENT_CUTOFF"] : ["NO_ELIGIBLE_PROFILE"],
    );
  }

  const current = cycles[cycles.length - 1]!;
  const prior = cycles.length >= 2 ? cycles[cycles.length - 2]! : null;
  const earlier = cycles.length >= 3 ? cycles[cycles.length - 3]! : null;
  const observedComparable = comparableObservedCycles(cycles);

  const A01 = input.lifecycleAbsence
    ? eligibility(false, ["LIFECYCLE_ABSENCE"])
    : evaluateAssortmentSnapshot(current);
  const B01 = input.lifecycleAbsence
    ? eligibility(false, ["LIFECYCLE_ABSENCE"])
    : evaluateAvailabilitySnapshot(current);
  const C08 = input.lifecycleAbsence
    ? eligibility(false, ["LIFECYCLE_ABSENCE"])
    : evaluateRankingSnapshot(current);
  const C04 = evaluateRankingMovement(prior, current);
  const B02B03 = evaluateAvailabilityEvolution(prior, current);
  const A02 = evaluateAssortmentQualifier(prior, current);

  const threeCycleAvailability =
    earlier && prior
      ? evaluateAvailabilityEvolution(earlier, prior).eligible && B02B03.eligible
      : false;
  const threeCycleRanking =
    earlier && prior ? evaluateRankingMovement(earlier, prior).eligible && C04.eligible : false;
  const persistenceEligible =
    observedComparable.length >= 3 &&
    threeCycleAvailability &&
    (!C08.eligible || threeCycleRanking);
  const persistence = eligibility(
    persistenceEligible,
    persistenceEligible ? [] : ["PERSISTENCE_SERIES_INCOMPLETE"],
  );

  const d01Eligible = Boolean(
    current.price?.sellingPriceObserved &&
      current.price.origin === "observed" &&
      current.coverage === "complete",
  );

  const familyState = { A01, B01, C08, C04, B02B03, A02, persistence, comparableCycleCount: observedComparable.length };
  let selectedProfileId = input.lifecycleAbsence ? null : selectProfile(familyState);

  const n = colourCount(current.colour);
  const S_A = A01.eligible && n != null ? assortmentScore(n) : null;
  const snapshotB = B01.eligible && current.availability ? snapshotPurchasability(current.availability) : null;
  const S_B_snapshot = snapshotB ? purchasabilityScore(snapshotB.availableCount, snapshotB.denominator) : null;
  const S_C_snapshot =
    C08.eligible && current.ranking?.position != null && current.ranking.denominator != null
      ? rankingScore(current.ranking.position, current.ranking.denominator)
      : null;

  let S_B = S_B_snapshot;
  let S_C = S_C_snapshot;
  const qualifiers: ScoreV2Qualifier[] = [];
  if (input.l03Present) qualifiers.push("L03_ANALYSIS_ONLY");
  if (current.colour?.authority === "source_provided_colour_name" && A01.eligible) {
    qualifiers.push("NAME_BASED_COLOUR_IDENTITY");
  }
  if (current.ranking?.denominator === 1) qualifiers.push("SINGLE_RANKED_PRODUCT");
  if (d01Eligible) qualifiers.push("PRICING_DESCRIPTIVE_ONLY");

  const descriptiveAvailabilityTransitions = describeAvailabilityTransitions(
    prior?.availability ?? null,
    current.availability,
  );
  if (
    prior?.availability &&
    current.availability &&
    B01.eligible &&
    !B02B03.eligible &&
    B02B03.reasons.includes("AVAILABILITY_UNIVERSE_CHANGED")
  ) {
    qualifiers.push("DESCRIPTIVE_VARIANT_UNIVERSE_CHANGE");
  }

  if (A02.eligible && prior?.colour && current.colour) {
    const change = colourSetChange(prior.colour, current.colour);
    if (change.added.length > 0 && change.removed.length === 0) qualifiers.push("ASSORTMENT_EXPANSION");
    else if (change.removed.length > 0 && change.added.length === 0) qualifiers.push("ASSORTMENT_CONTRACTION");
    else if (change.added.length > 0 && change.removed.length > 0) qualifiers.push("ASSORTMENT_CHURN");
  }

  if (selectedProfileId) {
    const profile = SCORE_V2_PROFILE_CATALOGUE[selectedProfileId];
    if (profile.requiresAvailabilityEvolution && prior?.availability && current.availability && S_B_snapshot != null) {
      const movement = intersectionPurchasability(prior.availability, current.availability);
      if (movement) {
        S_B = availabilityEvolutionScore(S_B_snapshot, movement.deltaP);
        if (movement.mixedChurn) qualifiers.push("AVAILABILITY_CHURN");
      }
    }
    if (profile.requiresRankMovement && prior?.ranking && current.ranking && S_C_snapshot != null) {
      const move = rankingMovement(prior.ranking.position!, current.ranking.position!, current.ranking.denominator!);
      S_C = rankingEvolutionScore(S_C_snapshot, move);
      if (move < 0) qualifiers.push("RANK_DETERIORATION");
    }
    if (profile.requiresPersistence && S_C != null && earlier?.ranking && prior?.ranking && current.ranking) {
      const topQuartileHeld = [earlier, prior, current].every((cycle) => {
        if (cycle.ranking?.position == null || cycle.ranking.denominator == null) return false;
        return rankingScore(cycle.ranking.position, cycle.ranking.denominator) >= 0.75;
      });
      S_C = rankingPersistenceScore(S_C, topQuartileHeld);
    }
    if (
      profile.requiresPersistence &&
      earlier?.availability &&
      prior?.availability &&
      current.availability &&
      snapshotPurchasability(earlier.availability).ratio === 0 &&
      snapshotPurchasability(prior.availability).ratio === 0 &&
      snapshotPurchasability(current.availability).ratio === 0
    ) {
      S_B = 0;
      qualifiers.push("PERSISTENT_UNPURCHASABLE");
    }
  }

  if (S_C != null && S_B != null && S_C >= 0.75 && S_B <= 0.5) {
    qualifiers.push("STRONG_RANK_LOW_PURCHASABILITY");
  }
  if (S_A != null && S_C != null && S_A >= 0.8 && S_C <= 0.25) {
    qualifiers.push("BROAD_ASSORTMENT_WEAK_RANK");
  }

  const identityAuthority =
    current.colour?.authority ??
    (C08.eligible || B01.eligible ? "source_color_or_variant_id" : "unknown");
  const assessmentTimestamp = latestAcquiredAt(cycles);
  const latestMs = parseExplicitTimestamp(assessmentTimestamp);
  const currentFreshness: CurrentFreshnessReading = {
    evaluationTimestamp: input.evaluationTimestamp,
    latestAcquiredAt: assessmentTimestamp,
    ageDays: latestMs != null ? Math.max(0, elapsedDays(evaluationMs, latestMs)) : null,
    freshness:
      latestMs != null ? freshnessFactor(Math.max(0, elapsedDays(evaluationMs, latestMs))) : null,
  };

  const selectedProfile = selectedProfileId ? SCORE_V2_PROFILE_CATALOGUE[selectedProfileId] : null;
  const completeness = profileCompleteness({
    profile: selectedProfile,
    A01: A01.eligible,
    B01: B01.eligible,
    C08: C08.eligible,
    C04: C04.eligible,
    B02B03: B02B03.eligible,
    A02: A02.eligible,
    persistence: persistence.eligible,
  });
  const origins = [
    current.colour?.origin,
    current.availability?.origin,
    current.ranking?.origin,
    current.price?.origin,
  ].filter((origin): origin is NonNullable<typeof origin> => origin != null);
  const scoringConflict = Boolean(
    current.colour?.conflict || current.availability?.variants.some((variant) => variant.state === "CONFLICTING"),
  );
  const evidenceQuality = buildEvidenceQuality({
    assessmentCutoff: input.assessmentCutoff,
    assessmentTimestamp,
    assessmentTimestampMs: cutoffMs,
    latestAcquiredAtMs: latestMs,
    identityAuthority,
    completeness,
    origins,
    scoringConflict,
    displayResidualConflict: false,
    depth: selectedProfile?.depth ?? (observedComparable.length >= 1 ? "snapshot" : "none"),
    requiredComparisonFailed: false,
    selectedProfileId,
    coverageEligible: {
      A01: A01.eligible,
      B01: B01.eligible,
      C08: C08.eligible,
      D01: d01Eligible,
    },
  });

  const withholdingReasons: ScoreV2WithholdingReason[] = [];
  if (input.lifecycleAbsence) withholdingReasons.push("LIFECYCLE_ABSENCE");
  if (evidenceQuality.factors?.identity === 0) withholdingReasons.push("IDENTITY_AUTHORITY_UNKNOWN");
  if (evidenceQuality.profileBand === "Insufficient") withholdingReasons.push("EQ_PROFILE_INSUFFICIENT");
  if (!selectedProfileId) {
    withholdingReasons.push("NO_ELIGIBLE_PROFILE");
    if (A01.eligible && !B01.eligible && !C08.eligible) withholdingReasons.push("ASSORTMENT_ONLY_WITHHELD");
    if (B01.eligible && !A01.eligible && !C08.eligible) withholdingReasons.push("AVAILABILITY_ONLY_WITHHELD");
    withholdingReasons.push(...A01.reasons, ...B01.reasons, ...C08.reasons);
  }

  let published: PublishedScoreV2 | null = null;
  const components: ScoreComponent[] = [];
  if (
    selectedProfile &&
    withholdingReasons.filter((reason) =>
      ["LIFECYCLE_ABSENCE", "IDENTITY_AUTHORITY_UNKNOWN", "EQ_PROFILE_INSUFFICIENT"].includes(reason),
    ).length === 0
  ) {
    const parts: Array<{ family: "A" | "B" | "C"; kernel: string; score: number; weight: number }> = [];
    if (selectedProfile.weights.A != null && S_A != null) {
      parts.push({ family: "A", kernel: "S_A=clip((n-1)/5,0,1)", score: S_A, weight: selectedProfile.weights.A });
    }
    if (selectedProfile.weights.B != null && S_B != null) {
      parts.push({
        family: "B",
        kernel: selectedProfile.requiresAvailabilityEvolution ? "S_B_evol" : "S_B=A/N",
        score: S_B,
        weight: selectedProfile.weights.B,
      });
    }
    if (selectedProfile.weights.C != null && S_C != null) {
      parts.push({
        family: "C",
        kernel: selectedProfile.requiresPersistence
          ? "S_C_pers"
          : selectedProfile.requiresRankMovement
            ? "S_C_evol"
            : "S_C=(d-p)/(d-1)",
        score: S_C,
        weight: selectedProfile.weights.C,
      });
    }
    if (parts.length === selectedProfile.requiredFamilies.length) {
      const rawScore = weightedRawScore(parts.map((part) => ({ weight: part.weight, score: part.score })));
      const displayedScore = halfUpDisplay(rawScore);
      for (const part of parts) {
        components.push({
          family: part.family,
          kernel: part.kernel,
          unrounded: part.score,
          weight: part.weight,
          contribution: part.weight * part.score,
        });
      }
      published = {
        scoreType: selectedProfile.scoreType,
        methodologyId: SCORE_V2_METHODOLOGY_ID,
        methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
        methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
        profileId: selectedProfile.id,
        interpretation: selectedProfile.interpretation,
        customerLabel: selectedProfile.customerLabel,
        rawScore,
        displayedScore,
        scale: 100,
        band:
          selectedProfile.interpretation === "offer_and_purchasability"
            ? offerBand(displayedScore)
            : rankedBand(displayedScore),
        weightsAreUnvalidatedHeuristics: true,
        representsVerifiedSalesVolume: false,
        representsStatisticalConfidence: false,
      };
    } else {
      selectedProfileId = null;
      withholdingReasons.push("PROFILE_MINIMUM_FAILED");
    }
  }

  const previous = input.previousReading ?? null;
  const switched = Boolean(previous && published && previous.profileId !== published.profileId);
  if (switched) qualifiers.push("PROFILE_SWITCH");

  const rankingUniverse =
    C08.eligible && current.ranking ? rankingUniverseKey(current.ranking) : null;
  const fingerprint: ComparabilityFingerprint = {
    methodologyId: SCORE_V2_METHODOLOGY_ID,
    methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
    methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
    scoreType: published?.scoreType ?? null,
    profileId: published?.profileId ?? null,
    historicalDepth: published ? selectedProfile?.depth ?? null : null,
    rankingUniverse,
    identityAuthority,
    scope: input.scope,
    interpretation: published?.interpretation ?? "none",
    canonical: [
      SCORE_V2_METHODOLOGY_ID,
      String(SCORE_V2_METHODOLOGY_VERSION),
      published?.scoreType ?? "none",
      published?.profileId ?? "none",
      published ? selectedProfile?.depth ?? "none" : "none",
      rankingUniverse ?? "none",
      current.colour?.authority ?? "unknown",
      input.scope,
      published?.interpretation ?? "none",
    ].join("|"),
  };

  const signalDepths: SignalHistoricalDepth[] = [
    signalDepth(
      "A01",
      observedComparable.filter((cycle) => evaluateAssortmentSnapshot(cycle).eligible).map((cycle) => cycle.acquiredAt),
    ),
    signalDepth(
      "B01",
      observedComparable.filter((cycle) => evaluateAvailabilitySnapshot(cycle).eligible).map((cycle) => cycle.acquiredAt),
    ),
    signalDepth(
      "C08",
      observedComparable.filter((cycle) => evaluateRankingSnapshot(cycle).eligible).map((cycle) => cycle.acquiredAt),
    ),
    signalDepth(
      "D01",
      observedComparable
        .filter((cycle) => cycle.price?.sellingPriceObserved && cycle.price.origin === "observed")
        .map((cycle) => cycle.acquiredAt),
    ),
    signalDepth(
      "A02",
      A02.eligible && prior ? [prior.acquiredAt, current.acquiredAt] : [],
    ),
    signalDepth(
      "C04",
      C04.eligible && prior ? [prior.acquiredAt, current.acquiredAt] : [],
    ),
    signalDepth(
      "B02",
      B02B03.eligible && prior ? [prior.acquiredAt, current.acquiredAt] : [],
    ),
  ];

  return {
    published,
    withheld: published == null,
    withholdingReasons: published ? [] : uniqueReasons(withholdingReasons),
    selectedProfileId: published?.profileId ?? selectedProfileId,
    familyEligibility: { A01, B01, C08, C04, B02B03, A02, persistence },
    familyScores: {
      S_A,
      S_B,
      S_C,
      S_D: null,
    },
    unroundedFamilyScores: {
      S_A,
      S_B_snapshot,
      S_B,
      S_C_snapshot,
      S_C,
    },
    components,
    qualifiers: [...new Set(qualifiers)],
    descriptiveAvailabilityTransitions,
    evidenceQuality,
    currentFreshness,
    historicalDepth: published ? selectedProfile?.depth ?? "none" : "none",
    signalDepths,
    fingerprint,
    profileSwitch: {
      switched,
      previousProfileId: previous?.profileId ?? null,
      currentProfileId: published?.profileId ?? selectedProfileId,
      cssDeltaWithheld: switched,
    },
    v1ColourCount: n != null && n >= 1 ? n : current.colour ? distinctExactIdentities(current.colour.identities).length || null : null,
  };
}
