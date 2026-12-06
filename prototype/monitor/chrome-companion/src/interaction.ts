/**
 * Customer interaction for acquisition.
 * Qualification stays on the server. This module does not score products.
 */

export const COMPANION_ACQUISITION_CONTRACT = "m36";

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
  | "failed";

export type CollectionProgress = {
  mode: "indeterminate" | "determinate";
  collected: number;
  expected: number | null;
};

export function companionContractDecision(contract: unknown): "compatible" | "update-required" {
  if (contract == null || contract === "") return "compatible";
  if (contract === COMPANION_ACQUISITION_CONTRACT) return "compatible";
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
}): CompanionView {
  if (!input.supportedRetailer) return "unsupported";
  if (!input.connected) return "disconnected";
  if (input.updateRequired || companionContractDecision(input.contract) === "update-required") {
    return "update-required";
  }
  if (input.phase === "collecting") return "collecting";
  if (input.phase === "finalizing") return "finalizing";
  if (input.phase === "settled" && !input.hasAssignment) return confirmedOutcome(input.serverStatus);
  if (!input.hasAssignment) return "idle";
  if (!input.onSelectedCategory) return "awaiting-category";
  return "ready";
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
