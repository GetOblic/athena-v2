/**
 * Weekly acquisition is off unless this Monitor worker process is started
 * with an allowlist this module accepts.
 * ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane enables Toscane only.
 * A later deployment can add Armand Thiery with
 * ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane,armand-thiery.
 * Pamela Scott joins that list only when the process is started with
 * ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane,armand-thiery,pamela-scott.
 * Any other token stays off.
 * An enabled gate arms on-demand acquisition for a claimed intelligence job.
 * Idle scheduled acquisition also requires ATHENA_MONITOR_WEEKLY_SCHEDULE=on.
 * Absent or any other schedule value keeps the current manual-only behavior.
 * This module does not fetch or store anything.
 */

export const ATHENA_MONITOR_WEEKLY_ACQUISITION_ENV = "ATHENA_MONITOR_WEEKLY_ACQUISITION";

export const ATHENA_MONITOR_WEEKLY_SCHEDULE_ENV = "ATHENA_MONITOR_WEEKLY_SCHEDULE";

export const WEEKLY_ACQUISITION_FIRST_SOURCE = "toscane" as const;

export const WEEKLY_ACQUISITION_SERVER_SOURCES = ["toscane", "armand-thiery", "pamela-scott"] as const;

export type WeeklyAcquisitionServerSource = (typeof WEEKLY_ACQUISITION_SERVER_SOURCES)[number];

export const WEEKLY_SCHEDULE_TIME_ZONE = "Europe/Paris";

export const WEEKLY_SCHEDULE_HOUR = 14;

export type WeeklyAcquisitionGate =
  | { enabled: false; registeredSourceId: null; registeredSourceIds?: readonly string[] }
  | { enabled: true; registeredSourceId: string; registeredSourceIds?: readonly string[] };

const WEEKLY_OFF: WeeklyAcquisitionGate = { enabled: false, registeredSourceId: null, registeredSourceIds: [] };

const PARIS_WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function isServerSource(value: string): value is WeeklyAcquisitionServerSource {
  return (WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes(value);
}

export function weeklyAcquisitionGate(
  env: Readonly<Record<string, string | undefined>> = process.env,
): WeeklyAcquisitionGate {
  const raw = env[ATHENA_MONITOR_WEEKLY_ACQUISITION_ENV];
  if (typeof raw !== "string") return WEEKLY_OFF;
  const tokens = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (tokens.length === 1 && tokens[0] === WEEKLY_ACQUISITION_FIRST_SOURCE) {
    return { enabled: true, registeredSourceId: WEEKLY_ACQUISITION_FIRST_SOURCE, registeredSourceIds: [WEEKLY_ACQUISITION_FIRST_SOURCE] };
  }
  if (tokens.length === 0 || tokens.some((token) => !isServerSource(token))) return WEEKLY_OFF;
  const registeredSourceIds = WEEKLY_ACQUISITION_SERVER_SOURCES.filter((sourceId) => tokens.includes(sourceId));
  const registeredSourceId = registeredSourceIds[0];
  if (!registeredSourceId) return WEEKLY_OFF;
  return { enabled: true, registeredSourceId, registeredSourceIds: [...registeredSourceIds] };
}

/** Exact "on" arms idle Monday acquisition. Any other value stays manual-only. */
export function weeklyScheduleEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[ATHENA_MONITOR_WEEKLY_SCHEDULE_ENV] === "on";
}

function parisScheduleParts(now: Date): { weekday: number; hour: number } | null {
  if (Number.isNaN(now.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WEEKLY_SCHEDULE_TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const weekday = PARIS_WEEKDAY_INDEX[parts.find((part) => part.type === "weekday")?.value ?? ""];
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  if (!weekday || !Number.isInteger(hour)) return null;
  return { weekday, hour: hour === 24 ? 0 : hour };
}

/**
 * Eligible Paris weekly window: Monday 14:00 through Sunday 23:59 Europe/Paris.
 * Monday before 14:00 stays closed, including the Sunday/Monday UTC boundary.
 * The UTC ISO cycle key is unchanged; this predicate only decides whether the
 * current instant may start a scheduled pass for that cycle.
 */
export function weeklyScheduledAcquisitionDue(now: Date): boolean {
  const paris = parisScheduleParts(now);
  if (!paris) return false;
  if (paris.weekday === 1) return paris.hour >= WEEKLY_SCHEDULE_HOUR;
  return paris.weekday >= 2 && paris.weekday <= 7;
}

/** Sources the manual claimed-job path may acquire. Toscane-only gates stay Toscane-only. */
export function weeklyAcquisitionSourceIds(gate: WeeklyAcquisitionGate | undefined): readonly WeeklyAcquisitionServerSource[] {
  if (!gate?.enabled) return [];
  const raw = gate.registeredSourceIds && gate.registeredSourceIds.length > 0 ? gate.registeredSourceIds : [gate.registeredSourceId];
  return WEEKLY_ACQUISITION_SERVER_SOURCES.filter((sourceId) => raw.includes(sourceId));
}
