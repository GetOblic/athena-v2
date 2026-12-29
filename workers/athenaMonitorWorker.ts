/**
 * athena-v2-monitor-worker — dedicated Monitor execution process.
 *
 * Server-only. It does not claim Athena intelligence, deep-scrape, or generation jobs.
 * It does not edit PM2 process definitions and it does not start itself on import.
 * Future process name: athena-v2-monitor-worker.
 */
import {
  bindAcquisitionEconomics,
  createAcquisitionEconomicsLedger,
  instrumentAcquisitionFetch,
  jobCanBeginAcquisitionEconomics,
  readServerAcquisitionEconomics,
  type AcquisitionEconomicsLedger,
} from "@/services/monitor/acquisitionEconomics";
import { executeMonitorJob } from "@/services/monitor/monitorEngine";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import {
  createMonitorPageFetch,
  createMonitorResources,
  type MonitorResourceTracker,
} from "@/services/monitor/monitorHttp";
import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import { bindShopifyEvidenceExecution } from "@/services/monitor/shopifyAdapter";
import { bindVtexEvidenceExecution } from "@/services/monitor/vtexAdapter";
import {
  MONITOR_CLAIM_BACKOFF_CAP_MS,
  MONITOR_CLAIM_BACKOFF_MAX_STEP,
  MONITOR_JOB_FAILURE_FINALIZE_ATTEMPTS,
  monitorClaimBackoffMs,
  monitorFailureBackoffMs,
  monitorJobFailureDiagnostic,
  monitorJobFailureDisposition,
} from "@/services/monitor/monitorJobContainment";
import { ATHENA_MONITOR_WORKER_DEFAULTS, ATHENA_MONITOR_WORKER_NAME } from "@/services/monitor/monitorRuntime";
import type { MonitorService } from "@/services/monitor/monitorService";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { isTerminalMonitorStatus, type MonitorJob } from "@/services/monitor/monitorTypes";
import { acquireWeeklySource, shareFetchedProductPages } from "@/services/monitor/wsi/weeklyAcquisition";
import {
  weeklyAcquisitionGate,
  weeklyAcquisitionSourceIds,
  weeklyScheduleEnabled,
  weeklyScheduledAcquisitionDue,
  type WeeklyAcquisitionGate,
} from "@/services/monitor/wsi/weeklyAcquisitionGate";
import { isoWeekCycleKey, WEEKLY_OWNERSHIP_LEASE_MS, weeklyRefusalLogFields } from "@/services/monitor/wsi/weeklyIndicator";

export function bindMonitorWorkerSignals(onStop: () => void): () => void {
  const stop = () => onStop();
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return () => {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  };
}

export async function runAthenaMonitorWorker(input: {
  service: MonitorService;
  store: MonitorStore;
  fetchPage?: MonitorPageFetch;
  resources?: MonitorResourceTracker;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  shouldStop: () => boolean;
  forceFresh?: boolean;
  closeOnStop?: boolean;
  pollIntervalMs?: number;
  /**
   * Absent or disabled keeps the worker on V1 claims only.
   * When enabled, a claimed intelligence job acquires that monitor's categories.
   * Idle scheduled acquisition also requires weeklySchedule.
   * Production main() passes weeklyAcquisitionGate() and weeklyScheduleEnabled().
   * Tests do not.
   */
  weeklyAcquisition?: WeeklyAcquisitionGate;
  /**
   * Absent or false keeps idle polling silent.
   * When true with an enabled allowlist, the idle loop may run the current
   * Paris weekly window. Manual acquisition is unchanged.
   */
  weeklySchedule?: boolean;
}): Promise<void> {
  const resources = input.resources ?? createMonitorResources();
  const fetchPage = input.fetchPage ?? createMonitorPageFetch(resources);
  const sleep = input.sleep ?? ((milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  const pollIntervalMs = input.pollIntervalMs ?? ATHENA_MONITOR_WORKER_DEFAULTS.pollIntervalMs;
  let sharedJobId: string | null = null;
  let sharedFetch: MonitorPageFetch = fetchPage;
  const ledgers = new Map<string, AcquisitionEconomicsLedger>();
  const settledWeekly = new Set<string>();
  const scheduledWeekly = {
    settled: new Set<string>(),
    retryAt: new Map<string, number>(),
  };
  const ledgerFor = (job: MonitorJob): AcquisitionEconomicsLedger | null => {
    const existing = ledgers.get(job.id);
    if (existing) return existing;
    const stored = readServerAcquisitionEconomics(job.progress.acquisitionEconomics);
    if (stored) {
      const ledger = createAcquisitionEconomicsLedger(stored);
      ledgers.set(job.id, ledger);
      return ledger;
    }
    if (
      jobCanBeginAcquisitionEconomics({
        familiesDiscovered: job.progress.familiesDiscovered,
        familiesAnalyzed: job.progress.familiesAnalyzed,
        familiesPersisted: job.progress.familiesPersisted,
        sources: job.executionCursor?.sources ?? [],
      })
    ) {
      const ledger = createAcquisitionEconomicsLedger();
      ledgers.set(job.id, ledger);
      return ledger;
    }
    return null;
  };
  const fetchForJob = (jobId: string, ledger: AcquisitionEconomicsLedger | null): MonitorPageFetch => {
    if (sharedJobId !== jobId) {
      const counted = ledger ? instrumentAcquisitionFetch(fetchPage, ledger) : fetchPage;
      sharedFetch = shareFetchedProductPages(counted, {
        onReuse: () => ledger?.recordReusedAcquisition(1),
      });
      sharedJobId = jobId;
    }
    return sharedFetch;
  };
  const releaseSharedFetch = () => {
    sharedJobId = null;
    sharedFetch = fetchPage;
  };
  let consecutiveClaimFailures = 0;
  let claimOutageAnnounced = false;
  let claimCapAnnounced = false;
  try {
    while (!input.shouldStop()) {
      let claimed: Awaited<ReturnType<MonitorService["claimNextMonitorJob"]>>;
      try {
        claimed = await input.service.claimNextMonitorJob({
          workerId: ATHENA_MONITOR_WORKER_NAME,
        });
        if (consecutiveClaimFailures > 0) {
          console.error("[ATHENA_MONITOR_WORKER] claim_recovered");
        }
        consecutiveClaimFailures = 0;
        claimOutageAnnounced = false;
        claimCapAnnounced = false;
      } catch {
        consecutiveClaimFailures = Math.min(consecutiveClaimFailures + 1, MONITOR_CLAIM_BACKOFF_MAX_STEP);
        const delay = monitorClaimBackoffMs(consecutiveClaimFailures);
        if (!claimOutageAnnounced || (delay >= MONITOR_CLAIM_BACKOFF_CAP_MS && !claimCapAnnounced)) {
          console.error("[ATHENA_MONITOR_WORKER] claim_unavailable", { backoffMs: delay });
          if (delay >= MONITOR_CLAIM_BACKOFF_CAP_MS) claimCapAnnounced = true;
          claimOutageAnnounced = true;
        }
        await sleep(delay);
        if (input.shouldStop()) break;
        continue;
      }
      if (input.shouldStop()) {
        if (
          claimed &&
          claimed.disposition === "claimed" &&
          claimed.job.claimToken &&
          !isTerminalMonitorStatus(claimed.job.status)
        ) {
          await input.service.yieldMonitorJob({
            jobId: claimed.job.id,
            claimToken: claimed.job.claimToken,
          });
        }
        break;
      }
      if (!claimed) {
        const scheduled = await deferredAutonomousWeeklyAcquisition({
          weekly: input.weeklyAcquisition,
          schedule: input.weeklySchedule === true,
          store: input.store,
          fetchPage,
          now: input.now,
          shouldStop: input.shouldStop,
          attempted: scheduledWeekly,
        });
        if (!scheduled) await sleep(pollIntervalMs);
        continue;
      }
      if (claimed.disposition !== "claimed" || isTerminalMonitorStatus(claimed.job.status)) {
        continue;
      }
      bindShopifyEvidenceExecution(claimed.job.id);
      bindVtexEvidenceExecution(claimed.job.id);
      const ledger = ledgerFor(claimed.job);
      bindAcquisitionEconomics(ledger);
      const jobFetch = fetchForJob(claimed.job.id, ledger);
      let executionOutcome: Awaited<ReturnType<typeof executeMonitorJob>>["outcome"] | null = null;
      try {
        try {
          const result = await executeMonitorJob({
            service: input.service,
            store: input.store,
            job: claimed.job,
            fetchPage: jobFetch,
            now: input.now,
            shouldStop: input.shouldStop,
            forceFresh: input.forceFresh === true || claimed.job.progress.forceFresh === true,
            resources,
          });
          executionOutcome = result.outcome;
        } catch (error) {
          const contained = await containClaimedJobFailure({
            service: input.service,
            job: claimed.job,
            error,
            sleep,
          });
          if (contained === "reclaim") continue;
        }
        if (executionOutcome && executionOutcome !== "interrupted") {
          await runManualWeeklyAcquisition({
            weekly: input.weeklyAcquisition,
            store: input.store,
            fetchPage: jobFetch,
            now: input.now,
            shouldStop: input.shouldStop,
            job: claimed.job,
            settledWeekly,
          });
        }
        if (executionOutcome && executionOutcome !== "yielded" && executionOutcome !== "interrupted") {
          ledgers.delete(claimed.job.id);
          for (const key of [...settledWeekly]) {
            if (key.startsWith(`${claimed.job.id}\u0000`)) settledWeekly.delete(key);
          }
          releaseSharedFetch();
        }
        if (executionOutcome === "interrupted") break;
      } finally {
        bindAcquisitionEconomics(null);
      }
    }
  } finally {
    if (input.closeOnStop || !input.resources) resources.close();
  }
}

async function runManualWeeklyAcquisition(input: {
  weekly: WeeklyAcquisitionGate | undefined;
  store: MonitorStore;
  fetchPage: MonitorPageFetch;
  now?: () => Date;
  shouldStop: () => boolean;
  job: MonitorJob;
  settledWeekly: Set<string>;
}): Promise<void> {
  const sourceIds = weeklyAcquisitionSourceIds(input.weekly);
  if (sourceIds.length === 0 || input.shouldStop()) return;
  const sources = input.job.configurationSnapshot?.sources;
  if (!input.job.monitorId || !sources) return;
  let nowIso: string;
  let cycleKey: string;
  try {
    nowIso = (input.now?.() ?? new Date()).toISOString();
    cycleKey = isoWeekCycleKey(nowIso);
  } catch {
    return;
  }
  const requestedMonitor = {
    monitorId: input.job.monitorId,
    sources: sources.map((source) => ({ sourceId: source.sourceId, selection: source.selection })),
  };
  for (const registeredSourceId of sourceIds) {
    const settledKey = `${input.job.id}\u0000${registeredSourceId}\u0000${cycleKey}`;
    if (input.settledWeekly.has(settledKey)) {
      console.log("[ATHENA_MONITOR_WORKER] weekly_acquisition", {
        action: "reused",
        reason: "reused_v2",
        registeredSourceId,
        cycleKey,
        repeatedEligibilityCheck: "skipped",
        monitorId: input.job.monitorId,
      });
      continue;
    }
    try {
      const report = await acquireWeeklySource({
        store: input.store,
        fetchPage: input.fetchPage,
        now: nowIso,
        registeredSourceId,
        clock: () => (input.now?.() ?? new Date()).toISOString(),
        requestedMonitor,
      });
      if (
        !report.retryable &&
        (report.action === "reused" || report.action === "acquired" || report.reason === "retry_exhausted")
      ) {
        input.settledWeekly.add(settledKey);
      }
      console.log("[ATHENA_MONITOR_WORKER] weekly_acquisition", {
        action: report.action,
        reason: report.reason,
        registeredSourceId: report.registeredSourceId,
        cycleKey: report.cycleKey,
        categories: report.categoryKeys.length,
        familiesAcquired: report.familiesAcquired,
        coverageStatus: report.coverageStatus,
        monitorId: input.job.monitorId,
      });
    } catch (error) {
      console.error("[ATHENA_MONITOR_WORKER] weekly_acquisition_failed", {
        registeredSourceId,
        cycleKey,
        monitorId: input.job.monitorId,
        jobId: input.job.id,
        message: error instanceof Error ? error.message : "unknown",
        ...weeklyRefusalLogFields(error),
      });
    }
  }
}

type ScheduledWeeklyAttempt = {
  settled: Set<string>;
  retryAt: Map<string, number>;
};

function scheduledPassKey(registeredSourceId: string, cycleKey: string): string {
  return `${registeredSourceId}\u0000${cycleKey}`;
}

async function runControlledWeeklyAcquisition(input: {
  weekly: WeeklyAcquisitionGate | undefined;
  schedule?: boolean;
  store: MonitorStore;
  fetchPage: MonitorPageFetch;
  now?: () => Date;
  shouldStop: () => boolean;
  attempted: ScheduledWeeklyAttempt;
}): Promise<boolean> {
  if (input.schedule !== true || input.shouldStop()) return false;
  const sourceIds = weeklyAcquisitionSourceIds(input.weekly);
  if (sourceIds.length === 0) return false;
  const instant = input.now?.() ?? new Date();
  if (!weeklyScheduledAcquisitionDue(instant)) return false;
  let nowIso: string;
  let cycleKey: string;
  try {
    nowIso = instant.toISOString();
    cycleKey = isoWeekCycleKey(nowIso);
  } catch {
    return false;
  }
  const nowMs = instant.getTime();
  for (const registeredSourceId of sourceIds) {
    const passKey = scheduledPassKey(registeredSourceId, cycleKey);
    if (input.attempted.settled.has(passKey)) continue;
    const retryAt = input.attempted.retryAt.get(passKey);
    if (retryAt != null && nowMs < retryAt) continue;
    try {
      const report = await acquireWeeklySource({
        store: input.store,
        fetchPage: input.fetchPage,
        now: nowIso,
        registeredSourceId,
        clock: () => (input.now?.() ?? new Date()).toISOString(),
      });
      if (!report.retryable) {
        input.attempted.settled.add(passKey);
        input.attempted.retryAt.delete(passKey);
      } else {
        input.attempted.retryAt.set(passKey, nowMs + WEEKLY_OWNERSHIP_LEASE_MS);
      }
      console.log("[ATHENA_MONITOR_WORKER] weekly_acquisition", {
        action: report.action,
        reason: report.reason,
        registeredSourceId: report.registeredSourceId,
        cycleKey: report.cycleKey,
        categories: report.categoryKeys.length,
        familiesAcquired: report.familiesAcquired,
        coverageStatus: report.coverageStatus,
      });
    } catch (error) {
      input.attempted.retryAt.set(passKey, nowMs + WEEKLY_OWNERSHIP_LEASE_MS);
      console.error("[ATHENA_MONITOR_WORKER] weekly_acquisition_failed", {
        registeredSourceId,
        cycleKey,
        message: error instanceof Error ? error.message : "unknown",
        ...weeklyRefusalLogFields(error),
      });
    }
    return true;
  }
  return false;
}

/**
 * Autonomous idle acquisition for the current Paris weekly window.
 * The worker loop calls it only when no customer job was claimed.
 * One allowlisted retailer is attempted per idle iteration so the job loop can continue.
 */
export const deferredAutonomousWeeklyAcquisition = runControlledWeeklyAcquisition;

async function containClaimedJobFailure(input: {
  service: MonitorService;
  job: MonitorJob;
  error: unknown;
  sleep: (milliseconds: number) => Promise<void>;
}): Promise<"contained" | "reclaim" | "unrecorded"> {
  const disposition = monitorJobFailureDisposition(input.error);
  if (disposition === "reclaim" || !input.job.claimToken) {
    console.error("[ATHENA_MONITOR_WORKER] job_left_for_lease_recovery", {
      jobId: input.job.id,
      errorCode: input.error instanceof MonitorOperationError ? input.error.code : "JOB_EXECUTION_FAILED",
    });
    return "reclaim";
  }
  const diagnostic = monitorJobFailureDiagnostic(input.error);
  const status = disposition === "cancelled" ? "cancelled" : disposition === "entitlement" ? "blocked" : "failed";
  for (let attempt = 1; attempt <= MONITOR_JOB_FAILURE_FINALIZE_ATTEMPTS; attempt += 1) {
    try {
      await input.service.finalizeMonitorJob({
        jobId: input.job.id,
        claimToken: input.job.claimToken,
        status,
        errorCode: diagnostic.errorCode,
        errorMessage: diagnostic.errorMessage,
        errorMetadata: diagnostic.errorMetadata,
        sourceCoverage: input.job.sourceCoverage,
        progress: input.job.progress,
        executionCursor: input.job.executionCursor,
      });
      console.error("[ATHENA_MONITOR_WORKER] job_failed", {
        jobId: input.job.id,
        errorCode: diagnostic.errorCode,
        status,
      });
      return "contained";
    } catch (finalizeError) {
      if (finalizeError instanceof MonitorOperationError && finalizeError.code === "STALE_CLAIM") {
        console.error("[ATHENA_MONITOR_WORKER] stale_claim_not_finalized", {
          jobId: input.job.id,
          errorCode: diagnostic.errorCode,
        });
        return "reclaim";
      }
      if (attempt === MONITOR_JOB_FAILURE_FINALIZE_ATTEMPTS) {
        console.error("[ATHENA_MONITOR_WORKER] job_failure_unrecorded", {
          jobId: input.job.id,
          errorCode: diagnostic.errorCode,
          attempts: attempt,
        });
        return "unrecorded";
      }
      await input.sleep(monitorFailureBackoffMs(attempt));
    }
  }
  return "unrecorded";
}

const DIRECT_FLAG = "__ATHENA_MONITOR_WORKER_DIRECT__";
const RUNTIME_FLAG = "__ATHENA_MONITOR_WORKER_RUNTIME__";

type MonitorWorkerRuntime = {
  run(shouldStop: () => boolean): Promise<void>;
};

function globalRecord(): Record<string, unknown> {
  return globalThis as Record<string, unknown>;
}

/**
 * The production bundle is CommonJS. import.meta is empty there, so a URL
 * comparison would exit before the runtime starts. The build prepends a
 * require.main check that sets DIRECT_FLAG only for the real process entry.
 * Importing the module leaves the flag unset and does not start the runtime.
 */
function invokedDirectly(): boolean {
  return globalRecord()[DIRECT_FLAG] === true;
}

function runtimeOverride(): (() => Promise<MonitorWorkerRuntime>) | null {
  const value = globalRecord()[RUNTIME_FLAG];
  return typeof value === "function" ? (value as () => Promise<MonitorWorkerRuntime>) : null;
}

async function createSupabaseMonitorWorkerRuntime(): Promise<MonitorWorkerRuntime> {
  const [{ createSupabaseMonitorStore }, { createMonitorService }, { defaultResolveMonitorPlan }] =
    await Promise.all([
      import("@/services/monitor/monitorSupabaseStore"),
      import("@/services/monitor/monitorService"),
      import("@/services/monitor/monitorAuthorization"),
    ]);
  const store = await createSupabaseMonitorStore();
  const service = createMonitorService({
    store,
    resolvePlan: defaultResolveMonitorPlan,
  });
  const weeklyAcquisition = weeklyAcquisitionGate();
  const weeklySchedule = weeklyScheduleEnabled();
  return {
    async run(shouldStop) {
      await runAthenaMonitorWorker({
        service,
        store,
        shouldStop,
        closeOnStop: true,
        weeklyAcquisition,
        weeklySchedule,
      });
    },
  };
}

async function main(): Promise<void> {
  const override = runtimeOverride();
  const runtime = override ? await override() : await createSupabaseMonitorWorkerRuntime();
  let stopping = false;
  const unbind = bindMonitorWorkerSignals(() => {
    stopping = true;
  });
  console.log("[ATHENA_MONITOR_WORKER] worker_started", {
    workerId: ATHENA_MONITOR_WORKER_NAME,
    pid: process.pid,
    concurrency: ATHENA_MONITOR_WORKER_DEFAULTS.concurrency,
    batchSize: ATHENA_MONITOR_WORKER_DEFAULTS.batchSize,
    pollIntervalMs: ATHENA_MONITOR_WORKER_DEFAULTS.pollIntervalMs,
  });
  try {
    await runtime.run(() => stopping);
  } finally {
    unbind();
    console.log("[ATHENA_MONITOR_WORKER] worker_stopped", {
      workerId: ATHENA_MONITOR_WORKER_NAME,
    });
  }
}

if (invokedDirectly()) {
  main().catch((error: unknown) => {
    console.error("[ATHENA_MONITOR_WORKER] worker_failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    process.exit(1);
  });
}
