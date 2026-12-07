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

/**
 * One slot per retailer in the immutable snapshot.
 * A single-retailer execution keeps the original 30 + 20 + 2 minute cap.
 * Additional retailers add the same bounded slot. The count cannot grow after enqueue.
 */
export function browserCompanionRetailerCount(sourceCount: number): number {
  return Number.isInteger(sourceCount) && sourceCount > 0 ? sourceCount : 1;
}

export function browserCompanionAbsoluteCap(createdAt: string, retailerCount = 1): number {
  return (
    Date.parse(createdAt) +
    browserCompanionRetailerCount(retailerCount) *
      (BROWSER_COMPANION_WAITING_MS + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS)
  );
}

/** One collection window from the first accepted batch of the current retailer, never later than the absolute cap. */
export function browserCompanionCollectionDeadline(createdAt: string, now: Date, retailerCount = 1): string {
  const proposed = now.getTime() + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS;
  return new Date(Math.min(proposed, browserCompanionAbsoluteCap(createdAt, retailerCount))).toISOString();
}

/** The next retailer may wait, but only inside the snapshot cap and never earlier than the current deadline. */
export function browserCompanionNextRetailerDeadline(
  createdAt: string,
  currentDeadlineAt: string | null,
  requestedDeadlineAt: string,
  retailerCount = 1,
): string {
  const bounded = Date.parse(boundedBrowserCompanionDeadline(createdAt, requestedDeadlineAt, retailerCount));
  const current = currentDeadlineAt ? Date.parse(currentDeadlineAt) : 0;
  const cap = browserCompanionAbsoluteCap(createdAt, retailerCount);
  return new Date(Math.min(Math.max(Number.isFinite(current) ? current : 0, bounded), cap)).toISOString();
}

export function boundedBrowserCompanionDeadline(
  createdAt: string,
  requestedDeadlineAt: string,
  retailerCount = 1,
): string {
  const requested = Date.parse(requestedDeadlineAt);
  const cap = browserCompanionAbsoluteCap(createdAt, retailerCount);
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

const TERMINAL_BROWSER_COVERAGE = new Set<MonitorSourceCoverage["status"]>([
  "completed",
  "partial",
  "failed",
  "blocked",
  "cancelled",
]);

export type BrowserCompanionRetailerOutcome = "completed" | "partial" | "failed" | "blocked" | "cancelled";

/** Outcome stored beside coverage. Partial covers limited coverage and an interrupted open retailer. */
export function browserCompanionRetailerOutcome(
  status: MonitorSourceCoverage["status"],
): BrowserCompanionRetailerOutcome {
  if (status === "completed" || status === "failed" || status === "blocked" || status === "cancelled") {
    return status;
  }
  return "partial";
}

/**
 * Expiration keeps every finished retailer and interrupts only open scopes.
 * The outcome map is rebuilt from that coverage so the two records cannot disagree.
 */
export function recoverBrowserCompanionCoverage(coverage: readonly MonitorSourceCoverage[]): {
  sourceCoverage: MonitorSourceCoverage[];
  retailerOutcomes: Partial<Record<string, BrowserCompanionRetailerOutcome>>;
} {
  const sourceCoverage = coverage.map((source) =>
    TERMINAL_BROWSER_COVERAGE.has(source.status)
      ? source
      : {
          ...source,
          status: "partial" as const,
          discoveryStatus: "partial" as const,
          discoveryCoverageId: null,
          errorCode: "COLLECTION_INTERRUPTED",
        },
  );
  const retailerOutcomes: Partial<Record<string, BrowserCompanionRetailerOutcome>> = {};
  for (const source of sourceCoverage) {
    retailerOutcomes[source.sourceId] = browserCompanionRetailerOutcome(source.status);
  }
  return { sourceCoverage, retailerOutcomes };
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
