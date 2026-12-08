/**
 * Local Monitor inventory decisions.
 * A successful create is merged before navigation.
 * A later list replaces that inventory. Another account does not keep the previous cards.
 */

export function mergeCreatedMonitor<T extends { id: string }>(current: readonly T[], created: T): T[] {
  return [created, ...current.filter((item) => item.id !== created.id)];
}

export function reconcileMonitorInventory<T extends { id: string }>(input: {
  previous: readonly T[];
  incoming: readonly T[];
  previousAccount: string | null;
  account: string | null;
  failed: boolean;
  unauthorized: boolean;
}): T[] {
  if (input.unauthorized) return [];
  if (input.previousAccount && input.account && input.previousAccount !== input.account) {
    return input.failed ? [] : [...input.incoming];
  }
  if (input.failed) return [...input.previous];
  return [...input.incoming];
}

export function workspaceMonitorResolution(input: {
  requested: boolean;
  present: boolean;
  inventoryReady: boolean;
  inventoryFailed: boolean;
}): "hidden" | "ready" | "preparing" | "missing" {
  if (!input.requested) return "hidden";
  if (input.present) return "ready";
  if (!input.inventoryReady || input.inventoryFailed) return "preparing";
  return "missing";
}

/** Latest view follows selectLatestIntelligence. An explicit historical execution stays put. */
export function terminalWorkspaceRefresh(input: {
  location: { surface: string; monitorId?: string; section?: string; jobId?: string | null };
  job: { monitorId: string; status: string };
}): "refresh-latest" | "keep" {
  if (input.location.surface !== "workspace") return "keep";
  if (input.location.monitorId !== input.job.monitorId) return "keep";
  if (input.location.section !== "latest") return "keep";
  if (input.location.jobId) return "keep";
  if (input.job.status === "queued" || input.job.status === "processing") return "keep";
  return "refresh-latest";
}

export type OverviewInventoryPhase = "initial" | "refresh" | "empty" | "failed" | "ready";

export function overviewInventoryPhase(input: {
  inventoryReady: boolean;
  failed: boolean;
  count: number;
}): OverviewInventoryPhase {
  if (!input.inventoryReady && input.failed) return "failed";
  if (!input.inventoryReady) return "initial";
  if (input.count === 0) return "empty";
  return input.failed ? "refresh" : "ready";
}
