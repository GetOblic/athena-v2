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
 * It does not arm an idle sweep.
 * This module does not schedule, fetch, or store anything.
 */

export const ATHENA_MONITOR_WEEKLY_ACQUISITION_ENV = "ATHENA_MONITOR_WEEKLY_ACQUISITION";

export const WEEKLY_ACQUISITION_FIRST_SOURCE = "toscane" as const;

export const WEEKLY_ACQUISITION_SERVER_SOURCES = ["toscane", "armand-thiery", "pamela-scott"] as const;

export type WeeklyAcquisitionServerSource = (typeof WEEKLY_ACQUISITION_SERVER_SOURCES)[number];

export type WeeklyAcquisitionGate =
  | { enabled: false; registeredSourceId: null; registeredSourceIds?: readonly string[] }
  | { enabled: true; registeredSourceId: string; registeredSourceIds?: readonly string[] };

const WEEKLY_OFF: WeeklyAcquisitionGate = { enabled: false, registeredSourceId: null, registeredSourceIds: [] };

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

/** Sources the manual claimed-job path may acquire. Toscane-only gates stay Toscane-only. */
export function weeklyAcquisitionSourceIds(gate: WeeklyAcquisitionGate | undefined): readonly WeeklyAcquisitionServerSource[] {
  if (!gate?.enabled) return [];
  const raw = gate.registeredSourceIds && gate.registeredSourceIds.length > 0 ? gate.registeredSourceIds : [gate.registeredSourceId];
  return WEEKLY_ACQUISITION_SERVER_SOURCES.filter((sourceId) => raw.includes(sourceId));
}
