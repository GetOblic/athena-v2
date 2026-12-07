/**
 * Customer-side reading of the existing Monitor name rule.
 * The authoritative parser remains services/monitor/monitorConfig.ts.
 * This helper does not accept a configuration and does not invent a default name.
 */

export const MONITOR_NAME_MAX = 120;

export type MonitorNameState = "empty" | "invalid" | "ready";

export function assessMonitorName(name: string): MonitorNameState {
  const text = name.trim();
  if (!text) return "empty";
  if (text.length > MONITOR_NAME_MAX) return "invalid";
  for (const character of text) {
    if (character.charCodeAt(0) < 32) return "invalid";
  }
  return "ready";
}
