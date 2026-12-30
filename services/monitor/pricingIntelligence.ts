/**
 * Read-time D01 / D02 / D05 / D07 from already retrieved retained evidence.
 * No I/O. Reuse does not create a new observation.
 * Missing reference price is not full-price status.
 * Equality with a previous, compare-at or list price is not full-price persistence.
 * D07 requires explicit regular-price authority.
 * Ranges are not compared with individual prices.
 */

import type {
  CustomerPriceAmount,
  CustomerPriceIncrease,
  CustomerPriceReduction,
  CustomerPriceRestoration,
  CustomerPricingIntelligenceReading,
  CustomerReferenceMeaning,
} from "@/lib/monitor/pricingIntelligence";
import { CUSTOMER_REFERENCE_MEANINGS, hasRegularPriceAuthority } from "@/lib/monitor/pricingIntelligence";
import type { MonitorObservationFact } from "@/services/monitor/monitorResultPage";
import { priceCents } from "@/services/monitor/monitorObservation";
import { weeklyReadOrganization } from "@/services/monitor/wsi/browserSfraCapabilities";
import {
  weeklyRecordEstablishedBy,
  type WeeklyCycleGroup,
} from "@/services/monitor/wsi/commercialProjection";
import type { WeeklyPriceFact, WeeklyProductRecord } from "@/services/monitor/wsi/weeklyIndicator";
import {
  explicitInstantKey,
  isOnOrBefore,
  parseExplicitTimestamp,
} from "@/services/monitor/scoreV2/time";

export type PricingIntelligenceFamilyRef = {
  sourceId: string;
  familyId: string;
};

export type PricingIntelligenceReadInput = {
  assessmentCutoff: string;
  organizationId: string;
  groups: readonly WeeklyCycleGroup[];
  facts: readonly MonitorObservationFact[];
  families: readonly PricingIntelligenceFamilyRef[];
};

type PricePoint = {
  key: string;
  observedAt: string;
  ms: number;
  currency: string;
  origin: "observed" | "cached";
  genuine: boolean;
  coverageComplete: boolean;
  categoryKeys: readonly string[];
  price: CustomerPriceAmount;
  reference: CustomerPriceAmount | null;
  referenceMeaning: CustomerReferenceMeaning | null;
};

const UNKNOWN: CustomerPricingIntelligenceReading = {
  selling: null,
  sellingObservedAt: null,
  sellingOrigin: null,
  reference: null,
  referenceMeaning: null,
  reduction: null,
  restoration: null,
  increase: null,
  fullPricePersistence: null,
};

export function pricingIntelligenceFamilyKey(sourceId: string, familyId: string): string {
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

function singleAmount(amount: string | null | undefined, currency: string | null | undefined): CustomerPriceAmount | null {
  if (typeof amount !== "string" || typeof currency !== "string") return null;
  if (!/^[A-Z]{3}$/.test(currency) || priceCents(amount) == null) return null;
  return { kind: "single", amount, currency };
}

function rangeAmount(
  minAmount: string | null | undefined,
  maxAmount: string | null | undefined,
  currency: string | null | undefined,
): CustomerPriceAmount | null {
  if (typeof minAmount !== "string" || typeof maxAmount !== "string" || typeof currency !== "string") return null;
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const minimum = priceCents(minAmount);
  const maximum = priceCents(maxAmount);
  if (minimum == null || maximum == null || minimum >= maximum) return null;
  return { kind: "range", minAmount, maxAmount, currency };
}

function sellingFromWeekly(price: WeeklyPriceFact | null): CustomerPriceAmount | null {
  if (!price || !price.currency) return null;
  if (price.amount != null) return singleAmount(price.amount, price.currency);
  return rangeAmount(price.minAmount, price.maxAmount, price.currency);
}

function referenceFromWeekly(
  price: WeeklyPriceFact | null,
  selling: CustomerPriceAmount,
): { amount: CustomerPriceAmount; meaning: CustomerReferenceMeaning } | null {
  if (!price || selling.kind !== "single" || !price.currency || price.currency !== selling.currency) return null;
  if (!price.referenceAmount || !price.referenceMeaning) return null;
  if (!CUSTOMER_REFERENCE_MEANINGS.includes(price.referenceMeaning)) return null;
  if (price.referenceOrigin !== "observed" && price.referenceOrigin !== "cached") return null;
  const amount = singleAmount(price.referenceAmount, price.currency);
  if (!amount) return null;
  return { amount, meaning: price.referenceMeaning };
}

function sameCategoryKeys(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

function comparablePair(prior: PricePoint, current: PricePoint): boolean {
  return (
    prior.genuine &&
    current.genuine &&
    prior.coverageComplete &&
    current.coverageComplete &&
    prior.currency === current.currency &&
    prior.price.kind === current.price.kind &&
    prior.key !== current.key &&
    prior.ms < current.ms &&
    sameCategoryKeys(prior.categoryKeys, current.categoryKeys)
  );
}

function reduced(prior: CustomerPriceAmount, current: CustomerPriceAmount): boolean {
  if (prior.kind === "single" && current.kind === "single") {
    const from = priceCents(prior.amount);
    const to = priceCents(current.amount);
    return from != null && to != null && to < from;
  }
  if (prior.kind === "range" && current.kind === "range") {
    const priorMin = priceCents(prior.minAmount);
    const priorMax = priceCents(prior.maxAmount);
    const currentMin = priceCents(current.minAmount);
    const currentMax = priceCents(current.maxAmount);
    if (priorMin == null || priorMax == null || currentMin == null || currentMax == null) return false;
    return currentMin <= priorMin && currentMax <= priorMax && (currentMin < priorMin || currentMax < priorMax);
  }
  return false;
}

function samePrice(left: CustomerPriceAmount, right: CustomerPriceAmount): boolean {
  if (left.kind !== right.kind || left.currency !== right.currency) return false;
  if (left.kind === "single" && right.kind === "single") return left.amount === right.amount;
  if (left.kind === "range" && right.kind === "range") {
    return left.minAmount === right.minAmount && left.maxAmount === right.maxAmount;
  }
  return false;
}

function higherThan(left: CustomerPriceAmount, right: CustomerPriceAmount): boolean {
  return reduced(left, right);
}

function addPoint(collected: Map<string, PricePoint>, point: PricePoint | null): void {
  if (!point) return;
  const existing = collected.get(point.key);
  if (!existing) {
    collected.set(point.key, point);
    return;
  }
  if (!samePrice(existing.price, point.price) || existing.currency !== point.currency) {
    collected.set(point.key, { ...existing, genuine: false, coverageComplete: false, reference: null, referenceMeaning: null });
    return;
  }
  if (
    existing.reference &&
    point.reference &&
    (!samePrice(existing.reference, point.reference) || existing.referenceMeaning !== point.referenceMeaning)
  ) {
    collected.set(point.key, { ...existing, genuine: false, coverageComplete: false, reference: null, referenceMeaning: null });
    return;
  }
  if (point.genuine && !existing.genuine) {
    collected.set(point.key, point);
    return;
  }
  if (!existing.reference && point.reference) {
    collected.set(point.key, { ...existing, reference: point.reference, referenceMeaning: point.referenceMeaning });
  }
}

function weeklyPoint(
  record: WeeklyProductRecord,
  cutoffMs: number,
): PricePoint | null {
  if (record.observationOutcome !== "observed" && record.observationOutcome !== "conflict" && record.observationOutcome !== "cached") {
    return null;
  }
  const price = record.payload.price;
  const selling = sellingFromWeekly(price);
  if (!selling || !price) return null;
  const instant = eligibleInstant(price.acquiredAt ?? record.acquiredAt ?? record.payload.acquiredAt, cutoffMs);
  if (!instant) return null;
  const origin = price.origin === "cached" || record.observationOutcome === "cached" ? "cached" : price.origin === "observed" ? "observed" : null;
  if (!origin) return null;
  const retained = referenceFromWeekly(price, selling);
  return {
    key: instant.key,
    observedAt: instant.value,
    ms: instant.ms,
    currency: selling.currency,
    origin,
    genuine: origin === "observed" && record.observationOutcome !== "cached",
    coverageComplete: record.coverageStatus === "complete" && record.payload.coverage.status === "complete",
    categoryKeys: record.categoryKeys,
    price: selling,
    reference: retained?.amount ?? null,
    referenceMeaning: retained?.meaning ?? null,
  };
}

function factPoint(fact: MonitorObservationFact, cutoffMs: number): PricePoint | null {
  const selling = singleAmount(fact.priceAmount, fact.currency);
  if (!selling) return null;
  const instant = eligibleInstant(fact.observedAt, cutoffMs);
  if (!instant) return null;
  return {
    key: instant.key,
    observedAt: instant.value,
    ms: instant.ms,
    currency: selling.currency,
    origin: fact.reused ? "cached" : "observed",
    genuine: !fact.reused,
    coverageComplete: true,
    categoryKeys: fact.categoryIds ?? [],
    price: selling,
    reference: null,
    referenceMeaning: null,
  };
}

function latestPoint(points: readonly PricePoint[]): PricePoint | null {
  if (points.length === 0) return null;
  return [...points].sort((left, right) => right.ms - left.ms || right.observedAt.localeCompare(left.observedAt))[0] ?? null;
}

function reductionOf(points: readonly PricePoint[]): CustomerPriceReduction | null {
  const genuine = points.filter((point) => point.genuine).sort((left, right) => left.ms - right.ms || left.observedAt.localeCompare(right.observedAt));
  if (genuine.length < 2) return null;
  const current = genuine[genuine.length - 1]!;
  for (let index = genuine.length - 2; index >= 0; index -= 1) {
    const prior = genuine[index]!;
    if (!comparablePair(prior, current)) continue;
    if (!reduced(prior.price, current.price)) return null;
    return {
      prior: prior.price,
      current: current.price,
      priorObservedAt: prior.observedAt,
      currentObservedAt: current.observedAt,
    };
  }
  return null;
}

function increased(prior: CustomerPriceAmount, current: CustomerPriceAmount): boolean {
  if (prior.kind !== current.kind || prior.currency !== current.currency) return false;
  if (prior.kind === "single" && current.kind === "single") {
    const priorCents = priceCents(prior.amount);
    const currentCents = priceCents(current.amount);
    return priorCents != null && currentCents != null && currentCents > priorCents;
  }
  if (prior.kind === "range" && current.kind === "range") {
    const priorMin = priceCents(prior.minAmount);
    const priorMax = priceCents(prior.maxAmount);
    const currentMin = priceCents(current.minAmount);
    const currentMax = priceCents(current.maxAmount);
    return (
      priorMin != null &&
      priorMax != null &&
      currentMin != null &&
      currentMax != null &&
      currentMin >= priorMin &&
      currentMax >= priorMax &&
      (currentMin > priorMin || currentMax > priorMax)
    );
  }
  return false;
}

function increaseOf(points: readonly PricePoint[]): CustomerPriceIncrease | null {
  const genuine = points.filter((point) => point.genuine).sort((left, right) => left.ms - right.ms || left.observedAt.localeCompare(right.observedAt));
  if (genuine.length < 2) return null;
  const current = genuine[genuine.length - 1]!;
  for (let index = genuine.length - 2; index >= 0; index -= 1) {
    const prior = genuine[index]!;
    if (!comparablePair(prior, current)) continue;
    if (!increased(prior.price, current.price)) return null;
    return {
      prior: prior.price,
      current: current.price,
      priorObservedAt: prior.observedAt,
      currentObservedAt: current.observedAt,
    };
  }
  return null;
}

function restorationOf(points: readonly PricePoint[]): CustomerPriceRestoration | null {
  const genuine = points.filter((point) => point.genuine).sort((left, right) => left.ms - right.ms || left.observedAt.localeCompare(right.observedAt));
  if (genuine.length < 3) return null;
  const current = genuine[genuine.length - 1]!;
  for (let reducedIndex = genuine.length - 2; reducedIndex >= 1; reducedIndex -= 1) {
    const reducedPoint = genuine[reducedIndex]!;
    if (!comparablePair(reducedPoint, current)) continue;
    if (!higherThan(current.price, reducedPoint.price)) continue;
    for (let priorIndex = reducedIndex - 1; priorIndex >= 0; priorIndex -= 1) {
      const priorHigher = genuine[priorIndex]!;
      if (!comparablePair(priorHigher, reducedPoint) || !comparablePair(priorHigher, current)) continue;
      if (!reduced(priorHigher.price, reducedPoint.price)) continue;
      if (!samePrice(priorHigher.price, current.price)) continue;
      return {
        restored: current.price,
        reduced: reducedPoint.price,
        restoredObservedAt: current.observedAt,
        reducedObservedAt: reducedPoint.observedAt,
        priorHigherObservedAt: priorHigher.observedAt,
      };
    }
  }
  return null;
}

function fullPricePersistenceOf(points: readonly PricePoint[]): CustomerPricingIntelligenceReading["fullPricePersistence"] {
  const genuine = points
    .filter(
      (point) =>
        point.genuine &&
        point.reference != null &&
        hasRegularPriceAuthority(point.referenceMeaning),
    )
    .sort((left, right) => left.ms - right.ms || left.observedAt.localeCompare(right.observedAt));
  if (genuine.length < 2) return null;
  const full = genuine.filter(
    (point) =>
      point.reference != null &&
      hasRegularPriceAuthority(point.referenceMeaning) &&
      samePrice(point.price, point.reference),
  );
  if (full.length < 2) return null;
  const latest = full[full.length - 1]!;
  for (let index = 0; index < full.length - 1; index += 1) {
    if (!comparablePair(full[index]!, latest)) return null;
    if (!samePrice(full[index]!.price, latest.price)) return null;
  }
  return { cycles: full.length, amount: latest.price };
}

export function customerPricingIntelligenceReading(input: {
  assessmentCutoff: string;
  organizationId: string;
  sourceId: string;
  familyId: string;
  groups: readonly WeeklyCycleGroup[];
  facts: readonly MonitorObservationFact[];
}): CustomerPricingIntelligenceReading {
  const cutoffMs = parseExplicitTimestamp(input.assessmentCutoff);
  if (cutoffMs == null || !input.familyId.trim() || !input.sourceId.trim()) return UNKNOWN;

  const weeklyCollected = new Map<string, PricePoint>();
  const factCollected = new Map<string, PricePoint>();
  for (const fact of input.facts) {
    if (fact.sourceId !== input.sourceId || fact.familyId !== input.familyId) continue;
    addPoint(factCollected, factPoint(fact, cutoffMs));
  }

  const group = input.groups.find((item) => item.registeredSourceId === input.sourceId);
  if (group) {
    for (const record of weeklyProductsForFamily(group, input.familyId)) {
      if (record.registeredSourceId !== input.sourceId) continue;
      if (!weeklyRowInOrganizationScope(record, input.sourceId, input.organizationId)) continue;
      if (!weeklyRecordEstablishedBy(record, input.assessmentCutoff)) continue;
      addPoint(weeklyCollected, weeklyPoint(record, cutoffMs));
    }
  }

  const weeklyPoints = [...weeklyCollected.values()];
  const factPoints = [...factCollected.values()];
  const weeklyGenuine = weeklyPoints.filter((point) => point.genuine);
  const movementPoints = weeklyGenuine.length >= 2 ? weeklyPoints : factPoints;
  const latest = latestPoint([...weeklyPoints, ...factPoints]);
  if (!latest) return UNKNOWN;

  const restoration = restorationOf(movementPoints);
  const reduction = reductionOf(movementPoints);
  return {
    selling: latest.price,
    sellingObservedAt: latest.observedAt,
    sellingOrigin: latest.origin,
    reference: latest.reference,
    referenceMeaning: latest.referenceMeaning,
    reduction,
    restoration,
    increase: restoration || reduction ? null : increaseOf(movementPoints),
    fullPricePersistence: fullPricePersistenceOf(movementPoints),
  };
}

export function evaluateCustomerPricingIntelligenceBatch(
  input: PricingIntelligenceReadInput,
): Map<string, CustomerPricingIntelligenceReading> {
  const readings = new Map<string, CustomerPricingIntelligenceReading>();
  const seen = new Set<string>();
  for (const family of input.families) {
    const key = pricingIntelligenceFamilyKey(family.sourceId, family.familyId);
    if (seen.has(key)) continue;
    seen.add(key);
    readings.set(
      key,
      customerPricingIntelligenceReading({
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

/** M8.4C diagnostic predicates, applied to a retained weekly price fact. */
export function weeklyPriceDiagnosticQualifies(price: WeeklyPriceFact | null | undefined): {
  completeSinglePrice: boolean;
  completeRangePrice: boolean;
} {
  if (!price || price.origin !== "observed") {
    return { completeSinglePrice: false, completeRangePrice: false };
  }
  return {
    completeSinglePrice: price.amount != null && price.minAmount == null && price.maxAmount == null,
    completeRangePrice: price.minAmount != null && price.maxAmount != null,
  };
}
