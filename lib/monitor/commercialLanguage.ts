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
};

export type CommercialLanguageCopy = {
  popularityRankOne: string;
  popularityRankMany: string;
  popularityMovedOne: string;
  popularityMovedMany: string;
  breadthOne: string;
  breadthMany: string;
  evolutionChanged: string;
  availabilityAllOne: string;
  availabilityAllMany: string;
  availabilityPartial: string;
  availabilityUnknownOne: string;
  availabilityUnknownMany: string;
  availabilityConflictOne: string;
  availabilityConflictMany: string;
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
    if (row.priorPosition == null) {
      sentences.push(
        interpolateTenantMessage(row.denominator === 1 ? copy.popularityRankOne : copy.popularityRankMany, values),
      );
      continue;
    }
    sentences.push(
      interpolateTenantMessage(row.denominator === 1 ? copy.popularityMovedOne : copy.popularityMovedMany, {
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
    sentences.push(
      interpolateTenantMessage(copy.evolutionChanged, {
        added: String(reading.assortment.added),
        removed: String(reading.assortment.removed),
      }),
    );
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
