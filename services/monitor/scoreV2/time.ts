/**
 * Explicit timestamp handling for Score V2.
 * The scoring engine never reads implicit system time.
 */

const DAY_MS = 86_400_000;
const EXPLICIT_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;

export type ExplicitInstant = {
  utcSeconds: bigint;
  fraction: string;
};

export function parseExplicitTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

function daysInUtcMonth(year: number, month: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

/**
 * Parse an ISO-8601 timestamp that includes an explicit timezone.
 * Fractional seconds keep their significant digits; trailing zeros are not
 * treated as extra precision.
 */
export function parseExplicitInstant(value: string | null | undefined): ExplicitInstant | null {
  if (typeof value !== "string") return null;
  const match = EXPLICIT_TIMESTAMP.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = (match[7] ?? "").replace(/0+$/, "");
  const zone = match[8]!;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInUtcMonth(year, month)) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  let offsetMinutes = 0;
  if (zone !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    const offsetHour = Number(zone.slice(1, 3));
    const offsetMinute = Number(zone.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) return null;
    offsetMinutes = sign * (offsetHour * 60 + offsetMinute);
  }
  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  local.setUTCHours(hour, minute, second, 0);
  const utcMs = local.getTime() - offsetMinutes * 60_000;
  if (!Number.isFinite(utcMs)) return null;
  return { utcSeconds: BigInt(Math.trunc(utcMs / 1000)), fraction };
}

export function sameExplicitInstant(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const leftInstant = parseExplicitInstant(left);
  const rightInstant = parseExplicitInstant(right);
  if (!leftInstant || !rightInstant) return false;
  return leftInstant.utcSeconds === rightInstant.utcSeconds && leftInstant.fraction === rightInstant.fraction;
}

export function explicitInstantKey(value: string): string | null {
  const instant = parseExplicitInstant(value);
  if (!instant) return null;
  return `${instant.utcSeconds}:${instant.fraction}`;
}

export function elapsedDays(laterMs: number, earlierMs: number): number {
  return (laterMs - earlierMs) / DAY_MS;
}

export function isOnOrBefore(timestampMs: number, cutoffMs: number): boolean {
  return timestampMs <= cutoffMs;
}
