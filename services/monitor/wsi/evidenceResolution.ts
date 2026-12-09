/**
 * Deterministic comparison of evidence observations.
 *
 * The caller supplies the temporal bound. This module has no default window
 * and does not prefer the latest, most favorable, or most pessimistic value.
 */

import {
  assertObservation,
  valuesEqual,
  type EvidenceObservation,
  type EvidenceState,
  type ScalarObservedValue,
} from "@/services/monitor/wsi/observationContract";

export type ComparisonWindow = {
  maximumSeparationMs: number;
};

export type ResolutionOutcome =
  | EvidenceState
  | "UNRESOLVED"
  | "SEQUENTIAL";

export type EvidencePeriod = {
  observationId: string;
  acquiredAt: string;
  value: ScalarObservedValue;
};

export type EvidenceResolution = {
  outcome: ResolutionOutcome;
  relationship: "single" | "simultaneous" | "sequential" | "uncertain";
  /** Set only when every comparable value agrees. Conflicts are not collapsed. */
  value: ScalarObservedValue | null;
  observationIds: readonly string[];
  conflictingValues: readonly ScalarObservedValue[];
  periods: readonly EvidencePeriod[];
  corroboration: "uncorroborated";
  reason: string | null;
};

function resolution(input: EvidenceResolution): EvidenceResolution {
  return input;
}

function periodsOf(observations: readonly EvidenceObservation[]): EvidencePeriod[] {
  return [...observations]
    .sort((left, right) => {
      const time = left.timestamps.acquiredAt.localeCompare(right.timestamps.acquiredAt);
      if (time !== 0) return time;
      return left.observationId.localeCompare(right.observationId);
    })
    .map((observation) => ({
      observationId: observation.observationId,
      acquiredAt: observation.timestamps.acquiredAt,
      value: observation.value,
    }));
}

function uniqueValues(observations: readonly EvidenceObservation[]): ScalarObservedValue[] {
  const values: ScalarObservedValue[] = [];
  for (const observation of observations) {
    if (!values.some((value) => valuesEqual(value, observation.value))) {
      values.push(observation.value);
    }
  }
  return values;
}

function idsOf(observations: readonly EvidenceObservation[]): string[] {
  return observations.map((observation) => observation.observationId);
}

export function resolveObservations(
  observations: readonly EvidenceObservation[],
  window: ComparisonWindow | null,
): EvidenceResolution {
  if (observations.length === 0) {
    return resolution({
      outcome: "NOT_OBSERVED",
      relationship: "uncertain",
      value: null,
      observationIds: [],
      conflictingValues: [],
      periods: [],
      corroboration: "uncorroborated",
      reason: "no_observations",
    });
  }

  for (const observation of observations) assertObservation(observation);

  const observationIds = idsOf(observations);
  if (new Set(observationIds).size !== observationIds.length) {
    return resolution({
      outcome: "UNRESOLVED",
      relationship: "uncertain",
      value: null,
      observationIds,
      conflictingValues: [],
      periods: periodsOf(observations),
      corroboration: "uncorroborated",
      reason: "duplicate_observation_identity",
    });
  }

  const [first] = observations;
  if (!first) {
    return resolution({
      outcome: "UNRESOLVED",
      relationship: "uncertain",
      value: null,
      observationIds,
      conflictingValues: [],
      periods: [],
      corroboration: "uncorroborated",
      reason: "no_observations",
    });
  }

  const uncertain = (reason: string): EvidenceResolution =>
    resolution({
      outcome: "UNRESOLVED",
      relationship: "uncertain",
      value: null,
      observationIds,
      conflictingValues: [],
      periods: periodsOf(observations),
      corroboration: "uncorroborated",
      reason,
    });

  if (observations.some((item) => item.registeredSourceId !== first.registeredSourceId)) {
    return uncertain("different_registered_source");
  }
  if (
    observations.some(
      (item) =>
        item.entity.entityType !== first.entity.entityType ||
        item.entity.entityKey !== first.entity.entityKey,
    )
  ) {
    return uncertain("different_entity");
  }
  if (observations.some((item) => item.fact.factType !== first.fact.factType)) {
    return uncertain("different_fact_semantics");
  }

  const periods = periodsOf(observations);
  if (observations.length === 1) {
    return resolution({
      outcome: "OBSERVED",
      relationship: "single",
      value: first.value,
      observationIds,
      conflictingValues: [],
      periods,
      corroboration: "uncorroborated",
      reason: null,
    });
  }

  if (
    first.acquisition.compatibilityGroup == null ||
    observations.some(
      (item) => item.acquisition.compatibilityGroup !== first.acquisition.compatibilityGroup,
    )
  ) {
    return uncertain("uncertain_acquisition_context");
  }

  if (
    window == null ||
    !Number.isInteger(window.maximumSeparationMs) ||
    window.maximumSeparationMs < 0
  ) {
    return uncertain("comparison_window_required");
  }

  const times = observations.map((item) => Date.parse(item.timestamps.acquiredAt));
  const separation = Math.max(...times) - Math.min(...times);
  const distinct = uniqueValues(observations);

  if (separation > window.maximumSeparationMs) {
    const agreed = distinct.length === 1 ? distinct[0] ?? null : null;
    return resolution({
      outcome: "SEQUENTIAL",
      relationship: "sequential",
      value: agreed,
      observationIds,
      conflictingValues: [],
      periods,
      corroboration: "uncorroborated",
      reason: agreed ? "same_value_across_distinct_periods" : "distinct_observation_periods",
    });
  }

  if (distinct.length === 1) {
    return resolution({
      outcome: "OBSERVED",
      relationship: "simultaneous",
      value: distinct[0] ?? null,
      observationIds,
      conflictingValues: [],
      periods,
      corroboration: "uncorroborated",
      reason: "same_source_repetition_is_not_independent_confirmation",
    });
  }

  return resolution({
    outcome: "CONFLICTING",
    relationship: "simultaneous",
    value: null,
    observationIds,
    conflictingValues: distinct,
    periods,
    corroboration: "uncorroborated",
    reason: "contradictory_values",
  });
}
