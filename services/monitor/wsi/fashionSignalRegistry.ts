/**
 * Fashion and apparel signal definitions.
 * A registry entry is not an observation and not a detector.
 * None of these definitions are implemented, technically validated, or scored.
 */

import { FASHION_AND_APPAREL_INDUSTRY_ID } from "@/services/monitor/intelligenceIndustries";
import {
  FASHION_FACT_TYPES,
  type FashionEntityType,
  type FashionFactType,
} from "@/services/monitor/wsi/fashionEvidence";
import {
  hypothesisProfile,
  V1_ASSORTMENT_SCORE_REFERENCE,
  type ValidationProfile,
} from "@/services/monitor/wsi/validationMaturity";

export const FASHION_SIGNAL_REGISTRY_VERSION = 1 as const;

export const FASHION_SIGNAL_FAMILIES = [
  "ASSORTMENT",
  "AVAILABILITY",
  "MERCHANDISING",
  "PRICING",
  "LIFECYCLE",
  "PRODUCT",
] as const;

export type FashionSignalFamily = (typeof FASHION_SIGNAL_FAMILIES)[number];

export const SIGNAL_IMPLEMENTATION_STATUSES = [
  "DEFINED",
  "IMPLEMENTED",
  "TECHNICALLY_VALIDATED",
] as const;

export type SignalImplementationStatus = (typeof SIGNAL_IMPLEMENTATION_STATUSES)[number];

export type TemporalRequirement =
  | { kind: "point_in_time" }
  | { kind: "two_comparable_periods"; comparisonWindow: "caller_controlled" }
  | { kind: "repeated_periods"; minimumPeriods: number; comparisonWindow: "caller_controlled" }
  | { kind: "longevity_span"; comparisonWindow: "caller_controlled" };

export type CoverageRequirement =
  | { kind: "observed_fact" }
  | { kind: "established_variant_universe" }
  | { kind: "comparable_coverage"; completeScopeRequired: boolean }
  | { kind: "listing_pages_for_sort"; completeCategoryRequiredForPercentile: true };

export type FashionSignalDefinition = {
  id: string;
  family: FashionSignalFamily;
  industryId: typeof FASHION_AND_APPAREL_INDUSTRY_ID;
  methodologyVersion: 1;
  requiredObservationTypes: readonly FashionFactType[];
  entityGranularity: readonly FashionEntityType[];
  temporal: TemporalRequirement;
  coverage: CoverageRequirement;
  descriptiveMeaning: string;
  commercialHypothesis: string | null;
  alternativeExplanations: readonly string[];
  implementationStatus: SignalImplementationStatus;
  validation: ValidationProfile;
  scoringEligible: false;
};

const TWO_PERIODS: TemporalRequirement = {
  kind: "two_comparable_periods",
  comparisonWindow: "caller_controlled",
};

const REPEATED: TemporalRequirement = {
  kind: "repeated_periods",
  minimumPeriods: 3,
  comparisonWindow: "caller_controlled",
};

function define(input: {
  id: string;
  family: FashionSignalFamily;
  requiredObservationTypes: readonly FashionFactType[];
  entityGranularity: readonly FashionEntityType[];
  temporal: TemporalRequirement;
  coverage: CoverageRequirement;
  descriptiveMeaning: string;
  commercialHypothesis: string | null;
  alternativeExplanations: readonly string[];
}): FashionSignalDefinition {
  return {
    ...input,
    industryId: FASHION_AND_APPAREL_INDUSTRY_ID,
    methodologyVersion: 1,
    implementationStatus: "DEFINED",
    validation: hypothesisProfile(),
    scoringEligible: false,
  };
}

const DEFINITIONS: readonly FashionSignalDefinition[] = [
  define({
    id: "COLOR_BREADTH",
    family: "ASSORTMENT",
    requiredObservationTypes: ["color_set"],
    entityGranularity: ["product_family"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "Count of distinct source color identities observed for one family.",
    commercialHypothesis: "A wider color offer may indicate a broader commercial presentation.",
    alternativeExplanations: [
      "Repeated labels can hide distinct source color identities.",
      "The observed color set can be incomplete for the family.",
    ],
  }),
  define({
    id: "COLOR_EXPANSION",
    family: "ASSORTMENT",
    requiredObservationTypes: ["color_set"],
    entityGranularity: ["product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "One or more source color identities appear in a later comparable color set.",
    commercialHypothesis: "The family color offer may have widened.",
    alternativeExplanations: [
      "A color may be newly extracted without being newly offered.",
      "A changed scope can add colors that were already on sale.",
    ],
  }),
  define({
    id: "COLOR_CONTRACTION",
    family: "ASSORTMENT",
    requiredObservationTypes: ["color_set"],
    entityGranularity: ["product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A previously observed source color identity is absent from a later comparable color set.",
    commercialHypothesis: "The family color offer may have narrowed.",
    alternativeExplanations: [
      "A coverage gap can omit a color that is still offered.",
      "A color page can be temporarily absent without a range decision.",
    ],
  }),
  define({
    id: "VARIANT_BREADTH",
    family: "ASSORTMENT",
    requiredObservationTypes: ["variant_set"],
    entityGranularity: ["product_family", "color_or_pattern"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "established_variant_universe" },
    descriptiveMeaning: "Count of source-established variant identities, not a product of color and size lists.",
    commercialHypothesis: "A larger established variant set may indicate a deeper size and color offer.",
    alternativeExplanations: [
      "Size runs can differ by color, so separate lists do not establish combinations.",
      "A displayed size label can repeat across different source variant identities.",
    ],
  }),
  define({
    id: "SIZE_RANGE_EVOLUTION",
    family: "ASSORTMENT",
    requiredObservationTypes: ["size_range"],
    entityGranularity: ["color_or_pattern"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "The set of size identities for one color changes between comparable observations.",
    commercialHypothesis: "The offered size range may have changed.",
    alternativeExplanations: [
      "A label change can leave the source variant identity unchanged.",
      "A missing variant row is not an observed size-range edit.",
    ],
  }),
  define({
    id: "OBSERVED_UNAVAILABILITY",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["variant"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "A present variant row carries an explicit unavailable marker.",
    commercialHypothesis: "The variant may have been offered and not purchasable at acquisition.",
    alternativeExplanations: [
      "A selection flag such as hidden is not an unavailable marker.",
      "An absent variant row is not an explicit unavailable observation.",
      "Conflicting color pages leave the variant unresolved.",
    ],
  }),
  define({
    id: "AVAILABILITY_LOSS",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["variant"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A comparable variant moves from explicit available to explicit unavailable.",
    commercialHypothesis: "The variant may have stopped being purchasable between the two acquisitions.",
    alternativeExplanations: [
      "A conflicting, unknown, or incomparable endpoint is not a loss.",
      "Different observation periods are not a simultaneous contradiction.",
    ],
  }),
  define({
    id: "AVAILABILITY_RECOVERY",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["variant"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A comparable variant moves from explicit unavailable to explicit available.",
    commercialHypothesis: "The variant may have become purchasable again.",
    alternativeExplanations: [
      "A conflicting endpoint is not a recovery.",
      "A newly present row after an absence is not yet a recovery.",
    ],
  }),
  define({
    id: "REPEATED_AVAILABILITY_CYCLES",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["variant"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "Explicit available and unavailable states alternate across comparable periods.",
    commercialHypothesis: "The variant may be moving in and out of a purchasable state.",
    alternativeExplanations: [
      "Repeated page conflicts can imitate a cycle.",
      "Same-source repetitions do not independently confirm the cycle.",
    ],
  }),
  define({
    id: "PERSISTENT_UNAVAILABILITY",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["variant"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A variant stays explicitly unavailable across comparable periods.",
    commercialHypothesis: "The unavailable state may be persisting rather than flickering.",
    alternativeExplanations: [
      "A discontinued size can remain listed as unavailable.",
      "One conflicted period prevents a persistence claim.",
    ],
  }),
  define({
    id: "COLOR_AVAILABILITY_PRESSURE",
    family: "AVAILABILITY",
    requiredObservationTypes: ["variant_availability"],
    entityGranularity: ["color_or_pattern"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "established_variant_universe" },
    descriptiveMeaning: "Descriptive unavailable share of an established variant universe for one color.",
    commercialHypothesis: "Unavailable variants may be concentrated in one color.",
    alternativeExplanations: [
      "An aggregate listing count does not identify which variants are unavailable.",
      "An unknown denominator does not support a complete-color percentage.",
      "A conflicting slot widens a range and is not a confirmed loss.",
    ],
  }),
  define({
    id: "DEFAULT_POSITION",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "listing_pages_for_sort", completeCategoryRequiredForPercentile: true },
    descriptiveMeaning: "Color-card position under the source default sort.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "A color-card position is not a unique-family rank.",
      "Incomplete pages do not support a complete-category percentile.",
    ],
  }),
  define({
    id: "POPULARITY_POSITION",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "listing_pages_for_sort", completeCategoryRequiredForPercentile: true },
    descriptiveMeaning: "Color-card position under the source popularity sort.",
    commercialHypothesis: "The merchant popularity sequence may reflect a merchandising choice.",
    alternativeExplanations: [
      "Popularity order is not a verified sales ranking.",
      "A within-page position resets and is not an absolute rank without prior pages.",
    ],
  }),
  define({
    id: "NOVELTY_POSITION",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "listing_pages_for_sort", completeCategoryRequiredForPercentile: true },
    descriptiveMeaning: "Color-card position under the source novelty sort.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "Novelty order is not a launch date.",
      "A low product id near the top does not establish when the product was introduced.",
    ],
  }),
  define({
    id: "POSITION_IMPROVEMENT",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card", "product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A comparable card or derived family position moves toward the start of the same sort.",
    commercialHypothesis: "The merchant may have given the card a more prominent position.",
    alternativeExplanations: [
      "Inserted cards and page-boundary moves can change position without a ranking decision.",
      "Partial coverage cannot support the comparison.",
    ],
  }),
  define({
    id: "POSITION_DETERIORATION",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card", "product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A comparable card or derived family position moves away from the start of the same sort.",
    commercialHypothesis: "The merchant may have given the card a less prominent position.",
    alternativeExplanations: [
      "New cards ahead of it can move it without a demotion of that family.",
      "Color-card movement is not automatically a unique-family demotion.",
    ],
  }),
  define({
    id: "POSITION_PERSISTENCE",
    family: "MERCHANDISING",
    requiredObservationTypes: ["listing_card_position"],
    entityGranularity: ["listing_card"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "A comparable card position stays in the same place across periods.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "Coarse page buckets can look stable while within-page order changes.",
      "Missing pages can hide a move.",
    ],
  }),
  define({
    id: "COLLECTION_MEMBERSHIP",
    family: "MERCHANDISING",
    requiredObservationTypes: ["collection_membership"],
    entityGranularity: ["collection", "product_family"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "A family is observed inside a source collection identity.",
    commercialHypothesis: "The collection may be an editorial merchandising group.",
    alternativeExplanations: [
      "A navigation category is not necessarily a commercial collection.",
      "Membership does not establish ranking inside the collection.",
    ],
  }),
  define({
    id: "SELLING_PRICE",
    family: "PRICING",
    requiredObservationTypes: ["selling_price"],
    entityGranularity: ["product_family", "variant"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "The selling price acquired for the stated entity.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "A family price is not evidence that every variant has that price.",
      "Currency must match before two prices are compared.",
    ],
  }),
  define({
    id: "REFERENCE_PRICE_RELATIONSHIP",
    family: "PRICING",
    requiredObservationTypes: ["selling_price", "reference_price"],
    entityGranularity: ["product_family", "variant"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "Relationship between an observed selling price and an observed reference price.",
    commercialHypothesis: "A higher reference price may indicate a markdown when both amounts are meaningful.",
    alternativeExplanations: [
      "A present reference field can be zero, empty, or equal to the selling price.",
      "A reference field without a demonstrated difference is not a markdown.",
    ],
  }),
  define({
    id: "PRICE_REDUCTION",
    family: "PRICING",
    requiredObservationTypes: ["selling_price"],
    entityGranularity: ["product_family", "variant"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "The selling price of the same entity is lower in a later comparable observation.",
    commercialHypothesis: "The merchant may have reduced the selling price.",
    alternativeExplanations: [
      "A family price and a variant price are not the same series.",
      "A currency change is not a reduction.",
    ],
  }),
  define({
    id: "PRICE_INCREASE",
    family: "PRICING",
    requiredObservationTypes: ["selling_price"],
    entityGranularity: ["product_family", "variant"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "The selling price of the same entity is higher in a later comparable observation.",
    commercialHypothesis: "The merchant may have raised the selling price.",
    alternativeExplanations: [
      "A return to an earlier amount is described separately from a new increase.",
      "Mixed variant prices can look like a family increase.",
    ],
  }),
  define({
    id: "PROMOTIONAL_PERSISTENCE",
    family: "PRICING",
    requiredObservationTypes: ["promotional_marker"],
    entityGranularity: ["product_family", "color_or_pattern"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "The same promotional pictogram identity remains present across comparable periods.",
    commercialHypothesis: "The merchant may be keeping a promotional marker in place.",
    alternativeExplanations: [
      "A pictogram can be editorial rather than a price reduction.",
      "A promotional type field can be present without a demonstrated promotion.",
    ],
  }),
  define({
    id: "PRICE_RESTORATION",
    family: "PRICING",
    requiredObservationTypes: ["selling_price"],
    entityGranularity: ["product_family", "variant"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "A selling price returns to a previously observed higher selling price.",
    commercialHypothesis: "An earlier reduction may have been reversed.",
    alternativeExplanations: [
      "A new higher price is not a restoration unless it matches a prior observed amount.",
      "A reference price alone does not prove the selling price was restored.",
    ],
  }),
  define({
    id: "FIRST_OBSERVED",
    family: "LIFECYCLE",
    requiredObservationTypes: ["entity_presence"],
    entityGranularity: ["product_family", "variant"],
    temporal: { kind: "point_in_time" },
    coverage: { kind: "observed_fact" },
    descriptiveMeaning: "The earliest Athena acquisition timestamp retained for the entity.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "First observation is not a launch date.",
      "Reuse must not move the first acquisition earlier or later.",
    ],
  }),
  define({
    id: "OBSERVED_LONGEVITY",
    family: "LIFECYCLE",
    requiredObservationTypes: ["entity_presence"],
    entityGranularity: ["product_family", "variant"],
    temporal: { kind: "longevity_span", comparisonWindow: "caller_controlled" },
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "Span from the first retained acquisition to the latest comparable acquisition.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "Observed longevity is not time on the market before Athena saw the entity.",
      "A reuse timestamp is not another day of longevity.",
    ],
  }),
  define({
    id: "NO_LONGER_OBSERVED",
    family: "LIFECYCLE",
    requiredObservationTypes: ["entity_presence"],
    entityGranularity: ["product_family", "variant"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "An entity is absent from a later acquisition whose coverage is complete for the same scope.",
    commercialHypothesis: "The entity may have left the observed scope.",
    alternativeExplanations: [
      "Partial or interrupted coverage cannot support disappearance.",
      "A changed identity or category can look like an absence.",
    ],
  }),
  define({
    id: "REAPPEARANCE",
    family: "LIFECYCLE",
    requiredObservationTypes: ["entity_presence"],
    entityGranularity: ["product_family", "variant"],
    temporal: REPEATED,
    coverage: { kind: "comparable_coverage", completeScopeRequired: true },
    descriptiveMeaning: "An entity is acquired again after a comparable complete-scope absence.",
    commercialHypothesis: "The entity may have returned to the observed scope.",
    alternativeExplanations: [
      "A coverage gap between two sightings is not an absence.",
      "A new source identity is not a reappearance of the previous one.",
    ],
  }),
  define({
    id: "COMPOSITION_EVOLUTION",
    family: "PRODUCT",
    requiredObservationTypes: ["composition"],
    entityGranularity: ["product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "The observed composition text differs between comparable acquisitions.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "Formatting, translation, or truncation can change the text without a material change.",
      "A color-page difference can repeat the same composition.",
    ],
  }),
  define({
    id: "DESCRIPTION_EVOLUTION",
    family: "PRODUCT",
    requiredObservationTypes: ["description"],
    entityGranularity: ["product_family"],
    temporal: TWO_PERIODS,
    coverage: { kind: "comparable_coverage", completeScopeRequired: false },
    descriptiveMeaning: "The observed description text differs between comparable acquisitions.",
    commercialHypothesis: null,
    alternativeExplanations: [
      "A merchandising rewrite can leave the product unchanged.",
      "Extraction truncation can look like an edit.",
    ],
  }),
];

function assertRegistry(definitions: readonly FashionSignalDefinition[]): void {
  if (definitions.length !== 30) {
    throw new Error(`Fashion signal registry must contain 30 definitions, found ${definitions.length}.`);
  }
  const ids = new Set<string>();
  const familyCounts = new Map<FashionSignalFamily, number>();
  for (const family of FASHION_SIGNAL_FAMILIES) familyCounts.set(family, 0);
  for (const definition of definitions) {
    if (ids.has(definition.id)) throw new Error(`Duplicate signal definition ${definition.id}.`);
    ids.add(definition.id);
    familyCounts.set(definition.family, (familyCounts.get(definition.family) ?? 0) + 1);
    if (definition.implementationStatus !== "DEFINED") {
      throw new Error(`${definition.id} is not only defined.`);
    }
    if (definition.scoringEligible !== false) {
      throw new Error(`${definition.id} cannot be scoring eligible.`);
    }
    if (definition.methodologyVersion !== 1) {
      throw new Error(`${definition.id} has an unexpected methodology version.`);
    }
    for (const factType of definition.requiredObservationTypes) {
      if (!(FASHION_FACT_TYPES as readonly string[]).includes(factType)) {
        throw new Error(`${definition.id} requires an unknown observation type.`);
      }
    }
    for (const dimension of [
      definition.validation.technical,
      definition.validation.commercial,
      definition.validation.predictive,
    ]) {
      if (dimension.level === "S3" || dimension.level === "S4") {
        throw new Error(`${definition.id} cannot claim ${dimension.level} without leaving hypothesis status.`);
      }
      if (dimension.level !== "S0" || dimension.evidenceIds.length !== 0) {
        throw new Error(`${definition.id} has no validation evidence in this gate.`);
      }
    }
    if (definition.validation.linearSummary !== null) {
      throw new Error(`${definition.id} collapses independent validation dimensions.`);
    }
  }
  const expected: Record<FashionSignalFamily, number> = {
    ASSORTMENT: 5,
    AVAILABILITY: 6,
    MERCHANDISING: 7,
    PRICING: 6,
    LIFECYCLE: 4,
    PRODUCT: 2,
  };
  for (const family of FASHION_SIGNAL_FAMILIES) {
    if (familyCounts.get(family) !== expected[family]) {
      throw new Error(`Signal family ${family} has an unexpected definition count.`);
    }
  }
}

assertRegistry(DEFINITIONS);

export function listFashionSignalDefinitions(): readonly FashionSignalDefinition[] {
  return DEFINITIONS.map((definition) => ({
    ...definition,
    requiredObservationTypes: [...definition.requiredObservationTypes],
    entityGranularity: [...definition.entityGranularity],
    alternativeExplanations: [...definition.alternativeExplanations],
    validation: {
      technical: { ...definition.validation.technical, evidenceIds: [] },
      commercial: { ...definition.validation.commercial, evidenceIds: [] },
      predictive: { ...definition.validation.predictive, evidenceIds: [] },
      linearSummary: null,
    },
  }));
}

export function fashionSignalDefinition(signalId: string): FashionSignalDefinition | null {
  return listFashionSignalDefinitions().find((definition) => definition.id === signalId) ?? null;
}

export function signalDetectorImplemented(definition: FashionSignalDefinition): boolean {
  return definition.implementationStatus === "IMPLEMENTED" || definition.implementationStatus === "TECHNICALLY_VALIDATED";
}

export { V1_ASSORTMENT_SCORE_REFERENCE };
