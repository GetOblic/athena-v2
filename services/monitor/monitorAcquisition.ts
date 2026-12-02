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

/** How long a companion execution may wait before the browser sends its first batch. */
export const BROWSER_COMPANION_WAITING_MS = 30 * 60 * 1000;

/** Matches the companion's existing 20-minute collection bound. */
export const BROWSER_COMPANION_COLLECTION_MS = 20 * 60 * 1000;

/** Extra time after the collection bound so a reached finish can still commit. */
export const BROWSER_COMPANION_FINALIZATION_GRACE_MS = 2 * 60 * 1000;

export function browserCompanionWaitingDeadline(now: Date): string {
  return new Date(now.getTime() + BROWSER_COMPANION_WAITING_MS).toISOString();
}

export function browserCompanionAbsoluteCap(createdAt: string): number {
  return (
    Date.parse(createdAt) +
    BROWSER_COMPANION_WAITING_MS +
    BROWSER_COMPANION_COLLECTION_MS +
    BROWSER_COMPANION_FINALIZATION_GRACE_MS
  );
}

/** One collection window from the first accepted batch, never later than the absolute cap. */
export function browserCompanionCollectionDeadline(createdAt: string, now: Date): string {
  const proposed = now.getTime() + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS;
  return new Date(Math.min(proposed, browserCompanionAbsoluteCap(createdAt))).toISOString();
}

export function boundedBrowserCompanionDeadline(createdAt: string, requestedDeadlineAt: string): string {
  const requested = Date.parse(requestedDeadlineAt);
  const cap = browserCompanionAbsoluteCap(createdAt);
  const bounded = Math.min(Number.isFinite(requested) ? requested : cap, cap);
  return new Date(bounded).toISOString();
}

/** A claim lease may be refreshed, but it cannot move past the execution deadline. */
export function browserCompanionLease(now: Date, executionDeadlineAt: string | null): string {
  const proposed = browserCompanionWaitingDeadline(now);
  if (executionDeadlineAt && proposed > executionDeadlineAt) return executionDeadlineAt;
  return proposed;
}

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
