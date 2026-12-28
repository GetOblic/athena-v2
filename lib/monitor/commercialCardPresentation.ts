/**
 * Customer card-face commercial presentation.
 * Reuses existing qualified detectors. Presentation priority only, not scoring.
 * Colour-card ranking is never labelled as product-family popularity.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { CustomerPriceAmount, CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";

export const CARD_FACE_BADGE_LIMIT = 3;

export type CommercialCardBadge =
  | { id: "availability-loss"; kind: "movement"; count: number }
  | { id: "availability-recovery"; kind: "movement"; count: number }
  | {
      id: "price-reduction";
      kind: "movement";
      percent: number | null;
      prior: string;
      current: string;
    }
  | { id: "price-restoration"; kind: "movement"; amount: string }
  | { id: "position-improvement"; kind: "movement"; prior: number; position: number }
  | { id: "assortment-expansion"; kind: "movement"; added: number }
  | { id: "colour-breadth"; kind: "snapshot"; count: number }
  | { id: "variant-availability"; kind: "snapshot"; available: number; total: number }
  | {
      id: "popularity-rank";
      kind: "snapshot";
      position: number;
      denominator: number | null;
      granularity: "product_card" | "color_card";
    };

function money(price: CustomerPriceAmount): string {
  if (price.kind === "range") return `${price.minAmount}–${price.maxAmount} ${price.currency}`;
  return `${price.amount} ${price.currency}`;
}

function amountCents(amount: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return null;
  const [whole, fraction = ""] = amount.split(".");
  return Number(whole) * 100 + Number(`${fraction}00`.slice(0, 2));
}

/** Exact integer percent only. Ranges and non-integer drops stay as amounts. */
export function exactPriceReductionPercent(
  prior: CustomerPriceAmount,
  current: CustomerPriceAmount,
): number | null {
  if (prior.kind !== "single" || current.kind !== "single") return null;
  if (prior.currency !== current.currency) return null;
  const priorCents = amountCents(prior.amount);
  const currentCents = amountCents(current.amount);
  if (priorCents == null || currentCents == null || priorCents <= 0 || currentCents >= priorCents) return null;
  const drop = priorCents - currentCents;
  if ((drop * 100) % priorCents !== 0) return null;
  return (drop * 100) / priorCents;
}

function uniqueFamilyPopularity(reading: CommercialReading | null | undefined) {
  return reading?.popularity.find(
    (item) =>
      item.uniqueFamilyRank &&
      item.granularity === "product_card" &&
      item.state === "reported" &&
      item.comparable &&
      item.position != null &&
      item.priorPosition != null,
  );
}

function reportedPopularity(reading: CommercialReading | null | undefined) {
  return reading?.popularity.find((item) => item.state === "reported" && item.position != null);
}

function availabilityTotal(reading: CommercialReading): number | null {
  const availability = reading.availability;
  if (availability.state !== "observed") return null;
  const counts = [availability.available, availability.unavailable, availability.unknown, availability.conflicting];
  if (counts.some((count) => count == null || !Number.isInteger(count) || count < 0)) return null;
  const total = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
  return total > 0 ? total : null;
}

function movementBadges(input: {
  commercial?: CommercialReading | null;
  scoreV2?: CustomerScoreV2Reading | null;
  pricing?: CustomerPricingIntelligenceReading | null;
}): CommercialCardBadge[] {
  const badges: CommercialCardBadge[] = [];
  const movement = input.scoreV2?.familyEligibility.B02B03.eligible
    ? input.scoreV2.qualifiedAvailabilityMovement
    : null;
  if (movement && movement.lossCount > 0) {
    badges.push({ id: "availability-loss", kind: "movement", count: movement.lossCount });
  }
  if (movement && movement.recoveryCount > 0) {
    badges.push({ id: "availability-recovery", kind: "movement", count: movement.recoveryCount });
  }
  if (input.pricing?.reduction) {
    badges.push({
      id: "price-reduction",
      kind: "movement",
      percent: exactPriceReductionPercent(input.pricing.reduction.prior, input.pricing.reduction.current),
      prior: money(input.pricing.reduction.prior),
      current: money(input.pricing.reduction.current),
    });
  }
  if (input.pricing?.restoration) {
    badges.push({
      id: "price-restoration",
      kind: "movement",
      amount: money(input.pricing.restoration.restored),
    });
  }
  const popularity = uniqueFamilyPopularity(input.commercial);
  if (
    input.scoreV2?.familyEligibility.C04.eligible &&
    popularity &&
    popularity.position != null &&
    popularity.priorPosition != null &&
    popularity.position < popularity.priorPosition
  ) {
    badges.push({
      id: "position-improvement",
      kind: "movement",
      prior: popularity.priorPosition,
      position: popularity.position,
    });
  }
  const added = input.commercial?.assortment.added;
  if (
    input.scoreV2?.familyEligibility.A02.eligible &&
    input.scoreV2.qualifiers.includes("ASSORTMENT_EXPANSION") &&
    input.commercial?.assortment.status === "changed" &&
    added != null &&
    added > 0
  ) {
    badges.push({ id: "assortment-expansion", kind: "movement", added });
  }
  return badges;
}

function snapshotBadges(
  commercial: CommercialReading | null | undefined,
  used: ReadonlySet<CommercialCardBadge["id"]>,
): CommercialCardBadge[] {
  if (!commercial || commercial.evidence === "missing" || commercial.evidence === "failed") return [];
  const badges: CommercialCardBadge[] = [];
  const breadth = commercial.breadth.colorCount;
  if (
    !used.has("assortment-expansion") &&
    (commercial.breadth.state === "observed" || commercial.breadth.state === "cached") &&
    breadth != null &&
    breadth >= 1
  ) {
    badges.push({ id: "colour-breadth", kind: "snapshot", count: breadth });
  }
  const total = availabilityTotal(commercial);
  if (
    !used.has("availability-loss") &&
    !used.has("availability-recovery") &&
    total != null &&
    commercial.availability.available != null
  ) {
    badges.push({
      id: "variant-availability",
      kind: "snapshot",
      available: commercial.availability.available,
      total,
    });
  }
  const popularity = reportedPopularity(commercial);
  if (!used.has("position-improvement") && popularity?.position != null) {
    badges.push({
      id: "popularity-rank",
      kind: "snapshot",
      position: popularity.position,
      denominator: popularity.denominator,
      granularity: popularity.granularity,
    });
  }
  return badges;
}

export function commercialCardFaceBadges(input: {
  commercial?: CommercialReading | null;
  scoreV2?: CustomerScoreV2Reading | null;
  pricing?: CustomerPricingIntelligenceReading | null;
}): CommercialCardBadge[] {
  const movement = movementBadges(input);
  const used = new Set(movement.map((badge) => badge.id));
  const filled = [...movement, ...snapshotBadges(input.commercial, used)];
  return filled.slice(0, CARD_FACE_BADGE_LIMIT);
}
