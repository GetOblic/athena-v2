/**
 * Synthetic Score V2 fixtures.
 * Product-level numbers are synthetic and were independently recomputed before encoding.
 */

import type {
  AvailabilityEvidence,
  ColourIdentityEvidence,
  CycleObservation,
  RankingEvidence,
  ScoreV2EvaluationInput,
  VariantAvailabilityState,
} from "../../services/monitor/scoreV2/types";

export const T0 = "2026-12-07T00:00:00.000Z";
export const T1 = "2026-12-14T00:00:00.000Z";
export const T2 = "2026-12-21T00:00:00.000Z";
export const CUTOFF = T1;
export const EVAL_NOW = "2026-12-14T12:00:00.000Z";

export function colourIds(count: number, prefix = "c"): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
}

export function colourEvidence(
  identities: readonly string[],
  overrides: Partial<ColourIdentityEvidence> = {},
): ColourIdentityEvidence {
  return {
    authority: "source_color_or_variant_id",
    identities,
    complete: true,
    conflict: false,
    origin: "observed",
    acquiredAt: T1,
    ...overrides,
  };
}

export function variants(
  count: number,
  unavailable = 0,
  stateForUnknown?: VariantAvailabilityState,
): AvailabilityEvidence {
  return {
    universeEstablished: true,
    origin: "observed",
    acquiredAt: T1,
    variants: Array.from({ length: count }, (_, index) => ({
      variantId: `v${index + 1}`,
      state: stateForUnknown && index === 0 ? stateForUnknown : index < unavailable ? "UNAVAILABLE" : "AVAILABLE",
    })),
  };
}

export function ranking(
  position: number,
  denominator: number,
  overrides: Partial<RankingEvidence> = {},
): RankingEvidence {
  return {
    support: "supported",
    position,
    denominator,
    uniqueFamilyRank: true,
    granularity: "product_card",
    rankingRule: "popularity",
    categoryIdentity: "dresses",
    pagesComplete: true,
    origin: "observed",
    acquiredAt: T1,
    ...overrides,
  };
}

export function cycle(overrides: Partial<CycleObservation> & { cycleId: string; acquiredAt: string }): CycleObservation {
  return {
    coverage: "complete",
    origin: "observed",
    colour: null,
    availability: null,
    ranking: null,
    price: null,
    ...overrides,
  };
}

export function input(overrides: Partial<ScoreV2EvaluationInput> = {}): ScoreV2EvaluationInput {
  return {
    assessmentCutoff: CUTOFF,
    evaluationTimestamp: EVAL_NOW,
    scope: "public",
    organizationId: null,
    familyIdentity: "family-1",
    lifecycleAbsence: false,
    cycles: [],
    ...overrides,
  };
}

export function amaCycle(args: {
  n: number;
  position: number;
  denominator?: number;
  variantCount?: number;
  unavailable?: number;
  acquiredAt?: string;
  cycleId?: string;
}): CycleObservation {
  const acquiredAt = args.acquiredAt ?? T1;
  return cycle({
    cycleId: args.cycleId ?? "W51",
    acquiredAt,
    colour: colourEvidence(colourIds(args.n), { acquiredAt }),
    availability: { ...variants(args.variantCount ?? 8, args.unavailable ?? 0), acquiredAt },
    ranking: ranking(args.position, args.denominator ?? 80, { acquiredAt }),
    price: { sellingPriceObserved: true, origin: "observed", acquiredAt },
  });
}
