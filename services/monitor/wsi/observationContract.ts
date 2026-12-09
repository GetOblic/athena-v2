/**
 * Universal evidence document for Weak Signal Intelligence V2.
 *
 * An observation records one acquired fact. It does not interpret that fact,
 * score it, or store the response it came from. Industry meanings, retailer
 * fields, and detectors stay outside this module.
 *
 * The document is the persistence boundary. A later store can append these
 * objects without this module choosing a table layout. Reuse writes a later
 * reuse time and never a new acquisition time.
 */

export const WSI_OBSERVATION_SCHEMA_VERSION = 1 as const;

export const EVIDENCE_STATES = [
  "OBSERVED",
  "CONFLICTING",
  "UNKNOWN",
  "NOT_OBSERVED",
  "NOT_APPLICABLE",
] as const;

export type EvidenceState = (typeof EVIDENCE_STATES)[number];

/** Stable identity. Display labels are not an entity key. */
export type EntityIdentity = {
  entityType: string;
  entityKey: string;
};

export type FactSemantics = {
  factType: string;
};

/**
 * A typed fact value. Boolean is not an availability semantics;
 * availability uses a categorical value in the fashion module.
 */
export type ScalarObservedValue =
  | { valueType: "boolean"; boolean: boolean }
  | { valueType: "number"; number: number; unit: string | null }
  | { valueType: "text"; text: string }
  | { valueType: "category"; category: string };

export type ObservationTimestamps = {
  /** When the source response was acquired. Reuse must not replace this. */
  acquiredAt: string;
  /** When Athena first retained this evidence. */
  firstObservedAt: string;
  /** When a later execution reused this evidence. Null on the acquiring run. */
  reusedAt: string | null;
  /** When the surrounding execution ran. Distinct from acquisition. */
  executionAt: string | null;
};

export type SourceLocator = {
  kind: "url" | "source_record";
  value: string;
};

export type SelectedFacet = {
  facetType: string;
  facetId: string;
};

/**
 * Comparison compatibility is explicit. A selected facet may differ inside one
 * compatibility group; that difference is retained and is not itself a winner.
 */
export type AcquisitionContext = {
  contextId: string;
  compatibilityGroup: string | null;
  selectedFacet: SelectedFacet | null;
};

export type CoverageContext = {
  coverageId: string;
  completeness: "complete" | "partial" | "unknown";
  scopeKey: string;
};

export type EvidenceProvenance = {
  schemaVersion: typeof WSI_OBSERVATION_SCHEMA_VERSION;
  extractionMethodologyVersion: string;
  registeredSourceId: string;
  channel: "server" | "browser_companion" | "recorded_fixture";
};

/**
 * Same-source repetition is never independent confirmation.
 * Cross-retailer confirmation is not produced by this contract.
 */
export type CorroborationStatus = "uncorroborated" | "corroborated";

export type EvidenceObservation = {
  observationId: string;
  schemaVersion: typeof WSI_OBSERVATION_SCHEMA_VERSION;
  registeredSourceId: string;
  entity: EntityIdentity;
  fact: FactSemantics;
  value: ScalarObservedValue;
  timestamps: ObservationTimestamps;
  locator: SourceLocator;
  acquisition: AcquisitionContext;
  coverage: CoverageContext;
  provenance: EvidenceProvenance;
  corroboration: CorroborationStatus;
};

export const EVIDENCE_PERSISTENCE_BOUNDARY = {
  document: "EvidenceObservation",
  identityField: "observationId",
  acquisitionTimestampField: "timestamps.acquiredAt",
  reuseAllocatesAcquisition: false,
  resolution: "read_time_caller_window",
  storageEngine: null,
} as const;

const MAX_ID = 200;
const MAX_TEXT = 2_000;

const FORBIDDEN_KEYS = new Set([
  "html",
  "rawHtml",
  "raw",
  "markup",
  "outerHTML",
  "innerHTML",
  "dataParams",
]);

export function assertBoundedText(value: string, label: string, max = MAX_TEXT): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new Error(`${label} is outside the observation bound.`);
  }
  if (/<\/?[a-z][\s\S]*>/i.test(value)) {
    throw new Error(`${label} cannot contain markup.`);
  }
}

export function assertIsoTimestamp(value: string, label: string): void {
  assertBoundedText(value, label, 40);
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} is not a timestamp.`);
  }
}

function assertValue(value: ScalarObservedValue): void {
  if (value.valueType === "boolean") return;
  if (value.valueType === "number") {
    if (!Number.isFinite(value.number)) throw new Error("Numeric observation is not finite.");
    if (value.unit != null) assertBoundedText(value.unit, "Numeric unit", 40);
    return;
  }
  if (value.valueType === "text") {
    assertBoundedText(value.text, "Textual observation");
    return;
  }
  if (value.valueType === "category") {
    assertBoundedText(value.category, "Categorical observation", 80);
    return;
  }
  throw new Error("Observation value type is not supported.");
}

function assertNoForbiddenPayload(value: unknown): void {
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error("Raw evidence containers are not part of the observation.");
    }
    assertNoForbiddenPayload(nested);
  }
}

export function assertObservation(observation: EvidenceObservation): void {
  if (observation.schemaVersion !== WSI_OBSERVATION_SCHEMA_VERSION) {
    throw new Error("Unsupported observation schema version.");
  }
  assertBoundedText(observation.observationId, "Observation identity", MAX_ID);
  assertBoundedText(observation.registeredSourceId, "Registered source", MAX_ID);
  assertBoundedText(observation.entity.entityType, "Entity type", 80);
  assertBoundedText(observation.entity.entityKey, "Entity identity", MAX_ID);
  assertBoundedText(observation.fact.factType, "Fact type", 80);
  assertIsoTimestamp(observation.timestamps.acquiredAt, "Acquisition timestamp");
  assertIsoTimestamp(observation.timestamps.firstObservedAt, "First observation timestamp");
  if (observation.timestamps.reusedAt) {
    assertIsoTimestamp(observation.timestamps.reusedAt, "Reuse timestamp");
  }
  if (observation.timestamps.executionAt) {
    assertIsoTimestamp(observation.timestamps.executionAt, "Execution timestamp");
  }
  assertBoundedText(observation.locator.value, "Source locator", 500);
  assertBoundedText(observation.acquisition.contextId, "Acquisition context", MAX_ID);
  if (observation.acquisition.compatibilityGroup != null) {
    assertBoundedText(observation.acquisition.compatibilityGroup, "Compatibility group", 80);
  }
  if (observation.acquisition.selectedFacet) {
    assertBoundedText(observation.acquisition.selectedFacet.facetType, "Selected facet type", 80);
    assertBoundedText(observation.acquisition.selectedFacet.facetId, "Selected facet", MAX_ID);
  }
  assertBoundedText(observation.coverage.coverageId, "Coverage context", MAX_ID);
  assertBoundedText(observation.coverage.scopeKey, "Coverage scope", MAX_ID);
  if (observation.provenance.schemaVersion !== WSI_OBSERVATION_SCHEMA_VERSION) {
    throw new Error("Provenance schema version does not match the observation.");
  }
  if (observation.provenance.registeredSourceId !== observation.registeredSourceId) {
    throw new Error("Provenance source does not match the observation.");
  }
  assertBoundedText(
    observation.provenance.extractionMethodologyVersion,
    "Extraction methodology",
    40,
  );
  if (observation.corroboration !== "uncorroborated" && observation.corroboration !== "corroborated") {
    throw new Error("Corroboration status is not supported.");
  }
  assertValue(observation.value);
  assertNoForbiddenPayload(observation);
}

export function createEvidenceObservation(observation: EvidenceObservation): EvidenceObservation {
  assertObservation(observation);
  return observation;
}

export function valuesEqual(left: ScalarObservedValue, right: ScalarObservedValue): boolean {
  if (left.valueType !== right.valueType) return false;
  if (left.valueType === "boolean" && right.valueType === "boolean") {
    return left.boolean === right.boolean;
  }
  if (left.valueType === "number" && right.valueType === "number") {
    return left.number === right.number && left.unit === right.unit;
  }
  if (left.valueType === "text" && right.valueType === "text") return left.text === right.text;
  if (left.valueType === "category" && right.valueType === "category") {
    return left.category === right.category;
  }
  return false;
}

/**
 * Matching facts from two registered sources can be classified as corroborated.
 * That classification does not merge the facts and does not create a
 * cross-retailer conclusion. Repeated responses from one source stay uncorroborated.
 */
export function corroborationForObservations(
  observations: readonly EvidenceObservation[],
): CorroborationStatus {
  const [first] = observations;
  if (!first || observations.length < 2) return "uncorroborated";
  const sameSubject = observations.every(
    (item) =>
      item.entity.entityType === first.entity.entityType &&
      item.entity.entityKey === first.entity.entityKey &&
      item.fact.factType === first.fact.factType &&
      valuesEqual(item.value, first.value),
  );
  const sources = new Set(observations.map((item) => item.registeredSourceId));
  return sameSubject && sources.size >= 2 ? "corroborated" : "uncorroborated";
}

export function reuseEvidence(
  observation: EvidenceObservation,
  reusedAt: string,
  executionAt: string,
): EvidenceObservation {
  assertObservation(observation);
  const reused = createEvidenceObservation({
    ...observation,
    timestamps: {
      acquiredAt: observation.timestamps.acquiredAt,
      firstObservedAt: observation.timestamps.firstObservedAt,
      reusedAt,
      executionAt,
    },
    corroboration: "uncorroborated",
  });
  if (reused.timestamps.acquiredAt !== observation.timestamps.acquiredAt) {
    throw new Error("Reuse fabricated an acquisition timestamp.");
  }
  return reused;
}

/** Identity of the acquired fact. Reuse and execution times are excluded. */
export function observationIdentityKey(observation: EvidenceObservation): string {
  assertObservation(observation);
  return [
    observation.schemaVersion,
    observation.registeredSourceId,
    observation.entity.entityType,
    observation.entity.entityKey,
    observation.fact.factType,
    observation.timestamps.acquiredAt,
    observation.acquisition.contextId,
    observation.value.valueType,
    JSON.stringify(observation.value),
  ].join("\u001f");
}
