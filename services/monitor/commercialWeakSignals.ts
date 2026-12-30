/**
 * Read-time commercial weak signals from already retained weekly evidence.
 * No I/O. Cached reuse is not a new observation. Unknown is not zero.
 * Storefront availability is not confirmed inventory.
 */

import { getMonitorSource } from "@/services/monitor/monitorSources";
import { colourIdentityAuthorityForSource } from "@/services/monitor/scoreV2/adapter";
import {
  colourSetChange,
  distinctExactIdentities,
} from "@/services/monitor/scoreV2/eligibility";
import { rankingScore } from "@/services/monitor/scoreV2/math";
import { sfraCoverageSemantics } from "@/services/monitor/sfraColorRecovery";
import type { ColourIdentityAuthority } from "@/services/monitor/scoreV2/types";
import { trustworthySizeLabel } from "@/services/monitor/solusquareProduct";
import {
  retainedColourLabel,
  variantIdentity,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
  type WeeklyVariantState,
} from "@/services/monitor/wsi/weeklyIndicator";

export type CommercialColourEvolution = {
  status: "qualified" | "withheld" | "initial";
  added: number | null;
  removed: number | null;
  /** Present only when every added colour has a trustworthy label on the current observation. */
  addedLabels?: string[];
  /** Present only when every removed colour has a trustworthy label on the prior observation. */
  removedLabels?: string[];
};

export type CommercialVariantBreadth = {
  established: boolean;
  count: number | null;
};

export type CommercialColourAvailability = {
  /** Trustworthy source colour name. Absent when only an opaque identity exists. */
  label: string | null;
  observed: number;
  available: number;
  unavailable: number;
  unknown: number;
  conflicting: number;
  coverage: "established" | "partial";
  /** Present only when the colour universe and states are established. */
  availableOfTotal: { available: number; total: number } | null;
};

export type CommercialVariantPersistence = {
  unavailableCount: number;
  observationCount: 3;
  /** Current-week size labels. Absent when labels cannot be presented reliably. */
  labels?: string[];
};

export type CommercialRepeatedAvailabilityCycles = {
  variantCount: number;
  observationCount: 3;
  reversalCount: number;
  /** Current-week size labels. Absent when labels cannot be presented reliably. */
  labels?: string[];
};

export type SizeIdentityAuthority = "source_size_option_id" | "source_size_label" | "unknown";

export type CommercialSizeAvailability = {
  /** Trustworthy source size label. Internal option identities are not exposed. */
  label: string;
  observed: number;
  available: number;
  unavailable: number;
  unknown: number;
  conflicting: number;
  coverage: "established" | "partial";
  availableOfTotal: { available: number; total: number } | null;
};

export type CommercialSizeEvolution = {
  status: "qualified" | "withheld" | "initial";
  addedSizes: number | null;
  removedSizes: number | null;
  addedVariants: number | null;
  removedVariants: number | null;
  changedAvailability: number | null;
  changedLabels: number | null;
};

export type CommercialProminentRankingPersistence = {
  observationCount: 3;
  topQuartile: true;
};

export type CommercialFamilyLifecycleEvent = {
  kind: "disappearance" | "reappearance";
  missingAt: string | null;
  observedAt: string | null;
};

const WITHHELD_COLOUR: CommercialColourEvolution = { status: "withheld", added: null, removed: null };

function genuineObserved(record: WeeklyProductRecord | null | undefined): record is WeeklyProductRecord {
  if (!record) return false;
  if (record.observationOutcome !== "observed" && record.observationOutcome !== "conflict") return false;
  if (record.coverageStatus !== "complete" || record.payload.coverage.status !== "complete") return false;
  if (record.payload.colors?.origin === "cached") return false;
  return true;
}

function colourAuthority(record: WeeklyProductRecord): ColourIdentityAuthority {
  return colourIdentityAuthorityForSource(record.registeredSourceId);
}

function completeColourSet(record: WeeklyProductRecord): string[] | null {
  const colors = record.payload.colors;
  if (!colors || colors.origin !== "observed") return null;
  const identities = distinctExactIdentities(colors.ids);
  if (identities.length < 1 || colors.count !== identities.length) return null;
  return identities;
}

function longitudinalColourAuthority(authority: ColourIdentityAuthority): boolean {
  return authority === "source_color_or_variant_id" || authority === "mands_colourway";
}

export function familyVariantUniverseEstablished(record: WeeklyProductRecord): boolean {
  const variants = record.payload.variants ?? [];
  if (variants.length === 0 || record.coverageStatus !== "complete") return false;
  const knownColorIds = record.payload.colors?.ids ?? [];
  const observedColorIds = variants.map((variant) => variant.colorId);
  const knownColors = record.payload.colors?.count ?? knownColorIds.length;
  const observedColors = new Set(observedColorIds.filter((colorId) => colorId.trim().length > 0)).size;
  if (knownColors < 1 || observedColors !== knownColors) return false;
  return (
    sfraCoverageSemantics({
      listingComplete: true,
      knownColorIds,
      observedColorIds,
    }).observedVariantCoverage === "complete"
  );
}

export function colourSetEvolution(
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): CommercialColourEvolution {
  if (!prior) return { status: "initial", added: null, removed: null };
  if (!genuineObserved(prior) || !genuineObserved(current)) return WITHHELD_COLOUR;
  const authority = colourAuthority(current);
  if (authority !== colourAuthority(prior)) return WITHHELD_COLOUR;
  if (!longitudinalColourAuthority(authority)) return WITHHELD_COLOUR;
  const priorIds = completeColourSet(prior);
  const currentIds = completeColourSet(current);
  if (!priorIds || !currentIds) return WITHHELD_COLOUR;
  const change = colourSetChange(
    { authority, identities: priorIds, complete: true, conflict: false, origin: "observed", acquiredAt: prior.acquiredAt },
    { authority, identities: currentIds, complete: true, conflict: false, origin: "observed", acquiredAt: current.acquiredAt },
  );
  const addedLabels = namedColourLabels(current, change.added);
  const removedLabels = namedColourLabels(prior, change.removed);
  return {
    status: "qualified",
    added: change.added.length,
    removed: change.removed.length,
    ...(addedLabels ? { addedLabels } : {}),
    ...(removedLabels ? { removedLabels } : {}),
  };
}

export function variantBreadthOf(record: WeeklyProductRecord): CommercialVariantBreadth {
  if (record.observationOutcome === "missing" || record.observationOutcome === "failed") {
    return { established: false, count: null };
  }
  if (!familyVariantUniverseEstablished(record)) return { established: false, count: null };
  const identities = new Set(
    (record.payload.variants ?? [])
      .filter((variant) => variant.colorId.trim().length > 0 && variant.optionId.trim().length > 0)
      .map((variant) => variantIdentity(variant)),
  );
  if (identities.size < 1) return { established: false, count: null };
  return { established: true, count: identities.size };
}

function colourLabel(
  record: WeeklyProductRecord,
  authority: ColourIdentityAuthority,
  colorId: string,
): string | null {
  if (authority === "source_provided_colour_name") {
    const label = colorId.trim();
    return label.length > 0 ? label : null;
  }
  return retainedColourLabel(record, colorId);
}

function namedColourLabels(record: WeeklyProductRecord, colorIds: readonly string[]): string[] | null {
  if (colorIds.length === 0) return null;
  const authority = colourAuthority(record);
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const colorId of colorIds) {
    const label = colourLabel(record, authority, colorId);
    if (!label) return null;
    if (seen.has(label)) return null;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

function countStates(variants: readonly WeeklyVariantFact[]): Record<WeeklyVariantState, number> {
  const counts: Record<WeeklyVariantState, number> = {
    AVAILABLE: 0,
    UNAVAILABLE: 0,
    UNKNOWN: 0,
    CONFLICTING: 0,
  };
  for (const variant of variants) counts[variant.state] += 1;
  return counts;
}

export function colourAvailabilityOf(record: WeeklyProductRecord): CommercialColourAvailability[] {
  if (record.observationOutcome === "missing" || record.observationOutcome === "failed") return [];
  const variants = record.payload.variants;
  if (!variants || variants.length === 0) return [];
  const authority = colourAuthority(record);
  const familyEstablished = familyVariantUniverseEstablished(record);
  const grouped = new Map<string, WeeklyVariantFact[]>();
  for (const variant of variants) {
    const colorId = variant.colorId.trim();
    if (!colorId) continue;
    const current = grouped.get(colorId);
    if (current) current.push(variant);
    else grouped.set(colorId, [variant]);
  }
  const known = new Set(distinctExactIdentities(record.payload.colors?.ids ?? []));
  const readings: CommercialColourAvailability[] = [];
  for (const [colorId, rows] of [...grouped.entries()].sort((left, right) => left[0].localeCompare(right[0]))) {
    const counts = countStates(rows);
    const observed = rows.length;
    const established =
      familyEstablished &&
      known.has(colorId) &&
      counts.UNKNOWN === 0 &&
      counts.CONFLICTING === 0 &&
      observed > 0;
    readings.push({
      label: colourLabel(record, authority, colorId),
      observed,
      available: counts.AVAILABLE,
      unavailable: counts.UNAVAILABLE,
      unknown: counts.UNKNOWN,
      conflicting: counts.CONFLICTING,
      coverage: established ? "established" : "partial",
      availableOfTotal: established ? { available: counts.AVAILABLE, total: observed } : null,
    });
  }
  return readings;
}

function variantStateMap(record: WeeklyProductRecord): Map<string, WeeklyVariantState> | null {
  if (!genuineObserved(record) || !familyVariantUniverseEstablished(record)) return null;
  const map = new Map<string, WeeklyVariantState>();
  for (const variant of record.payload.variants ?? []) {
    const id = variantIdentity(variant).trim();
    if (!id) return null;
    if (map.has(id)) return null;
    map.set(id, variant.state);
  }
  return map.size > 0 ? map : null;
}

function consecutiveGenuineSeries(
  earlier: WeeklyProductRecord | null,
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): [WeeklyProductRecord, WeeklyProductRecord, WeeklyProductRecord] | null {
  if (!genuineObserved(earlier) || !genuineObserved(prior) || !genuineObserved(current)) return null;
  if (earlier.cycleKey === prior.cycleKey || prior.cycleKey === current.cycleKey || earlier.cycleKey === current.cycleKey) {
    return null;
  }
  if (earlier.familyId !== current.familyId || prior.familyId !== current.familyId) return null;
  if (earlier.registeredSourceId !== current.registeredSourceId || prior.registeredSourceId !== current.registeredSourceId) {
    return null;
  }
  return [earlier, prior, current];
}

export function persistentVariantUnavailability(
  earlier: WeeklyProductRecord | null,
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): CommercialVariantPersistence | null {
  const series = consecutiveGenuineSeries(earlier, prior, current);
  if (!series) return null;
  const maps = series.map(variantStateMap);
  if (maps.some((map) => map == null)) return null;
  const [first, second, third] = maps as [Map<string, WeeklyVariantState>, Map<string, WeeklyVariantState>, Map<string, WeeklyVariantState>];
  let unavailableCount = 0;
  for (const [id, state] of first) {
    if (state !== "UNAVAILABLE") continue;
    if (second.get(id) !== "UNAVAILABLE" || third.get(id) !== "UNAVAILABLE") continue;
    unavailableCount += 1;
  }
  if (unavailableCount < 1) return null;
  const labels = namedLabelsForIdentities(
    current,
    [...first.entries()]
      .filter(([id, state]) => state === "UNAVAILABLE" && second.get(id) === "UNAVAILABLE" && third.get(id) === "UNAVAILABLE")
      .map(([id]) => id),
  );
  return labels
    ? { unavailableCount, observationCount: 3, labels }
    : { unavailableCount, observationCount: 3 };
}

function explicitAvailability(state: WeeklyVariantState | undefined): state is "AVAILABLE" | "UNAVAILABLE" {
  return state === "AVAILABLE" || state === "UNAVAILABLE";
}

export function repeatedAvailabilityCycles(
  earlier: WeeklyProductRecord | null,
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): CommercialRepeatedAvailabilityCycles | null {
  const series = consecutiveGenuineSeries(earlier, prior, current);
  if (!series) return null;
  const maps = series.map(variantStateMap);
  if (maps.some((map) => map == null)) return null;
  const [first, second, third] = maps as [Map<string, WeeklyVariantState>, Map<string, WeeklyVariantState>, Map<string, WeeklyVariantState>];
  let variantCount = 0;
  let reversalCount = 0;
  for (const [id, start] of first) {
    const mid = second.get(id);
    const end = third.get(id);
    if (!explicitAvailability(start) || !explicitAvailability(mid) || !explicitAvailability(end)) continue;
    const firstMove = start !== mid;
    const secondMove = mid !== end;
    if (firstMove && secondMove && start === end) {
      variantCount += 1;
      reversalCount += 2;
    }
  }
  if (variantCount < 1) return null;
  const labels = namedLabelsForIdentities(
    current,
    [...first.entries()]
      .filter(([id, start]) => {
        const mid = second.get(id);
        const end = third.get(id);
        if (!explicitAvailability(start) || !explicitAvailability(mid) || !explicitAvailability(end)) return false;
        return start !== mid && mid !== end && start === end;
      })
      .map(([id]) => id),
  );
  return labels
    ? { variantCount, observationCount: 3, reversalCount, labels }
    : { variantCount, observationCount: 3, reversalCount };
}

function uniqueFamilyRank(record: WeeklyProductRecord): {
  position: number;
  denominator: number;
  scopeKey: string;
  granularity: string;
} | null {
  if (!genuineObserved(record)) return null;
  const facts = (record.payload.popularity ?? []).filter(
    (fact) =>
      fact.complete &&
      fact.sortValidated &&
      fact.representsUniqueFamilyRank === true &&
      fact.granularity === "product_card" &&
      fact.representsVerifiedSales === false &&
      fact.position != null &&
      fact.denominator != null &&
      Number.isInteger(fact.position) &&
      Number.isInteger(fact.denominator) &&
      fact.denominator >= 2 &&
      fact.position >= 1 &&
      fact.position <= fact.denominator,
  );
  if (facts.length !== 1) return null;
  const fact = facts[0]!;
  return {
    position: fact.position!,
    denominator: fact.denominator!,
    scopeKey: fact.scopeKey,
    granularity: fact.granularity,
  };
}

export function prominentRankingPersistence(
  earlier: WeeklyProductRecord | null,
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): CommercialProminentRankingPersistence | null {
  const series = consecutiveGenuineSeries(earlier, prior, current);
  if (!series) return null;
  const ranks = series.map(uniqueFamilyRank);
  if (ranks.some((rank) => rank == null)) return null;
  const [first, second, third] = ranks as [
    NonNullable<ReturnType<typeof uniqueFamilyRank>>,
    NonNullable<ReturnType<typeof uniqueFamilyRank>>,
    NonNullable<ReturnType<typeof uniqueFamilyRank>>,
  ];
  if (
    first.scopeKey !== third.scopeKey ||
    second.scopeKey !== third.scopeKey ||
    first.denominator !== third.denominator ||
    second.denominator !== third.denominator ||
    first.granularity !== third.granularity
  ) {
    return null;
  }
  const held = [first, second, third].every((rank) => rankingScore(rank.position, rank.denominator) >= 0.75);
  return held ? { observationCount: 3, topQuartile: true } : null;
}

function qualifiedMissing(record: WeeklyProductRecord | null | undefined): record is WeeklyProductRecord {
  return Boolean(
    record &&
      record.observationOutcome === "missing" &&
      record.coverageStatus === "complete" &&
      record.payload.coverage.status === "complete",
  );
}

function previouslyObserved(record: WeeklyProductRecord | null | undefined): record is WeeklyProductRecord {
  return Boolean(
    record &&
      (record.observationOutcome === "observed" || record.observationOutcome === "conflict") &&
      record.coverageStatus === "complete",
  );
}

export function familyLifecycleEvents(input: {
  earlier: WeeklyProductRecord | null;
  prior: WeeklyProductRecord | null;
  current: WeeklyProductRecord | null;
}): CommercialFamilyLifecycleEvent[] {
  const events: CommercialFamilyLifecycleEvent[] = [];
  const { earlier, prior, current } = input;
  if (current && qualifiedMissing(current) && (previouslyObserved(prior) || previouslyObserved(earlier))) {
    if (prior && prior.familyId !== current.familyId) return [];
    if (earlier && earlier.familyId !== current.familyId) return [];
    events.push({
      kind: "disappearance",
      missingAt: current.finalizedAt ?? current.createdAt,
      observedAt: null,
    });
  }
  if (
    current &&
    previouslyObserved(current) &&
    prior &&
    qualifiedMissing(prior) &&
    previouslyObserved(earlier) &&
    earlier.familyId === current.familyId &&
    prior.familyId === current.familyId &&
    earlier.registeredSourceId === current.registeredSourceId
  ) {
    events.push({
      kind: "reappearance",
      missingAt: prior.finalizedAt ?? prior.createdAt,
      observedAt: current.acquiredAt ?? current.payload.acquiredAt,
    });
  }
  return events;
}

const WITHHELD_SIZE: CommercialSizeEvolution = {
  status: "withheld",
  addedSizes: null,
  removedSizes: null,
  addedVariants: null,
  removedVariants: null,
  changedAvailability: null,
  changedLabels: null,
};

export function sizeIdentityAuthorityForSource(registeredSourceId: string): SizeIdentityAuthority {
  const source = getMonitorSource(registeredSourceId);
  if (!source) return "unknown";
  if (source.adapter === "solusquare" || source.adapter === "sfra") return "source_size_option_id";
  if (source.adapter === "shopify") return "source_size_label";
  return "unknown";
}

function lengthKey(variant: WeeklyVariantFact): string {
  return variant.lengthId?.trim() ?? "";
}

function displaySizeLabel(variant: WeeklyVariantFact): string | null {
  const size = trustworthySizeLabel(variant.size);
  if (!size) return null;
  const length = lengthKey(variant);
  return length ? `${size} · ${length}` : size;
}

function displayVariantLabel(record: WeeklyProductRecord, variant: WeeklyVariantFact): string | null {
  const size = displaySizeLabel(variant);
  if (!size) return null;
  const colour = colourLabel(record, colourAuthority(record), variant.colorId.trim());
  return colour ? `${colour} / ${size}` : size;
}

function sizeGroupKey(variant: WeeklyVariantFact, authority: SizeIdentityAuthority): string | null {
  const length = lengthKey(variant);
  if (authority === "source_size_option_id") {
    const optionId = variant.optionId.trim();
    return optionId ? `${optionId}\u0000${length}` : null;
  }
  if (authority === "source_size_label") {
    const size = trustworthySizeLabel(variant.size);
    return size ? `${size}\u0000${length}` : null;
  }
  return null;
}

function familyHasAnySizeLabel(record: WeeklyProductRecord): boolean {
  return (record.payload.variants ?? []).some((variant) => trustworthySizeLabel(variant.size) != null);
}

function namedLabelsForIdentities(record: WeeklyProductRecord, identities: readonly string[]): string[] | null {
  if (identities.length === 0) return null;
  const byId = new Map((record.payload.variants ?? []).map((variant) => [variantIdentity(variant), variant]));
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const id of identities) {
    const variant = byId.get(id);
    if (!variant) return null;
    const label = displayVariantLabel(record, variant);
    if (!label) return null;
    if (seen.has(label)) return null;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

type SizeGroup = {
  key: string;
  label: string | null;
  variants: WeeklyVariantFact[];
};

function sizeGroupsOf(record: WeeklyProductRecord): SizeGroup[] | null {
  const authority = sizeIdentityAuthorityForSource(record.registeredSourceId);
  if (authority === "unknown") return null;
  const variants = record.payload.variants ?? [];
  if (variants.length === 0) return null;
  const grouped = new Map<string, WeeklyVariantFact[]>();
  for (const variant of variants) {
    const key = sizeGroupKey(variant, authority);
    if (!key) {
      if (authority === "source_size_label") return null;
      continue;
    }
    const current = grouped.get(key);
    if (current) current.push(variant);
    else grouped.set(key, [variant]);
  }
  if (grouped.size === 0) return null;
  const groups: SizeGroup[] = [];
  const labels = new Map<string, number>();
  for (const [key, rows] of grouped) {
    const distinct = new Set(rows.map((row) => displaySizeLabel(row)).filter((label): label is string => Boolean(label)));
    const unlabeled = rows.some((row) => displaySizeLabel(row) == null);
    const label = distinct.size === 1 && !unlabeled ? [...distinct][0]! : null;
    if (label) labels.set(label, (labels.get(label) ?? 0) + 1);
    groups.push({ key, label, variants: rows });
  }
  return groups.map((group) => ({
    ...group,
    label: group.label && (labels.get(group.label) ?? 0) === 1 ? group.label : null,
  }));
}

export function sizeAvailabilityOf(record: WeeklyProductRecord): CommercialSizeAvailability[] {
  if (record.observationOutcome === "missing" || record.observationOutcome === "failed") return [];
  if (!familyHasAnySizeLabel(record)) return [];
  const groups = sizeGroupsOf(record);
  if (!groups) return [];
  const familyEstablished = familyVariantUniverseEstablished(record);
  const readings: CommercialSizeAvailability[] = [];
  for (const group of groups.sort((left, right) => (left.label ?? left.key).localeCompare(right.label ?? right.key))) {
    if (!group.label) continue;
    const counts = countStates(group.variants);
    const observed = group.variants.length;
    const established =
      familyEstablished &&
      counts.UNKNOWN === 0 &&
      counts.CONFLICTING === 0 &&
      observed > 0;
    readings.push({
      label: group.label,
      observed,
      available: counts.AVAILABLE,
      unavailable: counts.UNAVAILABLE,
      unknown: counts.UNKNOWN,
      conflicting: counts.CONFLICTING,
      coverage: established ? "established" : "partial",
      availableOfTotal: established ? { available: counts.AVAILABLE, total: observed } : null,
    });
  }
  return readings;
}

function sizeIdentitySet(record: WeeklyProductRecord): Map<string, { label: string; variants: Map<string, WeeklyVariantFact> }> | null {
  if (!genuineObserved(record) || !familyVariantUniverseEstablished(record)) return null;
  if (!familyHasAnySizeLabel(record)) return null;
  const groups = sizeGroupsOf(record);
  if (!groups || groups.some((group) => group.label == null)) return null;
  const identities = new Map<string, { label: string; variants: Map<string, WeeklyVariantFact> }>();
  for (const group of groups) {
    const variants = new Map<string, WeeklyVariantFact>();
    for (const variant of group.variants) {
      const id = variantIdentity(variant);
      if (!id || variants.has(id)) return null;
      variants.set(id, variant);
    }
    identities.set(group.key, { label: group.label!, variants });
  }
  return identities.size > 0 ? identities : null;
}

export function sizeRangeEvolution(
  prior: WeeklyProductRecord | null,
  current: WeeklyProductRecord,
): CommercialSizeEvolution {
  if (!prior) return { ...WITHHELD_SIZE, status: "initial" };
  if (!genuineObserved(prior) || !genuineObserved(current)) return WITHHELD_SIZE;
  if (prior.familyId !== current.familyId || prior.registeredSourceId !== current.registeredSourceId) return WITHHELD_SIZE;
  const authority = sizeIdentityAuthorityForSource(current.registeredSourceId);
  if (authority === "unknown" || authority !== sizeIdentityAuthorityForSource(prior.registeredSourceId)) return WITHHELD_SIZE;
  const priorSet = sizeIdentitySet(prior);
  const currentSet = sizeIdentitySet(current);
  if (!priorSet || !currentSet) return WITHHELD_SIZE;
  const priorVariants = new Map([...priorSet.values()].flatMap((group) => [...group.variants.entries()]));
  const currentVariants = new Map([...currentSet.values()].flatMap((group) => [...group.variants.entries()]));
  let addedVariants = 0;
  let removedVariants = 0;
  let changedAvailability = 0;
  let changedLabels = 0;
  for (const [id, variant] of currentVariants) {
    const earlier = priorVariants.get(id);
    if (!earlier) {
      addedVariants += 1;
      continue;
    }
    if (earlier.state !== variant.state && explicitAvailability(earlier.state) && explicitAvailability(variant.state)) {
      changedAvailability += 1;
    }
    const priorLabel = displaySizeLabel(earlier);
    const currentLabel = displaySizeLabel(variant);
    if (priorLabel && currentLabel && priorLabel !== currentLabel) changedLabels += 1;
  }
  for (const id of priorVariants.keys()) {
    if (!currentVariants.has(id)) removedVariants += 1;
  }
  const labelIdentityShift = authority === "source_size_label" && changedLabels > 0;
  let addedSizes = 0;
  let removedSizes = 0;
  if (!labelIdentityShift) {
    for (const key of currentSet.keys()) {
      if (!priorSet.has(key)) addedSizes += 1;
    }
    for (const key of priorSet.keys()) {
      if (!currentSet.has(key)) removedSizes += 1;
    }
  }
  return {
    status: "qualified",
    addedSizes: labelIdentityShift ? null : addedSizes,
    removedSizes: labelIdentityShift ? null : removedSizes,
    addedVariants,
    removedVariants,
    changedAvailability,
    changedLabels,
  };
}
