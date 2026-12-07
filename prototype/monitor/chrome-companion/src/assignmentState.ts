/**
 * Live collection state is stored per job and retailer.
 * A finished retailer cannot overwrite the retailer Athena has now assigned.
 */

export type AssignmentPhase = "idle" | "collecting" | "finalizing" | "settled";
export type PriorRetailerOutcome = "complete" | "limited" | "failed" | null;

export type AssignmentProgress = {
  jobId: string;
  sourceId: string;
  generation: number;
  phase: AssignmentPhase;
  /** Products accepted for this retailer during the current collection run, including the count already accepted when the run started. */
  collected: number;
  executionCollected: number;
  serverStatus: string | null;
  nextUrl: string | null;
  nextRetailer: string | null;
  priorOutcome: PriorRetailerOutcome;
  monitorName: string | null;
};

const PHASE_RANK: Record<AssignmentPhase, number> = {
  idle: 0,
  collecting: 1,
  finalizing: 2,
  settled: 3,
};

export function assignmentStorageKey(jobId: string, sourceId: string): string {
  return `athenaCompanionLive:${jobId}:${sourceId}`;
}

export function emptyAssignmentProgress(input: {
  jobId: string;
  sourceId: string;
  monitorName?: string | null;
  executionCollected?: number;
}): AssignmentProgress {
  return {
    jobId: input.jobId,
    sourceId: input.sourceId,
    generation: 0,
    phase: "idle",
    collected: 0,
    executionCollected: input.executionCollected ?? 0,
    serverStatus: null,
    nextUrl: null,
    nextRetailer: null,
    priorOutcome: null,
    monitorName: input.monitorName ?? null,
  };
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

export function parseAssignmentProgress(value: unknown): AssignmentProgress | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<AssignmentProgress>;
  if (typeof record.jobId !== "string" || !record.jobId) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  const phase = record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" ? record.phase : "idle";
  const prior = record.priorOutcome === "complete" || record.priorOutcome === "limited" || record.priorOutcome === "failed" ? record.priorOutcome : null;
  return {
    jobId: record.jobId,
    sourceId: record.sourceId,
    generation: typeof record.generation === "number" && Number.isFinite(record.generation) ? record.generation : 0,
    phase,
    collected: count(record.collected),
    executionCollected: count(record.executionCollected),
    serverStatus: text(record.serverStatus),
    nextUrl: text(record.nextUrl),
    nextRetailer: text(record.nextRetailer),
    priorOutcome: prior,
    monitorName: text(record.monitorName),
  };
}

/**
 * Accept a write only for its own job and retailer.
 * An older generation, or an older phase from the same generation, is ignored.
 */
export function commitAssignmentProgress(existing: unknown, update: AssignmentProgress): AssignmentProgress | null {
  const current = parseAssignmentProgress(existing);
  if (current && current.jobId === update.jobId && current.sourceId === update.sourceId) {
    if (current.generation > update.generation) return null;
    if (current.generation === update.generation && PHASE_RANK[current.phase] > PHASE_RANK[update.phase]) return null;
  }
  return update;
}

export function resolveAssignmentLive(input: {
  stored: unknown;
  jobId: string;
  sourceId: string;
  monitorName?: string | null;
  executionCollected?: number;
}): AssignmentProgress {
  const parsed = parseAssignmentProgress(input.stored);
  if (!parsed || parsed.jobId !== input.jobId || parsed.sourceId !== input.sourceId) {
    return emptyAssignmentProgress({
      jobId: input.jobId,
      sourceId: input.sourceId,
      monitorName: input.monitorName,
      executionCollected: input.executionCollected,
    });
  }
  return parsed;
}

export function presentCollectionCounts(input: {
  serverAcceptedTotal: number;
  serverRetailerAccepted: number;
  localCollected: number | null;
}): { retailer: number; total: number } {
  const serverTotal = count(input.serverAcceptedTotal);
  const serverRetailer = count(input.serverRetailerAccepted);
  const prior = Math.max(0, serverTotal - serverRetailer);
  const local = input.localCollected == null ? serverRetailer : count(input.localCollected);
  const retailer = Math.max(serverRetailer, local);
  return { retailer, total: prior + retailer };
}

export function presentMonitorName(monitorName: unknown): string {
  return typeof monitorName === "string" ? monitorName.trim() : "";
}
