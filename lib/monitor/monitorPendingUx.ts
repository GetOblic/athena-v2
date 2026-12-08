import type { FloatingTaskPhase } from "@/lib/monitor/monitorNavigation";

const TERMINAL_PHASES = new Set<FloatingTaskPhase>(["completed", "partial", "failed", "cancelled"]);

export function isTerminalFloatingPhase(phase: FloatingTaskPhase): boolean {
  return TERMINAL_PHASES.has(phase);
}

/** One in-flight customer action per id. A second claim is rejected until release. */
export function claimExclusiveAction(inFlight: Set<string>, id: string): boolean {
  if (inFlight.has(id)) return false;
  inFlight.add(id);
  return true;
}

export function releaseExclusiveAction(inFlight: Set<string>, id: string): void {
  inFlight.delete(id);
}

/**
 * The starting notice is only the gap before the live task window.
 * A visible active task, or a finished initiation, removes it.
 */
export function analysisStartingVisible(input: { launching: boolean; activeTaskVisible: boolean }): boolean {
  return input.launching && !input.activeTaskVisible;
}

/**
 * Local cancellation feedback never replaces an authoritative terminal phase.
 * Retailer coverage stays on the server snapshot either way.
 */
export function cancellationPendingVisible(input: { pending: boolean; phase: FloatingTaskPhase }): boolean {
  return input.pending && !isTerminalFloatingPhase(input.phase);
}

export type IntelligenceFrame = "loading" | "unavailable" | "ready" | "failed";

/**
 * A genuine load hides intelligence that belongs to another execution.
 * A refresh of the execution already on screen keeps that intelligence.
 * A known absence is not a load, and a failed load is not an empty analysis.
 */
export function intelligenceFrame(input: {
  requestedJobId: string | null;
  boundJobId: string | null;
  loading: boolean;
  failed: boolean;
}): IntelligenceFrame {
  if (input.requestedJobId == null) return "unavailable";
  if (input.boundJobId === input.requestedJobId) return "ready";
  if (input.failed && !input.loading) return "failed";
  return "loading";
}
