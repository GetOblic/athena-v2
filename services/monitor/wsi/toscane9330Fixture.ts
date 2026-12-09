/**
 * Sanitized family 9330 contradiction.
 * The two color pages were acquired one second apart. Size 4, option 92804,
 * reference 2000093300092, is the only variant whose explicit unavailable
 * marker disagrees. Hidden is selection state. The anthracite listing count
 * is an aggregate and is not variant evidence. Sheet integers stay experimental.
 */

import { resolveObservations, type EvidenceResolution } from "@/services/monitor/wsi/evidenceResolution";
import {
  availabilityCategory,
  fashionEntity,
  interpretVariantAvailability,
  LISTING_AVAILABLE_SIZE_COUNT_FACT,
  retainVariantResolutionBesideAggregate,
  VARIANT_AVAILABILITY_FACT,
  variantEntity,
} from "@/services/monitor/wsi/fashionEvidence";
import {
  createEvidenceObservation,
  WSI_OBSERVATION_SCHEMA_VERSION,
  type EvidenceObservation,
  type EvidenceProvenance,
} from "@/services/monitor/wsi/observationContract";
import {
  experimentalSheetStock,
  type ExperimentalSheetStockObservation,
} from "@/services/monitor/wsi/sourceCapabilities";

export const TOSCANE_9330_SUBJECT = {
  registeredSourceId: "toscane",
  familyId: "9330",
  colorId: "12",
  colorLabel: "ANTHRACITE",
  sizeLabel: "4",
  optionId: "92804",
  reference: "2000093300092",
} as const;

const NOIR_ACQUIRED_AT = "2026-12-09T14:01:05.000Z";
const ANTHRACITE_ACQUIRED_AT = "2026-12-09T14:01:06.000Z";
const LISTING_ACQUIRED_AT = "2026-12-09T14:01:08.000Z";

const COMPATIBILITY_GROUP = "color_page_variant_matrix";

function provenance(): EvidenceProvenance {
  return {
    schemaVersion: WSI_OBSERVATION_SCHEMA_VERSION,
    extractionMethodologyVersion: "wsi-fixture-1",
    registeredSourceId: TOSCANE_9330_SUBJECT.registeredSourceId,
    channel: "recorded_fixture",
  };
}

export type Toscane9330AvailabilityEvidence = {
  observation: EvidenceObservation;
  selectedColorId: string;
  selectedColorLabel: string;
  variantColorId: string;
  variantColorLabel: string;
  hidden: boolean;
  explicitUnavailable: boolean;
  sizeLabel: string;
  optionId: string;
  reference: string;
};

function availabilityEvidence(input: {
  observationId: string;
  acquiredAt: string;
  selectedColorId: string;
  selectedColorLabel: string;
  hidden: boolean;
  explicitUnavailable: boolean;
  locator: string;
}): Toscane9330AvailabilityEvidence {
  const category = interpretVariantAvailability({
    rowPresent: true,
    explicitUnavailable: input.explicitUnavailable,
    hidden: input.hidden,
  });
  const observation = createEvidenceObservation({
    observationId: input.observationId,
    schemaVersion: WSI_OBSERVATION_SCHEMA_VERSION,
    registeredSourceId: TOSCANE_9330_SUBJECT.registeredSourceId,
    entity: variantEntity({
      registeredSourceId: TOSCANE_9330_SUBJECT.registeredSourceId,
      familyId: TOSCANE_9330_SUBJECT.familyId,
      colorId: TOSCANE_9330_SUBJECT.colorId,
      sourceVariantId: TOSCANE_9330_SUBJECT.optionId,
    }),
    fact: { factType: VARIANT_AVAILABILITY_FACT },
    value: availabilityCategory(category),
    timestamps: {
      acquiredAt: input.acquiredAt,
      firstObservedAt: input.acquiredAt,
      reusedAt: null,
      executionAt: null,
    },
    locator: { kind: "url", value: input.locator },
    acquisition: {
      contextId: `color-page-${input.selectedColorId}`,
      compatibilityGroup: COMPATIBILITY_GROUP,
      selectedFacet: { facetType: "color", facetId: input.selectedColorId },
    },
    coverage: {
      coverageId: "toscane-9330-color-pages",
      completeness: "partial",
      scopeKey: "family-9330-variant-92804",
    },
    provenance: provenance(),
    corroboration: "uncorroborated",
  });
  return {
    observation,
    selectedColorId: input.selectedColorId,
    selectedColorLabel: input.selectedColorLabel,
    variantColorId: TOSCANE_9330_SUBJECT.colorId,
    variantColorLabel: TOSCANE_9330_SUBJECT.colorLabel,
    hidden: input.hidden,
    explicitUnavailable: input.explicitUnavailable,
    sizeLabel: TOSCANE_9330_SUBJECT.sizeLabel,
    optionId: TOSCANE_9330_SUBJECT.optionId,
    reference: TOSCANE_9330_SUBJECT.reference,
  };
}

export function toscane9330AvailabilityEvidence(): readonly Toscane9330AvailabilityEvidence[] {
  return [
    availabilityEvidence({
      observationId: "toscane-9330-92804-noir-page",
      acquiredAt: NOIR_ACQUIRED_AT,
      selectedColorId: "2",
      selectedColorLabel: "NOIR",
      hidden: true,
      explicitUnavailable: false,
      locator: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-2.htm",
    }),
    availabilityEvidence({
      observationId: "toscane-9330-92804-anthracite-page",
      acquiredAt: ANTHRACITE_ACQUIRED_AT,
      selectedColorId: "12",
      selectedColorLabel: "ANTHRACITE",
      hidden: false,
      explicitUnavailable: true,
      locator: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
    }),
  ];
}

export function toscane9330ListingCount(): EvidenceObservation {
  return createEvidenceObservation({
    observationId: "toscane-9330-anthracite-listing-count",
    schemaVersion: WSI_OBSERVATION_SCHEMA_VERSION,
    registeredSourceId: TOSCANE_9330_SUBJECT.registeredSourceId,
    entity: fashionEntity({
      entityType: "color_or_pattern",
      registeredSourceId: TOSCANE_9330_SUBJECT.registeredSourceId,
      localId: `${TOSCANE_9330_SUBJECT.familyId}|${TOSCANE_9330_SUBJECT.colorId}`,
    }),
    fact: { factType: LISTING_AVAILABLE_SIZE_COUNT_FACT },
    value: { valueType: "number", number: 4, unit: "available_sizes" },
    timestamps: {
      acquiredAt: LISTING_ACQUIRED_AT,
      firstObservedAt: LISTING_ACQUIRED_AT,
      reusedAt: null,
      executionAt: null,
    },
    locator: { kind: "source_record", value: "listing-card:family-9330:color-12:available-size-count" },
    acquisition: {
      contextId: "listing-default",
      compatibilityGroup: "listing_color_card",
      selectedFacet: null,
    },
    coverage: {
      coverageId: "toscane-9330-listing-card",
      completeness: "partial",
      scopeKey: "color-card-9330-12",
    },
    provenance: provenance(),
    corroboration: "uncorroborated",
  });
}

export function toscane9330ExperimentalStock(): readonly ExperimentalSheetStockObservation[] {
  return [
    experimentalSheetStock({
      rawInteger: 146,
      selectedColorId: "2",
      acquiredAt: NOIR_ACQUIRED_AT,
      contextId: "color-page-2",
    }),
    experimentalSheetStock({
      rawInteger: 144,
      selectedColorId: "12",
      acquiredAt: ANTHRACITE_ACQUIRED_AT,
      contextId: "color-page-12",
    }),
  ];
}

export function resolveToscane9330Conflict(windowMs: number): EvidenceResolution {
  const evidence = toscane9330AvailabilityEvidence();
  return resolveObservations(
    evidence.map((item) => item.observation),
    { maximumSeparationMs: windowMs },
  );
}

export function toscane9330VariantStateWithListingCount(windowMs: number): EvidenceResolution {
  const conflict = resolveToscane9330Conflict(windowMs);
  return retainVariantResolutionBesideAggregate({
    variantResolution: conflict,
    aggregate: toscane9330ListingCount(),
  });
}
