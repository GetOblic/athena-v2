/**
 * Weak Signal Intelligence V2 foundation.
 * Importing this module does not change Monitor execution, scoring, or storage.
 */

export {
  EVIDENCE_PERSISTENCE_BOUNDARY,
  EVIDENCE_STATES,
  WSI_OBSERVATION_SCHEMA_VERSION,
  assertObservation,
  corroborationForObservations,
  createEvidenceObservation,
  observationIdentityKey,
  reuseEvidence,
  valuesEqual,
} from "@/services/monitor/wsi/observationContract";
export type {
  AcquisitionContext,
  CorroborationStatus,
  CoverageContext,
  EntityIdentity,
  EvidenceObservation,
  EvidenceProvenance,
  EvidenceState,
  ObservationTimestamps,
  ScalarObservedValue,
  SourceLocator,
} from "@/services/monitor/wsi/observationContract";

export { resolveObservations } from "@/services/monitor/wsi/evidenceResolution";
export type {
  ComparisonWindow,
  EvidenceResolution,
  ResolutionOutcome,
} from "@/services/monitor/wsi/evidenceResolution";

export {
  MATURITY_DEFINITIONS,
  MATURITY_LEVELS,
  V1_ASSORTMENT_SCORE_REFERENCE,
  hypothesisProfile,
  maturityAssignment,
} from "@/services/monitor/wsi/validationMaturity";
export type { MaturityLevel, ValidationProfile } from "@/services/monitor/wsi/validationMaturity";

export {
  AVAILABILITY_STATES,
  FASHION_ENTITY_TYPES,
  FASHION_FACT_TYPES,
  MERCHANDISING_SORTS,
  absoluteCardPosition,
  bestFamilyCardPosition,
  confirmedAvailabilityTransition,
  exampleEstablishedUnavailability,
  familyRepresentationInTopN,
  fashionEntity,
  interpretVariantAvailability,
  medianFamilyCardPosition,
  projectAvailability,
  retainVariantResolutionBesideAggregate,
  sizeEntity,
  summarizeEstablishedAvailability,
  uniqueFamilyFirstOccurrence,
  variantEntity,
  variantUniverseFromSource,
} from "@/services/monitor/wsi/fashionEvidence";
export type {
  AvailabilityState,
  DescriptiveAvailabilitySummary,
  ListingCardObservation,
  VariantUniverse,
} from "@/services/monitor/wsi/fashionEvidence";

export {
  FASHION_SIGNAL_FAMILIES,
  FASHION_SIGNAL_REGISTRY_VERSION,
  SIGNAL_IMPLEMENTATION_STATUSES,
  fashionSignalDefinition,
  listFashionSignalDefinitions,
  signalDetectorImplemented,
} from "@/services/monitor/wsi/fashionSignalRegistry";
export type { FashionSignalDefinition, FashionSignalFamily } from "@/services/monitor/wsi/fashionSignalRegistry";

export {
  EXPERIMENTAL_SHEET_STOCK_FIELD,
  SOURCE_CAPABILITY_DECLARATION_VERSION,
  SOURCE_CAPABILITY_STATES,
  assertExperimentalStockIsolated,
  excludeVariantStockInteger,
  experimentalSheetStock,
  listSourceCapabilityDeclarations,
  sourceCapability,
} from "@/services/monitor/wsi/sourceCapabilities";
export type {
  ExperimentalSheetStockObservation,
  SourceCapabilityDeclaration,
  SourceCapabilityState,
} from "@/services/monitor/wsi/sourceCapabilities";

export {
  TOSCANE_9330_SUBJECT,
  resolveToscane9330Conflict,
  toscane9330AvailabilityEvidence,
  toscane9330ExperimentalStock,
  toscane9330ListingCount,
  toscane9330VariantStateWithListingCount,
} from "@/services/monitor/wsi/toscane9330Fixture";
