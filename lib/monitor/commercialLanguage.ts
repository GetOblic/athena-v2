/**
 * Customer sentences for observed weekly evidence.
 * Wording stays in tenant copy. This module only chooses the sentence the evidence supports.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";

type RankedPosition = {
  position: number;
  denominator: number;
  priorPosition: number | null;
  granularity?: "color_card" | "product_card";
};

export type CommercialLanguageCopy = {
  popularityRankOne: string;
  popularityRankMany: string;
  popularityMovedOne: string;
  popularityMovedMany: string;
  popularityRankOneProduct?: string;
  popularityRankManyProduct?: string;
  popularityMovedOneProduct?: string;
  popularityMovedManyProduct?: string;
  breadthOne: string;
  breadthMany: string;
  evolutionChanged: string;
  rangeAddedOne?: string;
  rangeAddedMany?: string;
  rangeRemovedOne?: string;
  rangeRemovedMany?: string;
  availabilityAllOne: string;
  availabilityAllMany: string;
  availabilityPartial: string;
  availabilityUnknownOne: string;
  availabilityUnknownMany: string;
  availabilityConflictOne: string;
  availabilityConflictMany: string;
  availabilityColorCoverage: string;
  priceReduced: string;
  priceIncreased: string;
};

export function formatCommercialOrdinal(position: number, locale: string): string {
  const language = locale.toLowerCase().slice(0, 2);
  if (language === "fr") return position === 1 ? "1er" : `${position}e`;
  if (language === "de") return `${position}.`;
  if (language === "es" || language === "it" || language === "pt") return `${position}.º`;
  const mod100 = position % 100;
  const mod10 = position % 10;
  const suffix =
    mod100 >= 11 && mod100 <= 13 ? "th" : mod10 === 1 ? "st" : mod10 === 2 ? "nd" : mod10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}

export function commercialSentences(
  reading: CommercialReading | null,
  positions: readonly RankedPosition[],
  copy: CommercialLanguageCopy,
  locale = "en",
): string[] {
  if (!reading) return [];
  const sentences: string[] = [];
  for (const row of positions) {
    const ordinal = formatCommercialOrdinal(row.position, locale);
    const values = { ordinal, denominator: String(row.denominator) };
    const productCard = row.granularity === "product_card";
    const rankOne = productCard && copy.popularityRankOneProduct ? copy.popularityRankOneProduct : copy.popularityRankOne;
    const rankMany = productCard && copy.popularityRankManyProduct ? copy.popularityRankManyProduct : copy.popularityRankMany;
    const movedOne = productCard && copy.popularityMovedOneProduct ? copy.popularityMovedOneProduct : copy.popularityMovedOne;
    const movedMany = productCard && copy.popularityMovedManyProduct ? copy.popularityMovedManyProduct : copy.popularityMovedMany;
    if (row.priorPosition == null) {
      sentences.push(interpolateTenantMessage(row.denominator === 1 ? rankOne : rankMany, values));
      continue;
    }
    sentences.push(
      interpolateTenantMessage(row.denominator === 1 ? movedOne : movedMany, {
        ...values,
        prior: formatCommercialOrdinal(row.priorPosition, locale),
      }),
    );
  }
  const colors = reading.breadth.colorCount;
  if ((reading.breadth.state === "observed" || reading.breadth.state === "cached") && colors != null && colors >= 1) {
    sentences.push(
      colors === 1 ? copy.breadthOne : interpolateTenantMessage(copy.breadthMany, { count: String(colors) }),
    );
  }
  if (
    reading.assortment.status === "changed" &&
    reading.assortment.added != null &&
    reading.assortment.removed != null &&
    (reading.assortment.added > 0 || reading.assortment.removed > 0)
  ) {
    const added = reading.assortment.added;
    const removed = reading.assortment.removed;
    if (added > 0 && removed > 0 && copy.rangeAddedOne && copy.rangeAddedMany && copy.rangeRemovedOne && copy.rangeRemovedMany) {
      const addedLabel = interpolateTenantMessage(added === 1 ? copy.rangeAddedOne : copy.rangeAddedMany, {
        count: String(added),
      });
      const removedLabel = interpolateTenantMessage(removed === 1 ? copy.rangeRemovedOne : copy.rangeRemovedMany, {
        count: String(removed),
      });
      sentences.push(`${addedLabel} · ${removedLabel}`);
    } else if (added > 0 && copy.rangeAddedOne && copy.rangeAddedMany) {
      sentences.push(
        interpolateTenantMessage(added === 1 ? copy.rangeAddedOne : copy.rangeAddedMany, { count: String(added) }),
      );
    } else if (removed > 0 && copy.rangeRemovedOne && copy.rangeRemovedMany) {
      sentences.push(
        interpolateTenantMessage(removed === 1 ? copy.rangeRemovedOne : copy.rangeRemovedMany, {
          count: String(removed),
        }),
      );
    } else {
      sentences.push(
        interpolateTenantMessage(copy.evolutionChanged, {
          added: String(added),
          removed: String(removed),
        }),
      );
    }
  }
  sentences.push(...availabilitySentences(reading, copy));
  if (
    reading.price.status === "comparable" &&
    reading.price.priorAmount &&
    (reading.price.direction === "reduced" || reading.price.direction === "increased")
  ) {
    const prior = [reading.price.priorAmount, reading.price.currency].filter(Boolean).join(" ");
    const template = reading.price.direction === "reduced" ? copy.priceReduced : copy.priceIncreased;
    sentences.push(interpolateTenantMessage(template, { prior }));
  }
  return sentences;
}

export function availabilitySentences(reading: CommercialReading, copy: CommercialLanguageCopy): string[] {
  const availability = reading.availability;
  if (availability.state !== "observed" || availability.confirmedInventory !== false) return [];
  const available = availability.available;
  const unavailable = availability.unavailable;
  const unknown = availability.unknown;
  const conflicting = availability.conflicting;
  if (available == null || unavailable == null || unknown == null || conflicting == null) return [];
  if ([available, unavailable, unknown, conflicting].some((count) => !Number.isInteger(count) || count < 0)) return [];
  const total = available + unavailable + unknown + conflicting;
  if (total <= 0) return [];
  const sentences: string[] = [];
  if (available === total) {
    sentences.push(
      total === 1 ? copy.availabilityAllOne : interpolateTenantMessage(copy.availabilityAllMany, { count: String(total) }),
    );
  } else {
    sentences.push(
      interpolateTenantMessage(copy.availabilityPartial, {
        available: String(available),
        total: String(total),
      }),
    );
  }
  if (unknown === 1) sentences.push(copy.availabilityUnknownOne);
  else if (unknown > 1) sentences.push(interpolateTenantMessage(copy.availabilityUnknownMany, { count: String(unknown) }));
  if (conflicting === 1) sentences.push(copy.availabilityConflictOne);
  else if (conflicting > 1) {
    sentences.push(interpolateTenantMessage(copy.availabilityConflictMany, { count: String(conflicting) }));
  }
  const observedColors = availability.observedColors;
  const knownColors = availability.knownColors;
  if (
    typeof observedColors === "number" &&
    typeof knownColors === "number" &&
    observedColors >= 1 &&
    knownColors > observedColors
  ) {
    sentences.push(
      interpolateTenantMessage(copy.availabilityColorCoverage, {
        observed: String(observedColors),
        known: String(knownColors),
      }),
    );
  }
  return sentences;
}

export function commercialSentenceText(
  reading: CommercialReading | null,
  positions: readonly RankedPosition[],
  copy: CommercialLanguageCopy,
  locale = "en",
): string {
  return commercialSentences(reading, positions, copy, locale)
    .map((sentence) => (/[.!?…]$/.test(sentence) ? sentence : `${sentence}.`))
    .join(" ");
}

/** Customer header for Also Worth Watching. Indicator sentences stay on the V2 tiles. */
export type WatchingRecommendationCopy = {
  watchingWhy: string;
  watchingPositionOne: string;
  watchingPositionMany: string;
  watchingPositionOneProduct?: string;
  watchingPositionManyProduct?: string;
  watchingRankFirst: string;
  watchingRankPlace: string;
  watchingMovedFirst: string;
  watchingMoved: string;
  watchingUnchanged: string;
  watchingBreadthOne: string;
  watchingBreadthMany: string;
  watchingWithAllSizeOne: string;
  watchingWithAllSizeMany: string;
  watchingWithPartialSize: string;
  watchingWithNoneSizeOne: string;
  watchingWithNoneSizeMany: string;
  watchingWithAllVariantOne: string;
  watchingWithAllVariantMany: string;
  watchingWithPartialVariant: string;
  watchingWithNoneVariantOne: string;
  watchingWithNoneVariantMany: string;
  watchingOnlyAllSizeOne: string;
  watchingOnlyAllSizeMany: string;
  watchingOnlyPartialSize: string;
  watchingOnlyNoneSizeOne: string;
  watchingOnlyNoneSizeMany: string;
  watchingOnlyAllVariantOne: string;
  watchingOnlyAllVariantMany: string;
  watchingOnlyPartialVariant: string;
  watchingOnlyNoneVariantOne: string;
  watchingOnlyNoneVariantMany: string;
  watchingUnknownSizeOne: string;
  watchingUnknownSizeMany: string;
  watchingUnknownVariantOne: string;
  watchingUnknownVariantMany: string;
  watchingConflictSizeOne: string;
  watchingConflictSizeMany: string;
  watchingConflictVariantOne: string;
  watchingConflictVariantMany: string;
  watchingAlsoRankedOne: string;
  watchingAlsoRankedMany: string;
  watchingAlsoRankedOneProduct?: string;
  watchingAlsoRankedManyProduct?: string;
  watchingNumbersBreadth: string;
  watchingNumbersSize: string;
  watchingNumbersVariant: string;
};

export type WatchingRecommendation = {
  heading: string;
  position: string;
  explanation: string;
  variantDimension: "size" | "variant";
};

function spellCount(count: number, words: string): string {
  if (!Number.isInteger(count) || count < 0) return String(count);
  const word = words.split("|")[count];
  return word && word.trim() ? word.trim() : String(count);
}

function finishSentence(text: string, locale: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const capitalized = trimmed.charAt(0).toLocaleUpperCase(locale) + trimmed.slice(1);
  return /[.!?…]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function confirmedVariantDimension(reading: CommercialReading): "size" | "variant" {
  return reading.catalog?.variantDimension === "size" ? "size" : "variant";
}

export function watchingRecommendation(
  reading: CommercialReading | null,
  positions: readonly RankedPosition[],
  copy: WatchingRecommendationCopy,
  locale = "en",
): WatchingRecommendation | null {
  if (!reading) return null;
  const variantDimension = confirmedVariantDimension(reading);
  const ranked = positions
    .filter(
      (row) =>
        Number.isInteger(row.position) &&
        Number.isInteger(row.denominator) &&
        row.position >= 1 &&
        row.denominator >= 1 &&
        row.position <= row.denominator,
    )
    .map((row) => ({ ...row }))
    .sort((left, right) => left.position - right.position || left.denominator - right.denominator);
  const primary = ranked[0] ?? null;
  const position = primary
    ? interpolateTenantMessage(
        primary.denominator === 1
          ? primary.granularity === "product_card" && copy.watchingPositionOneProduct
            ? copy.watchingPositionOneProduct
            : copy.watchingPositionOne
          : primary.granularity === "product_card" && copy.watchingPositionManyProduct
            ? copy.watchingPositionManyProduct
            : copy.watchingPositionMany,
        {
          position: String(primary.position),
          denominator: String(primary.denominator),
        },
      )
    : "";
  const sentences: string[] = [];
  if (primary) {
    sentences.push(finishSentence(rankSentence(primary, copy), locale));
    for (const extra of ranked.slice(1)) {
      sentences.push(
        finishSentence(
          interpolateTenantMessage(
            extra.denominator === 1
              ? extra.granularity === "product_card" && copy.watchingAlsoRankedOneProduct
                ? copy.watchingAlsoRankedOneProduct
                : copy.watchingAlsoRankedOne
              : extra.granularity === "product_card" && copy.watchingAlsoRankedManyProduct
                ? copy.watchingAlsoRankedManyProduct
                : copy.watchingAlsoRankedMany,
            {
            position: String(extra.position),
            denominator: String(extra.denominator),
          }),
          locale,
        ),
      );
    }
  }
  const breadth = breadthClause(reading, copy);
  const availability = availabilityClause(reading, copy, variantDimension);
  if (breadth && availability.joined) sentences.push(finishSentence(`${breadth}, ${availability.joined}`, locale));
  else if (breadth) sentences.push(finishSentence(breadth, locale));
  else if (availability.alone) sentences.push(finishSentence(availability.alone, locale));
  for (const extra of availability.extras) sentences.push(finishSentence(extra, locale));
  return {
    heading: copy.watchingWhy,
    position,
    explanation: sentences.filter(Boolean).join(" "),
    variantDimension,
  };
}

function rankSentence(row: RankedPosition, copy: WatchingRecommendationCopy): string {
  const prior = row.priorPosition;
  const moved = prior != null && Number.isInteger(prior) && prior >= 1;
  if (moved && prior === row.position) return copy.watchingUnchanged;
  if (moved && row.position === 1) return interpolateTenantMessage(copy.watchingMovedFirst, { prior: String(prior) });
  if (moved) {
    return interpolateTenantMessage(copy.watchingMoved, { prior: String(prior), position: String(row.position) });
  }
  if (row.position === 1) return copy.watchingRankFirst;
  return interpolateTenantMessage(copy.watchingRankPlace, { position: String(row.position) });
}

function breadthClause(reading: CommercialReading, copy: WatchingRecommendationCopy): string | null {
  const colors = reading.breadth.colorCount;
  if ((reading.breadth.state !== "observed" && reading.breadth.state !== "cached") || colors == null || colors < 1) {
    return null;
  }
  if (colors === 1) return copy.watchingBreadthOne;
  return interpolateTenantMessage(copy.watchingBreadthMany, { count: spellCount(colors, copy.watchingNumbersBreadth) });
}

function availabilityClause(
  reading: CommercialReading,
  copy: WatchingRecommendationCopy,
  dimension: "size" | "variant",
): { joined: string | null; alone: string | null; extras: string[] } {
  const empty = { joined: null, alone: null, extras: [] as string[] };
  const availability = reading.availability;
  if (availability.state !== "observed" || availability.confirmedInventory !== false) return empty;
  const available = availability.available;
  const unavailable = availability.unavailable;
  const unknown = availability.unknown;
  const conflicting = availability.conflicting;
  if (available == null || unavailable == null || unknown == null || conflicting == null) return empty;
  if ([available, unavailable, unknown, conflicting].some((count) => !Number.isInteger(count) || count < 0)) return empty;
  const total = available + unavailable + unknown + conflicting;
  if (total <= 0) return empty;
  const size = dimension === "size";
  const numbers = size ? copy.watchingNumbersSize : copy.watchingNumbersVariant;
  const count = spellCount(total, numbers);
  const availableWord = spellCount(available, numbers);
  let joined: string;
  let alone: string;
  if (available === total) {
    if (total === 1) {
      joined = size ? copy.watchingWithAllSizeOne : copy.watchingWithAllVariantOne;
      alone = size ? copy.watchingOnlyAllSizeOne : copy.watchingOnlyAllVariantOne;
    } else {
      joined = interpolateTenantMessage(size ? copy.watchingWithAllSizeMany : copy.watchingWithAllVariantMany, { count });
      alone = interpolateTenantMessage(size ? copy.watchingOnlyAllSizeMany : copy.watchingOnlyAllVariantMany, { count });
    }
  } else if (available === 0) {
    if (total === 1) {
      joined = size ? copy.watchingWithNoneSizeOne : copy.watchingWithNoneVariantOne;
      alone = size ? copy.watchingOnlyNoneSizeOne : copy.watchingOnlyNoneVariantOne;
    } else {
      joined = interpolateTenantMessage(size ? copy.watchingWithNoneSizeMany : copy.watchingWithNoneVariantMany, { count });
      alone = interpolateTenantMessage(size ? copy.watchingOnlyNoneSizeMany : copy.watchingOnlyNoneVariantMany, { count });
    }
  } else {
    const values = { available: availableWord, count };
    joined = interpolateTenantMessage(size ? copy.watchingWithPartialSize : copy.watchingWithPartialVariant, values);
    alone = interpolateTenantMessage(size ? copy.watchingOnlyPartialSize : copy.watchingOnlyPartialVariant, values);
  }
  const extras: string[] = [];
  if (unknown === 1) extras.push(size ? copy.watchingUnknownSizeOne : copy.watchingUnknownVariantOne);
  else if (unknown > 1) {
    extras.push(
      interpolateTenantMessage(size ? copy.watchingUnknownSizeMany : copy.watchingUnknownVariantMany, {
        count: spellCount(unknown, numbers),
      }),
    );
  }
  if (conflicting === 1) extras.push(size ? copy.watchingConflictSizeOne : copy.watchingConflictVariantOne);
  else if (conflicting > 1) {
    extras.push(
      interpolateTenantMessage(size ? copy.watchingConflictSizeMany : copy.watchingConflictVariantMany, {
        count: spellCount(conflicting, numbers),
      }),
    );
  }
  return { joined, alone, extras };
}
