/**
 * Acquisition mode for a Monitor execution.
 * SERVER jobs stay with the existing worker.
 * BROWSER_COMPANION jobs stay with the signed-in customer's Chrome companion.
 * SFRA production access remains blocked for the server adapter.
 */

import { getMonitorSource, type MonitorAcquisitionMode } from "@/services/monitor/monitorSources";
import type { MonitorConfiguration, MonitorJob, MonitorSourceCoverage } from "@/services/monitor/monitorTypes";

export const BROWSER_COMPANION_ACTOR = "browser-companion";

export const SFRA_COMPANION_PARSER_VERSION = "sfra-companion-1";

export const BROWSER_COMPANION_HOLD_MS = 6 * 60 * 60 * 1000;

export function acquisitionModeForSource(sourceId: string): MonitorAcquisitionMode | null {
  return getMonitorSource(sourceId)?.acquisitionMode ?? null;
}

export function configurationAcquisitionMode(
  configuration: MonitorConfiguration,
): MonitorAcquisitionMode | "MIXED" | null {
  const modes = new Set(
    configuration.sources.map((source) => acquisitionModeForSource(source.sourceId)).filter(Boolean),
  );
  if (modes.size === 0) return null;
  if (modes.size > 1) return "MIXED";
  return [...modes][0] ?? null;
}

export function isBrowserCompanionJob(job: Pick<MonitorJob, "progress" | "claimedBy">): boolean {
  return (
    job.progress?.acquisitionMode === "BROWSER_COMPANION" ||
    job.claimedBy === BROWSER_COMPANION_ACTOR
  );
}

/** The server worker may claim Toscane and any earlier server job. It may not claim companion collection. */
export function serverWorkerMayClaim(job: Pick<MonitorJob, "progress" | "claimedBy">): boolean {
  return !isBrowserCompanionJob(job);
}

export function buildBrowserCompanionCoverage(
  configuration: MonitorConfiguration,
): MonitorSourceCoverage[] {
  return configuration.sources.map((source) => ({
    sourceId: source.sourceId,
    status: "pending",
    selection: source.selection,
    errorCode: null,
    familiesAnalyzed: 0,
    discoveryStatus: null,
    discoveryScopeKey:
      source.selection.mode === "whole_catalog"
        ? "whole_catalog"
        : (source.selection.categoryIds ?? []).join(","),
    discoveryCoverageId: null,
    discoveredAt: null,
    familiesDiscovered: 0,
    familiesExtracted: 0,
    familiesReused: 0,
    familiesMatching: 0,
    familiesFailed: 0,
  }));
}
