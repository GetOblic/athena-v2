/**
 * Browser Assistant relevance for a monitor.
 * Server acquisition does not wait on the assistant.
 * A mixed monitor still requires it for each browser source.
 */

import type { AssistantProbe, AssistantReport, BrowserAssistantState } from "@/lib/monitor/browserAssistant";
import { classifyBrowserAssistant } from "@/lib/monitor/browserAssistant";
import { getMonitorSource } from "@/services/monitor/monitorSources";

export function monitorRequiresBrowserAssistant(sourceIds: readonly string[]): boolean {
  return sourceIds.some((sourceId) => getMonitorSource(sourceId)?.acquisitionMode === "BROWSER_COMPANION");
}

export function serverOnlyMonitor(sourceIds: readonly string[]): boolean {
  return sourceIds.length > 0 && sourceIds.every((sourceId) => getMonitorSource(sourceId)?.acquisitionMode === "SERVER");
}

/**
 * A confirmed workspace connection survives one transient probe.
 * An idle session is not an extension failure. A missing bridge, expiry,
 * revocation, or account mismatch still changes the state.
 */
export function assistantStateAfterProbe(input: {
  browserSupported: boolean;
  phase: "checking" | "verifying" | "ready";
  probe: AssistantProbe;
  prior: BrowserAssistantState | null;
  bridgePresent: boolean;
}): BrowserAssistantState {
  const next = classifyBrowserAssistant(input);
  if (input.prior !== "connected" || !input.bridgePresent) return next;
  if (input.probe.kind === "timeout" || input.probe.kind === "unavailable" || input.probe.kind === "invalidated") {
    return "connected";
  }
  if (input.probe.kind !== "status" || next !== "temporarily_unavailable") return next;
  return confirmedConnectionRetained(input.probe.report) ? "connected" : next;
}

function confirmedConnectionRetained(report: AssistantReport): boolean {
  if (report.protocolVersion !== 1) return false;
  if (report.connectionState === "expired" || report.connectionState === "revoked" || report.connectionState === "rejected") {
    return false;
  }
  if (report.workspaceBinding === "mismatch" || report.workspaceBinding === "unentitled") return false;
  if (report.connectionRecovery === "renew") return false;
  if (!report.credentialPresent) return false;
  return report.connectionState === "accepted" || report.connectionState === "unavailable" || report.workspaceBinding === "unavailable";
}
