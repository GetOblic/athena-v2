import type { FloatingTaskPhase } from "@/lib/monitor/monitorNavigation";

/** What Athena has actually observed about the Companion bridge. */
export type CompanionLinkState = "unknown" | "unavailable" | "disconnected" | "connecting" | "connected";

export type WorkflowCue =
  | "unavailable"
  | "disconnected"
  | "connecting"
  | "awaiting_open"
  | "opening_requested"
  | "retailer_open"
  | "collecting"
  | "handoff_complete"
  | "handoff_limited"
  | "handoff_failed"
  | "finalizing"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled"
  | "queued"
  | "automatic"
  | "cancellation_requested";

export type WorkflowPrimary = "connect" | "open_retailer" | "view_intelligence" | "view_available" | "none";

export type JourneyStatus = "complete" | "current" | "upcoming" | "attention";

export type JourneyKind = "connect" | "collect" | "analyze" | "prepare" | "explore";

export type JourneyStep = {
  id: string;
  kind: JourneyKind;
  retailer: string | null;
  status: JourneyStatus;
};

/**
 * One dominant action for the floating task.
 * Retailer-open is used only when the caller has a real page observation.
 * A requested opening is recorded separately and is not treated as a detected page.
 */
export function workflowPresentation(input: {
  phase: FloatingTaskPhase;
  companion: CompanionLinkState;
  retailerPageOpen: boolean;
  /** The customer asked Athena to open a retailer. This is not a detected page. */
  retailerOpeningRequested?: boolean;
  previous: { state: "completed" | "limited" | "failed" } | null;
}): { cue: WorkflowCue; primary: WorkflowPrimary } {
  if (input.phase === "completed") return { cue: "completed", primary: "view_intelligence" };
  if (input.phase === "partial") return { cue: "partial", primary: "view_available" };
  if (input.phase === "failed") return { cue: "failed", primary: "view_intelligence" };
  if (input.phase === "cancelled") return { cue: "cancelled", primary: "view_intelligence" };
  if (input.phase === "cancellation_requested") return { cue: "cancellation_requested", primary: "none" };
  if (input.phase === "queued") return { cue: "queued", primary: "none" };
  if (input.phase === "automatic") return { cue: "automatic", primary: "none" };
  if (input.phase === "finalizing") return { cue: "finalizing", primary: "none" };
  if (input.phase === "browser_collecting") return { cue: "collecting", primary: "none" };
  if (input.phase !== "companion_required") return { cue: "automatic", primary: "none" };
  if (input.companion === "unavailable") return { cue: "unavailable", primary: "connect" };
  if (input.companion === "connecting") return { cue: "connecting", primary: "connect" };
  if (input.companion !== "connected") return { cue: "disconnected", primary: "connect" };
  if (input.retailerPageOpen) return { cue: "retailer_open", primary: "none" };
  if (input.retailerOpeningRequested) return { cue: "opening_requested", primary: "open_retailer" };
  if (input.previous?.state === "limited") return { cue: "handoff_limited", primary: "open_retailer" };
  if (input.previous?.state === "failed") return { cue: "handoff_failed", primary: "open_retailer" };
  if (input.previous?.state === "completed") return { cue: "handoff_complete", primary: "open_retailer" };
  return { cue: "awaiting_open", primary: "open_retailer" };
}

function retailerJourneyStatus(state: string, current: boolean): JourneyStatus {
  if (state === "completed") return "complete";
  if (
    state === "limited" ||
    state === "interrupted" ||
    state === "failed" ||
    state === "blocked" ||
    state === "partial" ||
    state === "cancelled"
  ) {
    return "attention";
  }
  if (
    current ||
    state === "collecting" ||
    state === "interaction_required" ||
    state === "extracting" ||
    state === "discovering"
  ) {
    return "current";
  }
  return "upcoming";
}

function singleCurrent(steps: JourneyStep[]): JourneyStep[] {
  const currents = steps.filter((step) => step.status === "current");
  if (currents.length <= 1) return steps;
  const work = currents.filter((step) => step.kind === "collect" || step.kind === "analyze");
  const preferred =
    currents.find((step) => step.kind === "connect") ??
    currents.find((step) => step.kind === "prepare") ??
    work[work.length - 1] ??
    currents[currents.length - 1];
  return steps.map((step) =>
    step.status === "current" && step.id !== preferred?.id ? { ...step, status: "upcoming" } : step,
  );
}

/**
 * The actual customer sequence for one execution.
 * Server-assisted work never includes a Companion connection step.
 * Status comes from connection, assignment and persisted retailer outcomes.
 */
export function workflowJourney(input: {
  phase: FloatingTaskPhase;
  acquisitionMode: "SERVER" | "BROWSER_COMPANION";
  companion: CompanionLinkState;
  retailers: readonly { id: string; retailer: string; state: string; current: boolean }[];
}): JourneyStep[] {
  const terminal =
    input.phase === "completed" ||
    input.phase === "partial" ||
    input.phase === "failed" ||
    input.phase === "cancelled";
  const companion = input.acquisitionMode === "BROWSER_COMPANION";
  const connectComplete =
    !companion ||
    input.companion === "connected" ||
    input.phase === "browser_collecting" ||
    input.phase === "finalizing" ||
    terminal;
  const connectionFirst = companion && !connectComplete && input.phase !== "queued";
  const steps: JourneyStep[] = [];
  if (companion) {
    steps.push({
      id: "connect",
      kind: "connect",
      retailer: null,
      status: connectComplete ? "complete" : input.phase === "queued" ? "upcoming" : "current",
    });
  }
  const retailers = input.retailers.filter((item) => item.retailer.trim().length > 0);
  if (retailers.length === 0 && !terminal && input.phase !== "queued" && input.phase !== "finalizing") {
    steps.push({
      id: companion ? "collect" : "analyze",
      kind: companion ? "collect" : "analyze",
      retailer: null,
      status: connectionFirst ? "upcoming" : "current",
    });
  }
  for (const retailer of retailers) {
    let status: JourneyStatus = "upcoming";
    if (!connectionFirst && input.phase !== "queued") {
      status = retailerJourneyStatus(retailer.state, retailer.current && !terminal);
      if (terminal && status === "current") status = "attention";
    }
    steps.push({
      id: `retailer:${retailer.id}`,
      kind: companion ? "collect" : "analyze",
      retailer: retailer.retailer,
      status,
    });
  }
  if (input.phase === "queued" || input.phase === "finalizing") {
    steps.push({ id: "prepare", kind: "prepare", retailer: null, status: "current" });
  }
  steps.push({
    id: "explore",
    kind: "explore",
    retailer: null,
    status: terminal ? "current" : "upcoming",
  });
  return singleCurrent(steps);
}

export function resolveCompanionLink(input: {
  companionConnected?: boolean;
  companionLink?: CompanionLinkState;
}): CompanionLinkState {
  if (input.companionLink) return input.companionLink;
  return input.companionConnected ? "connected" : "disconnected";
}
