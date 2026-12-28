/**
 * Read-time C01 from already retrieved retained weekly evidence.
 * No I/O. Reuse does not create a new observation.
 * Unsupported retailers remain unknown.
 */

import type {
  CustomerCataloguePositionItem,
  CustomerCataloguePositionReading,
} from "@/lib/monitor/cataloguePosition";
import { weeklyReadOrganization } from "@/services/monitor/wsi/browserSfraCapabilities";
import {
  weeklyRecordEstablishedBy,
  type WeeklyCycleGroup,
} from "@/services/monitor/wsi/commercialProjection";
import type { WeeklyProductRecord } from "@/services/monitor/wsi/weeklyIndicator";
import { isOnOrBefore, parseExplicitTimestamp } from "@/services/monitor/scoreV2/time";

export type CataloguePositionFamilyRef = {
  sourceId: string;
  familyId: string;
};

export type CataloguePositionReadInput = {
  assessmentCutoff: string;
  organizationId: string;
  groups: readonly WeeklyCycleGroup[];
  families: readonly CataloguePositionFamilyRef[];
};

const UNKNOWN: CustomerCataloguePositionReading = { positions: [] };

export function cataloguePositionFamilyKey(sourceId: string, familyId: string): string {
  return `${sourceId}\u0000${familyId}`;
}

function weeklyRowInOrganizationScope(
  record: WeeklyProductRecord,
  registeredSourceId: string,
  organizationId: string,
): boolean {
  const expected = weeklyReadOrganization(registeredSourceId, organizationId);
  return (record.organizationId ?? null) === expected;
}

function weeklyProductsForFamily(group: WeeklyCycleGroup, familyId: string): WeeklyProductRecord[] {
  return [...group.earlier, ...group.previous, ...group.current].filter(
    (record): record is WeeklyProductRecord =>
      record.recordKind === "product" && record.familyId === familyId,
  );
}

function qualifyingPosition(
  record: WeeklyProductRecord,
  cutoffMs: number,
): CustomerCataloguePositionItem | null {
  if (record.observationOutcome !== "observed" && record.observationOutcome !== "conflict") return null;
  const fact = record.payload.defaultPosition;
  if (!fact || fact.defaultSortValidated !== true || fact.representsVerifiedSales !== false) return null;
  if (!Number.isInteger(fact.position) || fact.position < 1) return null;
  if (fact.complete) {
    if (fact.denominator == null || !Number.isInteger(fact.denominator) || fact.denominator < fact.position) {
      return null;
    }
  } else if (fact.denominator != null) {
    return null;
  }
  const observedAt = fact.acquiredAt || record.acquiredAt;
  if (typeof observedAt !== "string" || observedAt.trim() === "") return null;
  const ms = parseExplicitTimestamp(observedAt);
  if (ms == null || !isOnOrBefore(ms, cutoffMs)) return null;
  return {
    scopeKey: fact.scopeKey,
    position: fact.position,
    denominator: fact.complete ? fact.denominator : null,
    complete: fact.complete,
    observedAt,
  };
}

export function customerCataloguePositionReading(input: {
  assessmentCutoff: string;
  organizationId: string;
  sourceId: string;
  familyId: string;
  groups: readonly WeeklyCycleGroup[];
}): CustomerCataloguePositionReading {
  const cutoffMs = parseExplicitTimestamp(input.assessmentCutoff);
  if (cutoffMs == null || !input.familyId.trim() || !input.sourceId.trim()) return UNKNOWN;

  const group = input.groups.find((item) => item.registeredSourceId === input.sourceId);
  if (!group) return UNKNOWN;

  const latestByScope = new Map<string, CustomerCataloguePositionItem & { ms: number }>();
  for (const record of weeklyProductsForFamily(group, input.familyId)) {
    if (record.registeredSourceId !== input.sourceId) continue;
    if (!weeklyRowInOrganizationScope(record, input.sourceId, input.organizationId)) continue;
    if (!weeklyRecordEstablishedBy(record, input.assessmentCutoff)) continue;
    if (!group.allowedCategoryKeys.includes(record.categoryKeys[0] ?? "")) continue;
    const item = qualifyingPosition(record, cutoffMs);
    if (!item) continue;
    const ms = parseExplicitTimestamp(item.observedAt);
    if (ms == null) continue;
    const existing = latestByScope.get(item.scopeKey);
    if (!existing || ms > existing.ms || (ms === existing.ms && item.observedAt > existing.observedAt)) {
      latestByScope.set(item.scopeKey, { ...item, ms });
    }
  }

  const positions = [...latestByScope.values()]
    .sort((left, right) => left.scopeKey.localeCompare(right.scopeKey))
    .map((item) => ({
      scopeKey: item.scopeKey,
      position: item.position,
      denominator: item.denominator,
      complete: item.complete,
      observedAt: item.observedAt,
    }));
  return positions.length > 0 ? { positions } : UNKNOWN;
}

export function evaluateCustomerCataloguePositionBatch(
  input: CataloguePositionReadInput,
): Map<string, CustomerCataloguePositionReading> {
  const readings = new Map<string, CustomerCataloguePositionReading>();
  const seen = new Set<string>();
  for (const family of input.families) {
    const key = cataloguePositionFamilyKey(family.sourceId, family.familyId);
    if (seen.has(key)) continue;
    seen.add(key);
    readings.set(
      key,
      customerCataloguePositionReading({
        assessmentCutoff: input.assessmentCutoff,
        organizationId: input.organizationId,
        sourceId: family.sourceId,
        familyId: family.familyId,
        groups: input.groups,
      }),
    );
  }
  return readings;
}
