/**
 * Explicit timestamp handling for Score V2.
 * The scoring engine never reads implicit system time.
 */

const DAY_MS = 86_400_000;

export function parseExplicitTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

export function elapsedDays(laterMs: number, earlierMs: number): number {
  return (laterMs - earlierMs) / DAY_MS;
}

export function isOnOrBefore(timestampMs: number, cutoffMs: number): boolean {
  return timestampMs <= cutoffMs;
}
