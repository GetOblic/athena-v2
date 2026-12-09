/**
 * Weekly acquisition is off unless this Monitor worker process is started
 * with ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane.
 * The first controlled source is Toscane. Any other value stays off.
 * An enabled gate arms on-demand acquisition for a claimed intelligence job.
 * It does not arm an idle sweep.
 * This module does not schedule, fetch, or store anything.
 */

export const ATHENA_MONITOR_WEEKLY_ACQUISITION_ENV = "ATHENA_MONITOR_WEEKLY_ACQUISITION";

export const WEEKLY_ACQUISITION_FIRST_SOURCE = "toscane" as const;

export type WeeklyAcquisitionGate =
  | { enabled: false; registeredSourceId: null }
  | { enabled: true; registeredSourceId: typeof WEEKLY_ACQUISITION_FIRST_SOURCE };

export function weeklyAcquisitionGate(
  env: Readonly<Record<string, string | undefined>> = process.env,
): WeeklyAcquisitionGate {
  const raw = env[ATHENA_MONITOR_WEEKLY_ACQUISITION_ENV];
  if (typeof raw !== "string") return { enabled: false, registeredSourceId: null };
  if (raw.trim().toLowerCase() !== WEEKLY_ACQUISITION_FIRST_SOURCE) {
    return { enabled: false, registeredSourceId: null };
  }
  return { enabled: true, registeredSourceId: WEEKLY_ACQUISITION_FIRST_SOURCE };
}
