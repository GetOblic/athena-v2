/**
 * Deterministic Score V2 kernels and display rounding.
 * Family scores stay unrounded. Display uses half-up: floor(100 R + 0.5).
 */

export function clip(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function halfUpDisplay(rawScore: number): number {
  return Math.floor(100 * rawScore + 0.5);
}

export function assortmentScore(distinctCount: number): number {
  return clip((distinctCount - 1) / 5, 0, 1);
}

export function purchasabilityScore(availableCount: number, denominator: number): number {
  return availableCount / denominator;
}

export function rankingScore(position: number, denominator: number): number {
  return (denominator - position) / (denominator - 1);
}

export function rankingMovement(priorPosition: number, currentPosition: number, denominator: number): number {
  return clip((priorPosition - currentPosition) / (denominator - 1), -1, 1);
}

export function rankingEvolutionScore(snapshotScore: number, movement: number): number {
  return clip(snapshotScore + 0.15 * movement, 0, 1);
}

export function rankingPersistenceScore(
  evolutionScore: number,
  topQuartileHeld: boolean,
): number {
  return topQuartileHeld ? clip(evolutionScore + 0.05, 0, 1) : evolutionScore;
}

export function availabilityEvolutionScore(snapshotScore: number, deltaP: number): number {
  return clip(snapshotScore + 0.15 * deltaP, 0, 1);
}

export function freshnessFactor(ageDays: number): number {
  if (ageDays <= 8) return 1;
  if (ageDays <= 21) return 1 - ((ageDays - 8) / 13) * 0.6;
  return 0.2;
}

export function weightedRawScore(
  parts: ReadonlyArray<{ weight: number; score: number }>,
): number {
  return parts.reduce((total, part) => total + part.weight * part.score, 0);
}
