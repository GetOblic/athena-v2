/**
 * Customer interaction for acquisition.
 * Qualification stays on the server. This module does not score products.
 */

export const COMPANION_ACQUISITION_CONTRACT = "m36";
export const COMPANION_SEQUENTIAL_CONTRACT = "m38j";

export type CompanionView =
  | "unsupported"
  | "disconnected"
  | "update-required"
  | "idle"
  | "awaiting-category"
  | "ready"
  | "collecting"
  | "finalizing"
  | "completed"
  | "partial"
  | "failed"
  | "next-retailer";

export type CollectionProgress = {
  mode: "indeterminate" | "determinate";
  collected: number;
  expected: number | null;
};

export function companionContractDecision(contract: unknown): "compatible" | "update-required" {
  if (contract == null || contract === "") return "compatible";
  if (contract === COMPANION_ACQUISITION_CONTRACT || contract === COMPANION_SEQUENTIAL_CONTRACT) return "compatible";
  return "update-required";
}

export function collectionProgress(collected: number, expected: number | null): CollectionProgress {
  const count = Number.isInteger(collected) && collected >= 0 ? collected : 0;
  if (expected != null && Number.isInteger(expected) && expected > 0 && count <= expected) {
    return { mode: "determinate", collected: count, expected };
  }
  return { mode: "indeterminate", collected: count, expected: null };
}

export function confirmedOutcome(serverStatus: string | null): "completed" | "partial" | "failed" | "finalizing" {
  if (serverStatus === "completed") return "completed";
  if (serverStatus === "partial") return "partial";
  if (serverStatus === "blocked" || serverStatus === "cancelled" || serverStatus === "failed") return "failed";
  return "finalizing";
}

export function companionView(input: {
  supportedRetailer: boolean;
  connected: boolean;
  contract: unknown;
  updateRequired: boolean;
  hasAssignment: boolean;
  onSelectedCategory: boolean;
  phase: "idle" | "collecting" | "finalizing" | "settled";
  serverStatus: string | null;
  /** False when the stored phase belongs to a different job or retailer. */
  liveApplies?: boolean;
  /** Server-confirmed terminal outcome. It is not inferred from a missing session. */
  confirmedTerminal?: boolean;
}): CompanionView {
  if (input.confirmedTerminal && !input.hasAssignment) return confirmedOutcome(input.serverStatus);
  if (!input.supportedRetailer) return "unsupported";
  if (!input.connected) return "disconnected";
  if (input.updateRequired || companionContractDecision(input.contract) === "update-required") {
    return "update-required";
  }
  const phase = input.liveApplies === false ? "idle" : input.phase;
  const serverStatus = input.liveApplies === false ? null : input.serverStatus;
  if (phase === "collecting") return "collecting";
  if (phase === "finalizing") return "finalizing";
  if (input.hasAssignment && input.onSelectedCategory) return "ready";
  if (phase === "settled" && serverStatus === "next_retailer") return "next-retailer";
  if (phase === "settled" && !input.hasAssignment) return confirmedOutcome(serverStatus);
  if (!input.hasAssignment) return "idle";
  return "awaiting-category";
}

/** A confirmed terminal execution replaces the active-assignment layout. An open assignment stays first. */
export function showsTerminalSummary(input: { confirmedTerminal: boolean; hasAssignment: boolean }): boolean {
  return input.confirmedTerminal && !input.hasAssignment;
}

/** One control per purpose. Collection does not keep a disabled Open Athena beside the real one. */
export function companionChromeActions(view: CompanionView): { primary: boolean; openAthena: boolean } {
  if (view === "collecting" || view === "finalizing" || view === "awaiting-category") {
    return { primary: false, openAthena: true };
  }
  if (view === "ready" || view === "next-retailer") return { primary: true, openAthena: true };
  return { primary: true, openAthena: false };
}

export function companionStatusCopy(
  view: CompanionView,
  copy: {
    unsupported: string;
    disconnected: string;
    updateRequired: string;
    idle: string;
    awaiting: string;
    ready: string;
    collecting: string;
    finalizing: string;
    completed: string;
    partial: string;
    failed: string;
    nextRetailer: string;
    retailerComplete: string;
    retailerLimited: string;
    retailerFailed: string;
  },
  priorOutcome: "complete" | "limited" | "failed" | null,
): string {
  if (view === "next-retailer") {
    if (priorOutcome === "complete") return copy.retailerComplete;
    if (priorOutcome === "limited") return copy.retailerLimited;
    if (priorOutcome === "failed") return copy.retailerFailed;
    return copy.nextRetailer;
  }
  const statement: Record<CompanionView, string> = {
    unsupported: copy.unsupported,
    disconnected: copy.disconnected,
    "update-required": copy.updateRequired,
    idle: copy.idle,
    "awaiting-category": copy.awaiting,
    ready: copy.ready,
    collecting: copy.collecting,
    finalizing: copy.finalizing,
    completed: copy.completed,
    partial: copy.partial,
    failed: copy.failed,
    "next-retailer": copy.nextRetailer,
  };
  return statement[view];
}

export function scopeLabel(categoryUrls: readonly string[]): string {
  return categoryUrls
    .map((url) => {
      try {
        const leaf = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? url;
        const cleaned = leaf.replace(/\.html?$/i, "").replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "").replace(/[_-]+/g, " ").trim();
        return cleaned || url;
      } catch {
        return url;
      }
    })
    .filter(Boolean)
    .join(", ");
}

export function sameCategory(pageUrl: string, categoryUrls: readonly string[]): boolean {
  let page: string;
  try {
    page = canonical(pageUrl);
  } catch {
    return false;
  }
  return categoryUrls.some((url) => {
    try {
      return canonical(url) === page;
    } catch {
      return false;
    }
  });
}

function canonical(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  parsed.hash = "";
  parsed.search = "";
  return `${parsed.origin}${decodeURIComponent(parsed.pathname).replace(/\/$/, "")}`.toLowerCase();
}
