/**
 * Family eligibility, colour identity, and availability universe contracts.
 * Missing evidence is withheld. Explicit negative observations remain eligible zeros.
 */

import type {
  AvailabilityEvidence,
  ColourIdentityAuthority,
  ColourIdentityEvidence,
  CycleObservation,
  DescriptiveAvailabilityTransition,
  FamilyEligibility,
  RankingEvidence,
  ScoreV2WithholdingReason,
  VariantObservation,
} from "@/services/monitor/scoreV2/types";

export function eligibility(eligible: boolean, reasons: ScoreV2WithholdingReason[] = []): FamilyEligibility {
  return { eligible, reasons: eligible ? [] : reasons };
}

export function distinctExactIdentities(identities: readonly string[]): string[] {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const raw of identities) {
    const identity = raw.trim();
    if (!identity || seen.has(identity)) continue;
    seen.add(identity);
    kept.push(identity);
  }
  return kept;
}

export function colourCount(evidence: ColourIdentityEvidence | null): number | null {
  if (!evidence || !evidence.complete || evidence.conflict) return null;
  if (evidence.authority === "unknown") return null;
  const identities = distinctExactIdentities(evidence.identities);
  return identities.length > 0 ? identities.length : 0;
}

export function evaluateAssortmentSnapshot(cycle: CycleObservation): FamilyEligibility {
  const colour = cycle.colour;
  if (!colour) return eligibility(false, ["ASSORTMENT_PARTIAL_RECOVERY"]);
  if (colour.conflict) return eligibility(false, ["IDENTITY_CONFLICT"]);
  if (colour.authority === "unknown") return eligibility(false, ["IDENTITY_AUTHORITY_UNKNOWN"]);
  if (colour.origin === "cached" || colour.origin === "mixed") return eligibility(false, ["CACHED_ORIGIN"]);
  if (cycle.coverage !== "complete") return eligibility(false, ["COVERAGE_INCOMPLETE"]);
  if (!colour.complete) return eligibility(false, ["ASSORTMENT_PARTIAL_RECOVERY"]);
  const count = colourCount(colour);
  if (count == null || count < 1) return eligibility(false, ["ASSORTMENT_EMPTY"]);
  return eligibility(true);
}

function variantMap(variants: readonly VariantObservation[]): Map<string, VariantObservation> {
  const map = new Map<string, VariantObservation>();
  for (const variant of variants) {
    const id = variant.variantId.trim();
    if (!id) continue;
    map.set(id, { variantId: id, state: variant.state });
  }
  return map;
}

export function evaluateAvailabilitySnapshot(cycle: CycleObservation): FamilyEligibility {
  const availability = cycle.availability;
  if (!availability) return eligibility(false, ["AVAILABILITY_STATE_MISSING"]);
  if (availability.origin === "cached" || availability.origin === "mixed") {
    return eligibility(false, ["CACHED_ORIGIN"]);
  }
  if (cycle.coverage !== "complete") return eligibility(false, ["COVERAGE_INCOMPLETE"]);
  if (!availability.universeEstablished) return eligibility(false, ["AVAILABILITY_UNIVERSE_EMPTY"]);
  const variants = [...variantMap(availability.variants).values()];
  if (variants.length === 0) return eligibility(false, ["AVAILABILITY_UNIVERSE_EMPTY"]);
  if (variants.some((variant) => variant.state === "UNKNOWN")) {
    return eligibility(false, ["AVAILABILITY_UNKNOWN"]);
  }
  if (variants.some((variant) => variant.state === "CONFLICTING")) {
    return eligibility(false, ["AVAILABILITY_CONFLICTING"]);
  }
  if (variants.some((variant) => variant.state !== "AVAILABLE" && variant.state !== "UNAVAILABLE")) {
    return eligibility(false, ["AVAILABILITY_STATE_MISSING"]);
  }
  return eligibility(true);
}

export function snapshotPurchasability(availability: AvailabilityEvidence): {
  availableCount: number;
  denominator: number;
  ratio: number;
} {
  const variants = [...variantMap(availability.variants).values()];
  const availableCount = variants.filter((variant) => variant.state === "AVAILABLE").length;
  return {
    availableCount,
    denominator: variants.length,
    ratio: availableCount / variants.length,
  };
}

export function identicalVariantSets(
  prior: AvailabilityEvidence,
  current: AvailabilityEvidence,
): boolean {
  const priorIds = [...variantMap(prior.variants).keys()].sort();
  const currentIds = [...variantMap(current.variants).keys()].sort();
  if (priorIds.length !== currentIds.length) return false;
  return priorIds.every((id, index) => id === currentIds[index]);
}

export function evaluateAvailabilityEvolution(
  priorCycle: CycleObservation | null,
  currentCycle: CycleObservation,
): FamilyEligibility {
  const current = evaluateAvailabilitySnapshot(currentCycle);
  if (!current.eligible) return current;
  if (!priorCycle) return eligibility(false, ["PERSISTENCE_SERIES_INCOMPLETE"]);
  const prior = evaluateAvailabilitySnapshot(priorCycle);
  if (!prior.eligible) return prior;
  const priorAvailability = priorCycle.availability!;
  const currentAvailability = currentCycle.availability!;
  if (!identicalVariantSets(priorAvailability, currentAvailability)) {
    return eligibility(false, ["AVAILABILITY_UNIVERSE_CHANGED"]);
  }
  const priorIds = variantMap(priorAvailability.variants);
  if (priorIds.size === 0) return eligibility(false, ["AVAILABILITY_INTERSECTION_EMPTY"]);
  return eligibility(true);
}

export function describeAvailabilityTransitions(
  prior: AvailabilityEvidence | null,
  current: AvailabilityEvidence | null,
): DescriptiveAvailabilityTransition[] {
  if (!prior || !current) return [];
  const priorMap = variantMap(prior.variants);
  const currentMap = variantMap(current.variants);
  const ids = [...new Set([...priorMap.keys(), ...currentMap.keys()])].sort();
  return ids.map((variantId) => {
    const priorState = priorMap.get(variantId)?.state ?? null;
    const currentState = currentMap.get(variantId)?.state ?? null;
    if (priorState == null) {
      return { variantId, priorState, currentState, kind: "entered" as const };
    }
    if (currentState == null) {
      return { variantId, priorState, currentState, kind: "exited" as const };
    }
    const explicit = (state: string) => state === "AVAILABLE" || state === "UNAVAILABLE";
    if (!explicit(priorState) || !explicit(currentState)) {
      return { variantId, priorState, currentState, kind: "incomparable" as const };
    }
    if (priorState === "AVAILABLE" && currentState === "UNAVAILABLE") {
      return { variantId, priorState, currentState, kind: "loss" as const };
    }
    if (priorState === "UNAVAILABLE" && currentState === "AVAILABLE") {
      return { variantId, priorState, currentState, kind: "recovery" as const };
    }
    return { variantId, priorState, currentState, kind: "unchanged" as const };
  });
}

export function intersectionPurchasability(
  prior: AvailabilityEvidence,
  current: AvailabilityEvidence,
): { priorRatio: number; currentRatio: number; deltaP: number; mixedChurn: boolean } | null {
  const priorMap = variantMap(prior.variants);
  const currentMap = variantMap(current.variants);
  const intersection = [...priorMap.keys()].filter((id) => currentMap.has(id));
  if (intersection.length === 0) return null;
  const explicit = (state: string | undefined) => state === "AVAILABLE" || state === "UNAVAILABLE";
  if (intersection.some((id) => !explicit(priorMap.get(id)?.state) || !explicit(currentMap.get(id)?.state))) {
    return null;
  }
  const priorAvailable = intersection.filter((id) => priorMap.get(id)?.state === "AVAILABLE").length;
  const currentAvailable = intersection.filter((id) => currentMap.get(id)?.state === "AVAILABLE").length;
  const priorRatio = priorAvailable / intersection.length;
  const currentRatio = currentAvailable / intersection.length;
  const losses = intersection.filter(
    (id) => priorMap.get(id)?.state === "AVAILABLE" && currentMap.get(id)?.state === "UNAVAILABLE",
  ).length;
  const recoveries = intersection.filter(
    (id) => priorMap.get(id)?.state === "UNAVAILABLE" && currentMap.get(id)?.state === "AVAILABLE",
  ).length;
  return {
    priorRatio,
    currentRatio,
    deltaP: currentRatio - priorRatio,
    mixedChurn: losses > 0 && recoveries > 0 && priorRatio === currentRatio,
  };
}

function rankingReasons(ranking: RankingEvidence | null, coverage: CycleObservation["coverage"]): ScoreV2WithholdingReason[] {
  if (coverage !== "complete") return ["COVERAGE_INCOMPLETE"];
  if (!ranking) return ["RANKING_INCOMPLETE"];
  if (ranking.origin === "cached" || ranking.origin === "mixed") return ["CACHED_ORIGIN"];
  if (ranking.support === "unsupported") return ["RANKING_UNSUPPORTED"];
  if (ranking.support === "not_provided") return ["RANKING_NOT_PROVIDED"];
  if (ranking.support === "unverified") return ["RANKING_UNVERIFIED"];
  if (ranking.support === "incomplete" || !ranking.pagesComplete) return ["RANKING_INCOMPLETE"];
  if (ranking.granularity === "color_card" || ranking.uniqueFamilyRank === false) {
    return ["RANKING_COLOUR_CARD_ONLY"];
  }
  if (ranking.denominator == null || ranking.position == null) return ["RANKING_INCOMPLETE"];
  if (!Number.isInteger(ranking.denominator) || !Number.isInteger(ranking.position)) {
    return ["RANKING_POSITION_INVALID"];
  }
  if (ranking.denominator < 2) return ["RANKING_SINGLE_PRODUCT_UNIVERSE"];
  if (ranking.position < 1 || ranking.position > ranking.denominator) return ["RANKING_POSITION_INVALID"];
  if (!ranking.categoryIdentity || !ranking.rankingRule) return ["RANKING_INCOMPLETE"];
  return [];
}

export function evaluateRankingSnapshot(cycle: CycleObservation): FamilyEligibility {
  const reasons = rankingReasons(cycle.ranking, cycle.coverage);
  return eligibility(reasons.length === 0, reasons);
}

export function rankingUniverseKey(ranking: RankingEvidence): string {
  return [
    ranking.categoryIdentity ?? "",
    ranking.rankingRule ?? "",
    ranking.granularity ?? "",
    ranking.uniqueFamilyRank ? "unique" : "colour-card",
    String(ranking.denominator ?? ""),
  ].join("|");
}

export function evaluateRankingMovement(
  priorCycle: CycleObservation | null,
  currentCycle: CycleObservation,
): FamilyEligibility {
  const current = evaluateRankingSnapshot(currentCycle);
  if (!current.eligible) return current;
  if (!priorCycle) return eligibility(false, ["RANKING_MOVEMENT_INCOMPARABLE"]);
  const prior = evaluateRankingSnapshot(priorCycle);
  if (!prior.eligible) return prior;
  const priorRanking = priorCycle.ranking!;
  const currentRanking = currentCycle.ranking!;
  if (priorRanking.denominator !== currentRanking.denominator) {
    return eligibility(false, ["RANKING_DENOMINATOR_CHANGED"]);
  }
  if (
    priorRanking.granularity !== currentRanking.granularity ||
    priorRanking.uniqueFamilyRank !== currentRanking.uniqueFamilyRank ||
    priorRanking.rankingRule !== currentRanking.rankingRule ||
    priorRanking.categoryIdentity !== currentRanking.categoryIdentity
  ) {
    return eligibility(false, ["RANKING_MOVEMENT_INCOMPARABLE"]);
  }
  return eligibility(true);
}

export function evaluateAssortmentQualifier(
  priorCycle: CycleObservation | null,
  currentCycle: CycleObservation,
): FamilyEligibility {
  const current = evaluateAssortmentSnapshot(currentCycle);
  if (!current.eligible) return current;
  if (!priorCycle) return eligibility(false, ["COLOUR_SET_INCOMPARABLE"]);
  const prior = evaluateAssortmentSnapshot(priorCycle);
  if (!prior.eligible) return prior;
  const currentAuthority = currentCycle.colour!.authority;
  const priorAuthority = priorCycle.colour!.authority;
  if (currentAuthority !== priorAuthority) return eligibility(false, ["COLOUR_SET_INCOMPARABLE"]);
  if (currentAuthority === "source_provided_colour_name") {
    return eligibility(false, ["COLOUR_NAME_LONGITUDINAL_EXPANSION_NOT_INFERRED"]);
  }
  if (currentAuthority === "unknown") return eligibility(false, ["IDENTITY_AUTHORITY_UNKNOWN"]);
  return eligibility(true);
}

export function colourSetChange(
  prior: ColourIdentityEvidence,
  current: ColourIdentityEvidence,
): { added: string[]; removed: string[] } {
  const priorSet = new Set(distinctExactIdentities(prior.identities));
  const currentSet = new Set(distinctExactIdentities(current.identities));
  return {
    added: [...currentSet].filter((id) => !priorSet.has(id)).sort(),
    removed: [...priorSet].filter((id) => !currentSet.has(id)).sort(),
  };
}

export function weakestIdentityAuthority(
  authorities: readonly ColourIdentityAuthority[],
): ColourIdentityAuthority {
  const order: ColourIdentityAuthority[] = [
    "unknown",
    "source_provided_colour_name",
    "mands_colourway",
    "source_color_or_variant_id",
  ];
  let weakest: ColourIdentityAuthority = "source_color_or_variant_id";
  for (const authority of authorities) {
    if (order.indexOf(authority) < order.indexOf(weakest)) weakest = authority;
  }
  return authorities.length === 0 ? "unknown" : weakest;
}
