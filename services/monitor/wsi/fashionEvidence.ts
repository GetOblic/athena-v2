/**
 * Fashion and apparel evidence meanings.
 * Entity keys use source identities. A displayed size or color label is not a variant key.
 * The variant universe is the key list the source established. Colors and sizes are not multiplied.
 */

import type { EvidenceResolution } from "@/services/monitor/wsi/evidenceResolution";
import {
  WSI_OBSERVATION_SCHEMA_VERSION,
  type EntityIdentity,
  type EvidenceObservation,
  type EvidenceProvenance,
  type ObservationTimestamps,
} from "@/services/monitor/wsi/observationContract";

export const FASHION_ENTITY_TYPES = [
  "product_family",
  "color_or_pattern",
  "size",
  "variant",
  "category",
  "collection",
  "listing_card",
] as const;

export type FashionEntityType = (typeof FASHION_ENTITY_TYPES)[number];

export const FASHION_FACT_TYPES = [
  "color_set",
  "variant_set",
  "size_range",
  "variant_availability",
  "listing_available_size_count",
  "listing_card_position",
  "collection_membership",
  "selling_price",
  "reference_price",
  "promotional_marker",
  "composition",
  "description",
  "entity_presence",
] as const;

export type FashionFactType = (typeof FASHION_FACT_TYPES)[number];

export const AVAILABILITY_STATES = [
  "AVAILABLE",
  "UNAVAILABLE",
  "UNKNOWN",
  "CONFLICTING",
  "NOT_OBSERVED",
  "NOT_APPLICABLE",
] as const;

export type AvailabilityState = (typeof AVAILABILITY_STATES)[number];

export const VARIANT_AVAILABILITY_FACT = "variant_availability" as const;
export const LISTING_AVAILABLE_SIZE_COUNT_FACT = "listing_available_size_count" as const;

const AVAILABILITY_CATEGORIES = [
  "AVAILABLE",
  "UNAVAILABLE",
  "UNKNOWN",
  "NOT_OBSERVED",
  "NOT_APPLICABLE",
] as const;

export type AvailabilityCategory = (typeof AVAILABILITY_CATEGORIES)[number];

export function fashionEntity(input: {
  entityType: Exclude<FashionEntityType, "variant">;
  registeredSourceId: string;
  localId: string;
}): EntityIdentity {
  return {
    entityType: input.entityType,
    entityKey: `${input.registeredSourceId}|${input.entityType}|${input.localId}`,
  };
}

/**
 * Variant identity is the source variant id within its family and color.
 * Displayed size and color labels are attributes and are intentionally not accepted here.
 */
export function variantEntity(input: {
  registeredSourceId: string;
  familyId: string;
  colorId: string;
  sourceVariantId: string;
}): EntityIdentity {
  if (!input.sourceVariantId.trim()) {
    throw new Error("Variant identity requires a source variant id.");
  }
  return {
    entityType: "variant",
    entityKey: [
      input.registeredSourceId,
      "variant",
      input.familyId,
      input.colorId,
      input.sourceVariantId,
    ].join("|"),
  };
}

export function sizeEntity(input: {
  registeredSourceId: string;
  familyId: string;
  colorId: string;
  sizeLabel: string;
}): EntityIdentity {
  return {
    entityType: "size",
    entityKey: `${input.registeredSourceId}|size|${input.familyId}|${input.colorId}|label:${input.sizeLabel}`,
  };
}

/**
 * Availability comes from an explicit source marker.
 * `hidden` is selection state. Passing it does not change the result.
 * An absent row is not an explicit unavailable row.
 */
export function interpretVariantAvailability(input: {
  rowPresent: boolean;
  explicitUnavailable: boolean | null;
  hidden?: boolean | null;
}): AvailabilityCategory {
  void input.hidden;
  if (!input.rowPresent) return "NOT_OBSERVED";
  if (input.explicitUnavailable === true) return "UNAVAILABLE";
  if (input.explicitUnavailable === false) return "AVAILABLE";
  return "UNKNOWN";
}

export function availabilityCategory(category: AvailabilityCategory): {
  valueType: "category";
  category: AvailabilityCategory;
} {
  return { valueType: "category", category };
}

export type AvailabilityProjection =
  | { status: "unresolved"; reason: string }
  | { status: "sequential"; reason: string }
  | { status: "availability"; value: AvailabilityState; observationIds: readonly string[] };

export function projectAvailability(resolution: EvidenceResolution): AvailabilityProjection {
  if (resolution.outcome === "UNRESOLVED") {
    return { status: "unresolved", reason: resolution.reason ?? "unresolved" };
  }
  if (resolution.outcome === "SEQUENTIAL") {
    return { status: "sequential", reason: resolution.reason ?? "distinct_observation_periods" };
  }
  if (resolution.outcome === "CONFLICTING") {
    return {
      status: "availability",
      value: "CONFLICTING",
      observationIds: resolution.observationIds,
    };
  }
  if (resolution.outcome === "NOT_OBSERVED") {
    return { status: "availability", value: "NOT_OBSERVED", observationIds: resolution.observationIds };
  }
  if (resolution.outcome === "NOT_APPLICABLE") {
    return {
      status: "availability",
      value: "NOT_APPLICABLE",
      observationIds: resolution.observationIds,
    };
  }
  if (resolution.outcome === "UNKNOWN" || resolution.value == null) {
    return { status: "availability", value: "UNKNOWN", observationIds: resolution.observationIds };
  }
  if (resolution.value.valueType !== "category") {
    throw new Error("Availability is not a generic boolean observation.");
  }
  if (!(AVAILABILITY_CATEGORIES as readonly string[]).includes(resolution.value.category)) {
    throw new Error("Availability category is not recognized.");
  }
  return {
    status: "availability",
    value: resolution.value.category as AvailabilityCategory,
    observationIds: resolution.observationIds,
  };
}

export function confirmedAvailabilityTransition(input: {
  earlier: AvailabilityState | "INCOMPARABLE";
  later: AvailabilityState | "INCOMPARABLE";
  comparable: boolean;
}): null | { kind: "AVAILABILITY_LOSS" | "AVAILABILITY_RECOVERY"; confirmed: true } {
  if (!input.comparable) return null;
  const blocked = new Set([
    "CONFLICTING",
    "UNKNOWN",
    "NOT_OBSERVED",
    "NOT_APPLICABLE",
    "INCOMPARABLE",
  ]);
  if (blocked.has(input.earlier) || blocked.has(input.later)) return null;
  if (input.earlier === "AVAILABLE" && input.later === "UNAVAILABLE") {
    return { kind: "AVAILABILITY_LOSS", confirmed: true };
  }
  if (input.earlier === "UNAVAILABLE" && input.later === "AVAILABLE") {
    return { kind: "AVAILABILITY_RECOVERY", confirmed: true };
  }
  return null;
}

/**
 * A listing count names a color, not a variant. It cannot replace variant evidence.
 */
export function retainVariantResolutionBesideAggregate(input: {
  variantResolution: EvidenceResolution;
  aggregate: EvidenceObservation;
}): EvidenceResolution {
  if (input.aggregate.fact.factType !== LISTING_AVAILABLE_SIZE_COUNT_FACT) {
    throw new Error("Expected an aggregate listing count.");
  }
  if (input.aggregate.entity.entityType === "variant") {
    throw new Error("A listing count is not a variant observation.");
  }
  return input.variantResolution;
}

export type VariantUniverse =
  | { established: true; variantKeys: readonly string[] }
  | { established: false; variantKeys: readonly [] };

export function variantUniverseFromSource(input: {
  sourceEstablishedVariantKeys: readonly string[] | null;
}): VariantUniverse {
  if (input.sourceEstablishedVariantKeys == null) {
    return { established: false, variantKeys: [] };
  }
  const variantKeys = [...input.sourceEstablishedVariantKeys];
  if (new Set(variantKeys).size !== variantKeys.length) {
    throw new Error("Established variant universe contains a duplicate key.");
  }
  return { established: true, variantKeys };
}

export type VariantSlotState = AvailabilityState;

export type VariantSlotAssessment = {
  variantKey: string;
  state: VariantSlotState;
};

export type CountRatio = {
  numerator: number;
  denominator: number;
  percent: number | null;
};

export type DescriptiveAvailabilitySummary = {
  totalKnownVariantSlots: number | null;
  observedAvailableCount: number;
  observedUnavailableCount: number;
  conflictingCount: number;
  unknownCount: number;
  notObservedCount: number;
  notApplicableCount: number;
  evidenceCoverage: {
    universeEstablished: boolean;
    assessedSlots: number;
    complete: boolean;
  };
  observedUnavailabilityRange: null | {
    minimum: CountRatio;
    maximum: CountRatio;
    label: "observed_unavailability_range";
    excludedMeanings: readonly [
      "sell_through",
      "sales_rate",
      "statistical_confidence_interval",
      "inventory_depletion_percentage",
    ];
  };
};

const RANGE_EXCLUSIONS = [
  "sell_through",
  "sales_rate",
  "statistical_confidence_interval",
  "inventory_depletion_percentage",
] as const;

function exactPercent(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  if ((numerator * 100) % denominator !== 0) return null;
  return (numerator * 100) / denominator;
}

function ratio(numerator: number, denominator: number): CountRatio {
  return {
    numerator,
    denominator,
    percent: exactPercent(numerator, denominator),
  };
}

export function summarizeEstablishedAvailability(input: {
  universe: VariantUniverse;
  assessments: readonly VariantSlotAssessment[];
}): DescriptiveAvailabilitySummary {
  const counts = {
    AVAILABLE: 0,
    UNAVAILABLE: 0,
    CONFLICTING: 0,
    UNKNOWN: 0,
    NOT_OBSERVED: 0,
    NOT_APPLICABLE: 0,
  };
  if (!input.universe.established) {
    for (const assessment of input.assessments) counts[assessment.state] += 1;
    return {
      totalKnownVariantSlots: null,
      observedAvailableCount: counts.AVAILABLE,
      observedUnavailableCount: counts.UNAVAILABLE,
      conflictingCount: counts.CONFLICTING,
      unknownCount: counts.UNKNOWN,
      notObservedCount: counts.NOT_OBSERVED,
      notApplicableCount: counts.NOT_APPLICABLE,
      evidenceCoverage: {
        universeEstablished: false,
        assessedSlots: input.assessments.length,
        complete: false,
      },
      observedUnavailabilityRange: null,
    };
  }

  const allowed = new Set(input.universe.variantKeys);
  const seen = new Set<string>();
  for (const assessment of input.assessments) {
    if (!allowed.has(assessment.variantKey)) {
      throw new Error("Assessment is outside the established variant universe.");
    }
    if (seen.has(assessment.variantKey)) {
      throw new Error("Variant slot was assessed twice.");
    }
    seen.add(assessment.variantKey);
    counts[assessment.state] += 1;
  }
  counts.NOT_OBSERVED += input.universe.variantKeys.length - seen.size;

  const applicable =
    input.universe.variantKeys.length - counts.NOT_APPLICABLE;
  const uncertain = counts.CONFLICTING + counts.UNKNOWN;
  const range =
    counts.NOT_OBSERVED > 0 || applicable <= 0
      ? null
      : {
          minimum: ratio(counts.UNAVAILABLE, applicable),
          maximum: ratio(counts.UNAVAILABLE + uncertain, applicable),
          label: "observed_unavailability_range" as const,
          excludedMeanings: RANGE_EXCLUSIONS,
        };

  return {
    totalKnownVariantSlots: input.universe.variantKeys.length,
    observedAvailableCount: counts.AVAILABLE,
    observedUnavailableCount: counts.UNAVAILABLE,
    conflictingCount: counts.CONFLICTING,
    unknownCount: counts.UNKNOWN,
    notObservedCount: counts.NOT_OBSERVED,
    notApplicableCount: counts.NOT_APPLICABLE,
    evidenceCoverage: {
      universeEstablished: true,
      assessedSlots: seen.size,
      complete: counts.NOT_OBSERVED === 0,
    },
    observedUnavailabilityRange: range,
  };
}

export function exampleEstablishedUnavailability(): DescriptiveAvailabilitySummary {
  const variantKeys = Array.from({ length: 20 }, (_, index) => `variant-${index + 1}`);
  const assessments: VariantSlotAssessment[] = variantKeys.map((variantKey, index) => ({
    variantKey,
    state: index < 13 ? "AVAILABLE" : index < 19 ? "UNAVAILABLE" : "CONFLICTING",
  }));
  return summarizeEstablishedAvailability({
    universe: variantUniverseFromSource({ sourceEstablishedVariantKeys: variantKeys }),
    assessments,
  });
}

export const MERCHANDISING_SORTS = ["DEFAULT", "POPULARITY", "NOVELTY"] as const;

export type MerchandisingSort = (typeof MERCHANDISING_SORTS)[number];

export type MerchandisingSortRef = {
  canonical: MerchandisingSort;
  sourceNativeId: string;
  sourceLabel: string | null;
};

export type ListingCoverageEvidence = {
  pagesFetched: readonly number[];
  complete: boolean;
  cardsOnFetchedPages: readonly number[];
  forwardLinkOnLastFetchedPage: boolean | null;
};

export type ListingCardObservation = {
  schemaVersion: typeof WSI_OBSERVATION_SCHEMA_VERSION;
  observationId: string;
  registeredSourceId: string;
  categoryId: string;
  requestedSort: MerchandisingSortRef;
  observedSort: MerchandisingSortRef;
  pageNumber: number;
  withinPagePosition: number;
  familyId: string;
  colorId: string;
  timestamps: ObservationTimestamps;
  coverage: ListingCoverageEvidence;
  provenance: EvidenceProvenance;
  representsUniqueFamilyRank: false;
  representsVerifiedSales: false;
  representsLaunchDate: false;
};

export type CardPositionResult =
  | { kind: "absolute_card_position"; position: number }
  | { kind: "withheld"; reason: "incomplete_coverage" };

export function absoluteCardPosition(input: {
  pageNumber: number;
  withinPagePosition: number;
  priorPageCardCounts: readonly number[] | null;
}): CardPositionResult {
  if (!Number.isInteger(input.pageNumber) || input.pageNumber < 1) {
    return { kind: "withheld", reason: "incomplete_coverage" };
  }
  if (!Number.isInteger(input.withinPagePosition) || input.withinPagePosition < 1) {
    return { kind: "withheld", reason: "incomplete_coverage" };
  }
  if (input.pageNumber === 1) {
    return { kind: "absolute_card_position", position: input.withinPagePosition };
  }
  const prior = input.priorPageCardCounts;
  if (prior == null || prior.length !== input.pageNumber - 1) {
    return { kind: "withheld", reason: "incomplete_coverage" };
  }
  if (prior.some((count) => !Number.isInteger(count) || count < 0)) {
    return { kind: "withheld", reason: "incomplete_coverage" };
  }
  const position = prior.reduce((sum, count) => sum + count, 0) + input.withinPagePosition;
  return { kind: "absolute_card_position", position };
}

export type PositionedFamilyCard = {
  familyId: string;
  colorId: string;
  absolutePosition: number;
};

export function bestFamilyCardPosition(
  cards: readonly PositionedFamilyCard[],
  familyId: string,
): number | null {
  const positions = cards
    .filter((card) => card.familyId === familyId)
    .map((card) => card.absolutePosition);
  if (positions.length === 0) return null;
  return Math.min(...positions);
}

export function medianFamilyCardPosition(
  cards: readonly PositionedFamilyCard[],
  familyId: string,
): number | null {
  const positions = cards
    .filter((card) => card.familyId === familyId)
    .map((card) => card.absolutePosition)
    .sort((left, right) => left - right);
  if (positions.length === 0) return null;
  const middle = Math.floor(positions.length / 2);
  if (positions.length % 2 === 1) return positions[middle] ?? null;
  const left = positions[middle - 1];
  const right = positions[middle];
  if (left == null || right == null) return null;
  return (left + right) / 2;
}

export function uniqueFamilyFirstOccurrence(
  cards: readonly PositionedFamilyCard[],
): Array<{ familyId: string; absolutePosition: number; derived: true }> {
  const ordered = [...cards].sort((left, right) => left.absolutePosition - right.absolutePosition);
  const seen = new Set<string>();
  const first: Array<{ familyId: string; absolutePosition: number; derived: true }> = [];
  for (const card of ordered) {
    if (seen.has(card.familyId)) continue;
    seen.add(card.familyId);
    first.push({
      familyId: card.familyId,
      absolutePosition: card.absolutePosition,
      derived: true,
    });
  }
  return first;
}

export function familyRepresentationInTopN(input: {
  cards: readonly PositionedFamilyCard[];
  topN: number;
  coverageComplete: boolean;
}):
  | { kind: "withheld"; reason: "incomplete_coverage" }
  | { kind: "representation"; families: Array<{ familyId: string; cardCount: number }> } {
  if (!input.coverageComplete || !Number.isInteger(input.topN) || input.topN < 1) {
    return { kind: "withheld", reason: "incomplete_coverage" };
  }
  const counts = new Map<string, number>();
  for (const card of input.cards) {
    if (card.absolutePosition > input.topN) continue;
    counts.set(card.familyId, (counts.get(card.familyId) ?? 0) + 1);
  }
  return {
    kind: "representation",
    families: [...counts.entries()]
      .map(([familyId, cardCount]) => ({ familyId, cardCount }))
      .sort((left, right) => left.familyId.localeCompare(right.familyId)),
  };
}
