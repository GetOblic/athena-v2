/**
 * Ranks the eligible analysis by the existing V1 order.
 * Popularity orders a tie only inside one confirmed ranking universe:
 * retailer, stable category identity, ranking rule, and denominator.
 * A display label is not that identity. Price and availability never change the order.
 * The full equal-score pool is ordered before the shortlist is cut.
 */

import { commercialSentenceText, type CommercialLanguageCopy } from "@/lib/monitor/commercialLanguage";
import { commercialJoinKey, type CommercialPopularityPosition, type CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import type { CustomerIntelligenceResult } from "@/lib/monitor/intelligenceResult";

/** How many highest-score products the shortlist shows. Not a score or popularity qualification. */
export const ATHENA_PICKS_SHORTLIST = 3;

/** Leading non-V1 products kept in one comparable popularity category. */
export const WATCHING_PER_CATEGORY = 3;

export type CommercialExplanationCopy = CommercialLanguageCopy;

export type ValidatedPopularity = {
  category: string;
  categoryIdentity: string;
  rankingRule: string | null;
  stableIdentity: boolean;
  position: number;
  denominator: number;
  priorPosition: number | null;
  granularity: "color_card" | "product_card";
};

export type PickEntry = {
  result: CustomerIntelligenceResult;
  reading: CommercialReading | null;
  /** Assigned category identities for this family. Not the V1 breadcrumb. */
  categoryIds?: readonly string[];
};

type RankKey = {
  sourceId: string;
  category: string;
  rule: string;
  denominator: number;
  granularity: "color_card" | "product_card";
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
    ((item.granularity === "color_card" && item.uniqueFamilyRank === false) ||
      (item.granularity === "product_card" && item.uniqueFamilyRank === true)) &&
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
    const identity = item.rankingCategory?.trim() || "";
    const rule = item.rankingRule?.trim() || "";
    const stableIdentity = identity.length > 0 && rule.length > 0;
    rows.push({
      category,
      categoryIdentity: stableIdentity ? identity : category,
      rankingRule: stableIdentity ? rule : null,
      stableIdentity,
      position: item.position,
      denominator: item.denominator,
      priorPosition: item.priorPosition,
      granularity: item.granularity,
    });
  }
  return rows;
}

function labelPool(breadcrumb: string | null, positions: readonly ValidatedPopularity[]): ValidatedPopularity[] {
  if (!breadcrumb) return [...positions];
  return positions.filter((row) => row.category === breadcrumb);
}

function singleUniverse(pool: readonly ValidatedPopularity[]): ValidatedPopularity | null {
  if (pool.length === 0) return null;
  const categories = new Set(pool.map((row) => row.categoryIdentity));
  const rules = new Set(pool.map((row) => row.rankingRule ?? ""));
  const denominators = new Set(pool.map((row) => row.denominator));
  const granularities = new Set(pool.map((row) => row.granularity));
  if (categories.size !== 1 || rules.size !== 1 || denominators.size !== 1 || granularities.size !== 1) return null;
  return [...pool].sort((left, right) => left.position - right.position)[0] ?? null;
}

/**
 * A confirmed browser rank is comparable by its stored category identity and rule.
 * Server rankings and label-only fixtures keep the previous display-label selection.
 * The V1 breadcrumb is not compared with a popularity label.
 */
function selectRank(
  breadcrumb: string | null,
  positions: readonly ValidatedPopularity[],
  assignedCategoryIds?: readonly string[],
): ValidatedPopularity | null {
  if (positions.length === 0) return null;
  const stable = positions.filter((row) => row.stableIdentity);
  if (stable.length === 0) return singleUniverse(labelPool(breadcrumb, positions));
  const assigned = new Set((assignedCategoryIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0));
  const matched = assigned.size > 0 ? stable.filter((row) => assigned.has(row.categoryIdentity)) : [];
  if (matched.length > 0) return singleUniverse(matched);
  return singleUniverse(stable);
}

function rankKey(
  sourceId: string,
  breadcrumb: string | null,
  positions: readonly ValidatedPopularity[],
  assignedCategoryIds?: readonly string[],
): RankKey | null {
  const chosen = selectRank(breadcrumb, positions, assignedCategoryIds);
  if (!chosen) return null;
  return {
    sourceId,
    category: chosen.categoryIdentity,
    rule: chosen.rankingRule ?? "",
    denominator: chosen.denominator,
    granularity: chosen.granularity,
    position: chosen.position,
  };
}

function sameUniverse(left: RankKey, right: RankKey): boolean {
  return (
    left.sourceId === right.sourceId &&
    left.category === right.category &&
    left.rule === right.rule &&
    left.denominator === right.denominator &&
    left.granularity === right.granularity
  );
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
      rankKey(
        entry.result.sourceId,
        categoryLabel(entry.result.category),
        validatedPopularity(entry.reading),
        entry.categoryIds,
      ),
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
    const id = `${row.key.sourceId}\u0000${row.key.category}\u0000${row.key.rule}\u0000${row.key.denominator}\u0000${row.key.granularity}`;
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

export function commercialExplanation(
  reading: CommercialReading | null,
  copy: CommercialExplanationCopy,
  locale = "en",
): string {
  return commercialSentenceText(reading, validatedPopularity(reading), copy, locale);
}
