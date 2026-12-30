/**
 * Read-time E01 / E02 from already retrieved retained evidence.
 * No I/O. Reuse does not create a new observation.
 * A single genuine observation does not establish longevity.
 */

import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";
import type { MonitorObservationFact } from "@/services/monitor/monitorResultPage";
import { weeklyReadOrganization } from "@/services/monitor/wsi/browserSfraCapabilities";
import { catalogRowEstablishedBy } from "@/services/monitor/wsi/commercialCatalog";
import {
  weeklyRecordEstablishedBy,
  type WeeklyCycleGroup,
} from "@/services/monitor/wsi/commercialProjection";
import { familyLifecycleEvents } from "@/services/monitor/commercialWeakSignals";
import type { WeeklyProductRecord } from "@/services/monitor/wsi/weeklyIndicator";
import {
  explicitInstantKey,
  isOnOrBefore,
  parseExplicitTimestamp,
} from "@/services/monitor/scoreV2/time";

export type ProductLifecycleFamilyRef = {
  sourceId: string;
  familyId: string;
};

export type ProductLifecycleReadInput = {
  assessmentCutoff: string;
  organizationId: string;
  groups: readonly WeeklyCycleGroup[];
  facts: readonly MonitorObservationFact[];
  families: readonly ProductLifecycleFamilyRef[];
};

const UNKNOWN: CustomerProductLifecycleReading = {
  firstObservedAt: null,
  latestObservedAt: null,
  observedSpanDays: null,
};

export function productLifecycleFamilyKey(sourceId: string, familyId: string): string {
  return `${sourceId}\u0000${familyId}`;
}

function instantKey(value: string): string | null {
  const explicit = explicitInstantKey(value);
  if (explicit) return explicit;
  const parsed = parseExplicitTimestamp(value);
  return parsed == null ? null : `parsed:${parsed}`;
}

function eligibleInstant(value: string | null | undefined, cutoffMs: number): { key: string; value: string; ms: number } | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = parseExplicitTimestamp(value);
  if (ms == null || !isOnOrBefore(ms, cutoffMs)) return null;
  const key = instantKey(value);
  if (!key) return null;
  return { key, value, ms };
}

function utcCalendarDayIndex(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000;
}

function weeklyOutcomeGenuine(outcome: WeeklyProductRecord["observationOutcome"]): boolean {
  return outcome === "observed" || outcome === "conflict" || outcome === "cached";
}

function weeklyRowInOrganizationScope(
  record: WeeklyProductRecord,
  registeredSourceId: string,
  organizationId: string,
): boolean {
  const expected = weeklyReadOrganization(registeredSourceId, organizationId);
  return (record.organizationId ?? null) === expected;
}

function addInstant(
  collected: Map<string, { value: string; ms: number }>,
  instant: { key: string; value: string; ms: number } | null,
): void {
  if (!instant) return;
  const existing = collected.get(instant.key);
  if (!existing || instant.ms < existing.ms) collected.set(instant.key, { value: instant.value, ms: instant.ms });
}

function weeklyProductsForFamily(group: WeeklyCycleGroup, familyId: string): WeeklyProductRecord[] {
  return [...group.earlier, ...group.previous, ...group.current].filter(
    (record): record is WeeklyProductRecord =>
      record.recordKind === "product" && record.familyId === familyId,
  );
}

function cycleProduct(
  rows: readonly WeeklyCycleGroup["current"][number][],
  familyId: string,
  sourceId: string,
  organizationId: string,
  cutoff: string,
): WeeklyProductRecord | null {
  const matches = rows.filter(
    (record): record is WeeklyProductRecord =>
      record.recordKind === "product" &&
      record.familyId === familyId &&
      record.registeredSourceId === sourceId &&
      weeklyRowInOrganizationScope(record, sourceId, organizationId) &&
      weeklyRecordEstablishedBy(record, cutoff),
  );
  return matches[0] ?? null;
}

export function customerProductLifecycleReading(input: {
  assessmentCutoff: string;
  organizationId: string;
  sourceId: string;
  familyId: string;
  groups: readonly WeeklyCycleGroup[];
  facts: readonly MonitorObservationFact[];
}): CustomerProductLifecycleReading {
  const cutoffMs = parseExplicitTimestamp(input.assessmentCutoff);
  if (cutoffMs == null || !input.familyId.trim() || !input.sourceId.trim()) return UNKNOWN;

  const collected = new Map<string, { value: string; ms: number }>();

  for (const fact of input.facts) {
    if (fact.sourceId !== input.sourceId || fact.familyId !== input.familyId) continue;
    addInstant(collected, eligibleInstant(fact.observedAt, cutoffMs));
  }

  const group = input.groups.find((item) => item.registeredSourceId === input.sourceId);
  if (group) {
    for (const row of group.catalogRows?.get(input.familyId) ?? []) {
      if (!catalogRowEstablishedBy(row.createdAt, input.assessmentCutoff)) continue;
      addInstant(collected, eligibleInstant(row.observedAt, cutoffMs));
    }
    for (const record of weeklyProductsForFamily(group, input.familyId)) {
      if (record.registeredSourceId !== input.sourceId) continue;
      if (!weeklyRowInOrganizationScope(record, input.sourceId, input.organizationId)) continue;
      if (!weeklyRecordEstablishedBy(record, input.assessmentCutoff)) continue;
      if (!weeklyOutcomeGenuine(record.observationOutcome)) continue;
      // Cached reuse keeps the original acquiredAt. reusedAt is never a new observation.
      addInstant(collected, eligibleInstant(record.acquiredAt ?? record.payload.acquiredAt, cutoffMs));
    }
  }

  const groupForEvents = input.groups.find((item) => item.registeredSourceId === input.sourceId);
  const events = groupForEvents
    ? familyLifecycleEvents({
        earlier: cycleProduct(groupForEvents.earlier, input.familyId, input.sourceId, input.organizationId, input.assessmentCutoff),
        prior: cycleProduct(groupForEvents.previous, input.familyId, input.sourceId, input.organizationId, input.assessmentCutoff),
        current: cycleProduct(groupForEvents.current, input.familyId, input.sourceId, input.organizationId, input.assessmentCutoff),
      })
    : [];
  const disappearance = events.find((event) => event.kind === "disappearance");
  const reappearance = events.find((event) => event.kind === "reappearance");

  if (collected.size === 0 && !disappearance && !reappearance) return UNKNOWN;

  const ordered = [...collected.values()].sort((left, right) => left.ms - right.ms || left.value.localeCompare(right.value));
  const first = ordered[0];
  const latest = ordered[ordered.length - 1];
  const span =
    collected.size < 2 || !first || !latest
      ? null
      : Math.max(0, utcCalendarDayIndex(latest.ms) - utcCalendarDayIndex(first.ms));

  return {
    firstObservedAt: first?.value ?? null,
    latestObservedAt: latest?.value ?? null,
    observedSpanDays: span,
    ...(disappearance ? { disappearance: { missingAt: disappearance.missingAt } } : {}),
    ...(reappearance
      ? { reappearance: { missingAt: reappearance.missingAt, observedAt: reappearance.observedAt } }
      : {}),
  };
}

export function evaluateCustomerProductLifecycleBatch(
  input: ProductLifecycleReadInput,
): Map<string, CustomerProductLifecycleReading> {
  const readings = new Map<string, CustomerProductLifecycleReading>();
  const seen = new Set<string>();
  for (const family of input.families) {
    const key = productLifecycleFamilyKey(family.sourceId, family.familyId);
    if (seen.has(key)) continue;
    seen.add(key);
    readings.set(
      key,
      customerProductLifecycleReading({
        assessmentCutoff: input.assessmentCutoff,
        organizationId: input.organizationId,
        sourceId: family.sourceId,
        familyId: family.familyId,
        groups: input.groups,
        facts: input.facts,
      }),
    );
  }
  return readings;
}
