/**
 * Ranks the eligible analysis by the existing V1 order.
 * Popularity orders a tie only inside one source, category, and denominator.
 * Price and availability never change the order.
 */

import { commercialJoinKey, type CommercialPopularityPosition, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import type { CustomerIntelligenceResult } from "@/lib/monitor/intelligenceResult";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";

/** How many highest-score products the shortlist shows. Not a score or popularity qualification. */
export const ATHENA_PICKS_SHORTLIST = 3;

/** Leading non-V1 products kept in one comparable popularity category. */
export const WATCHING_PER_CATEGORY = 3;

export type CommercialExplanationCopy = {
  popularityPosition: string;
  popularityMove: string;
  breadthCount: string;
  evolutionUnchanged: string;
  evolutionChanged: string;
  availabilityCounts: string;
  priceReduced: string;
  priceIncreased: string;
  priceUnchanged: string;
};

export type ValidatedPopularity = {
  category: string;
  position: number;
  denominator: number;
  priorPosition: number | null;
};

export type PickEntry = {
  result: CustomerIntelligenceResult;
  reading: CommercialReading | null;
};

type RankKey = {
  sourceId: string;
  category: string;
  denominator: number;
  position: number;
};

function categoryLabel(category: string | null | undefined): string | null {
  if (!category || !category.trim()) return null;
  const label = humanCategoryLabel(category).trim();
  return label || null;
}

function isValidated(
  item: CommercialPopularityPosition,
): item is CommercialPopularityPosition & { position: number; denominator: number } {
  return (
    item.state === "reported" &&
    item.verifiedSales === false &&
    item.uniqueFamilyRank === false &&
    item.granularity === "color_card" &&
    typeof item.position === "number" &&
    typeof item.denominator === "number" &&
    Number.isInteger(item.position) &&
    Number.isInteger(item.denominator) &&
    item.position >= 1 &&
    item.denominator >= 1 &&
    item.position <= item.denominator
  );
}

export function validatedPopularity(reading: CommercialReading | null | undefined): ValidatedPopularity[] {
  if (!reading) return [];
  const rows: ValidatedPopularity[] = [];
  for (const item of reading.popularity) {
    if (!isValidated(item)) continue;
    const category = categoryLabel(item.category);
    if (!category) continue;
    rows.push({
      category,
      position: item.position,
      denominator: item.denominator,
      priorPosition: item.priorPosition,
    });
  }
  return rows;
}

function rankingPosition(category: string | null, positions: readonly ValidatedPopularity[]): ValidatedPopularity | null {
  if (positions.length === 0) return null;
  const pool = category ? positions.filter((row) => row.category === category) : positions;
  if (pool.length === 0) return null;
  const categories = new Set(pool.map((row) => row.category));
  const denominators = new Set(pool.map((row) => row.denominator));
  if (categories.size !== 1 || denominators.size !== 1) return null;
  return [...pool].sort((left, right) => left.position - right.position)[0] ?? null;
}

function rankKey(sourceId: string, category: string | null, positions: readonly ValidatedPopularity[]): RankKey | null {
  const chosen = rankingPosition(category, positions);
  if (!chosen) return null;
  return {
    sourceId,
    category: chosen.category,
    denominator: chosen.denominator,
    position: chosen.position,
  };
}

function sameUniverse(left: RankKey, right: RankKey): boolean {
  return left.sourceId === right.sourceId && left.category === right.category && left.denominator === right.denominator;
}

/**
 * Sorts a contiguous run that shares one popularity universe.
 * A missing or different universe stays where it is and splits the run.
 */
function sortComparableRuns<T>(items: readonly T[], keyOf: (item: T) => RankKey | null): T[] {
  const result: T[] = [];
  let index = 0;
  while (index < items.length) {
    const key = keyOf(items[index]);
    if (!key) {
      result.push(items[index]);
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < items.length) {
      const next = keyOf(items[end]);
      if (!next || !sameUniverse(key, next)) break;
      end += 1;
    }
    const run = items.slice(index, end).map((item, offset) => ({
      item,
      offset,
      position: keyOf(item)?.position ?? 0,
    }));
    run.sort((left, right) => left.position - right.position || left.offset - right.offset);
    for (const entry of run) result.push(entry.item);
    index = end;
  }
  return result;
}

function qualifyingScore(score: number): score is 3 | 4 | 5 {
  return score === 3 || score === 4 || score === 5;
}

export function rankQualifyingOpportunities(entries: readonly PickEntry[]): PickEntry[] {
  const indexed = entries
    .filter((entry) => qualifyingScore(entry.result.score.score))
    .map((entry, index) => ({ entry, index }));
  indexed.sort((left, right) => right.entry.result.score.score - left.entry.result.score.score || left.index - right.index);
  const bands: PickEntry[][] = [];
  for (const item of indexed) {
    const score = item.entry.result.score.score;
    const last = bands.at(-1);
    if (!last || last[0]?.result.score.score !== score) bands.push([item.entry]);
    else last.push(item.entry);
  }
  return bands.flatMap((band) =>
    sortComparableRuns(band, (entry) =>
      rankKey(entry.result.sourceId, categoryLabel(entry.result.category), validatedPopularity(entry.reading)),
    ),
  );
}

export function athenaPicksShortlist(entries: readonly PickEntry[]): PickEntry[] {
  const ranked = rankQualifyingOpportunities(entries);
  const best = ranked[0]?.result.score.score;
  if (best == null) return [];
  return ranked.filter((entry) => entry.result.score.score === best).slice(0, ATHENA_PICKS_SHORTLIST);
}

export function alsoWorthWatching(
  readings: readonly CommercialReading[],
  qualifiedKeys?: ReadonlySet<string>,
): CommercialReading[] {
  const seen = new Set<string>();
  const rows: { reading: CommercialReading; key: RankKey; index: number }[] = [];
  readings.forEach((reading, index) => {
    const join = commercialJoinKey(reading.sourceId, reading.productUrl);
    if (join && qualifiedKeys?.has(join)) return;
    const identity = join ?? reading.productUrl;
    if (seen.has(identity)) return;
    seen.add(identity);
    const positions = validatedPopularity(reading);
    const categories = new Set(positions.map((row) => row.category));
    const category = categories.size === 1 ? [...categories][0] ?? null : null;
    const key = rankKey(reading.sourceId, category, positions);
    if (!key) return;
    rows.push({ reading, key, index });
  });
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = `${row.key.sourceId}\u0000${row.key.category}\u0000${row.key.denominator}`;
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
  }
  const selected: typeof rows = [];
  for (const group of groups.values()) {
    group.sort((left, right) => left.key.position - right.key.position || left.index - right.index);
    selected.push(...group.slice(0, WATCHING_PER_CATEGORY));
  }
  return selected.map((row) => row.reading);
}

export function commercialExplanation(reading: CommercialReading | null, copy: CommercialExplanationCopy): string {
  if (!reading) return "";
  const parts: string[] = [];
  for (const row of validatedPopularity(reading)) {
    parts.push(
      row.priorPosition == null
        ? interpolateTenantMessage(copy.popularityPosition, {
            position: String(row.position),
            denominator: String(row.denominator),
          })
        : interpolateTenantMessage(copy.popularityMove, {
            prior: String(row.priorPosition),
            position: String(row.position),
            denominator: String(row.denominator),
          }),
    );
  }
  if ((reading.breadth.state === "observed" || reading.breadth.state === "cached") && reading.breadth.colorCount != null) {
    parts.push(interpolateTenantMessage(copy.breadthCount, { count: String(reading.breadth.colorCount) }));
  }
  if (reading.assortment.status === "unchanged") parts.push(copy.evolutionUnchanged);
  else if (reading.assortment.status === "changed" && reading.assortment.added != null && reading.assortment.removed != null) {
    parts.push(
      interpolateTenantMessage(copy.evolutionChanged, {
        added: String(reading.assortment.added),
        removed: String(reading.assortment.removed),
      }),
    );
  }
  const availability = reading.availability;
  if (
    availability.state === "observed" &&
    availability.confirmedInventory === false &&
    availability.available != null &&
    availability.unavailable != null &&
    availability.unknown != null &&
    availability.conflicting != null
  ) {
    parts.push(
      interpolateTenantMessage(copy.availabilityCounts, {
        available: String(availability.available),
        unavailable: String(availability.unavailable),
        unknown: String(availability.unknown),
        conflicting: String(availability.conflicting),
      }),
    );
  }
  if (reading.price.status === "comparable" && reading.price.priorAmount && reading.price.direction) {
    const prior = [reading.price.priorAmount, reading.price.currency].filter(Boolean).join(" ");
    const template =
      reading.price.direction === "reduced"
        ? copy.priceReduced
        : reading.price.direction === "increased"
          ? copy.priceIncreased
          : copy.priceUnchanged;
    parts.push(interpolateTenantMessage(template, { prior }));
  }
  return parts.join(" · ");
}
