/**
 * Customer-facing Browser Assistant states.
 * A stored credential and a legacy companion status are not a verified workspace connection.
 */

import type { CompanionLinkState } from "@/lib/monitor/monitorWorkflowGuide";

export const BROWSER_ASSISTANT_STATES = [
  "checking",
  "not_detected",
  "activation_required",
  "verifying",
  "connected",
  "expired_or_revoked",
  "different_account",
  "connection_renewal",
  "update_required",
  "retailer_access_missing",
  "unsupported_browser",
  "temporarily_unavailable",
] as const;

export type BrowserAssistantState = (typeof BROWSER_ASSISTANT_STATES)[number];

export type AssistantReport = {
  version: string | null;
  protocolVersion: number | null;
  credentialPresent: boolean;
  connectionState: string;
  workspaceBinding: string;
  credentialId: string | null;
  activeCollection: boolean;
  activeDiscovery: boolean;
  retailerMissing: boolean;
  retailerPermissions: Record<"bonobo" | "breal" | "cache-cache", "granted" | "missing" | "unknown">;
  connectionRecovery?: "renew" | null;
};

export type AssistantProbe =
  | { kind: "none" }
  | { kind: "no_signal" }
  | { kind: "timeout" }
  | { kind: "invalidated" }
  | { kind: "incompatible" }
  | { kind: "legacy" }
  | { kind: "unavailable" }
  | { kind: "status"; report: AssistantReport };

/** Desktop Google Chrome. Mobile Chrome and other browsers cannot run this companion. */
export function supportedChromeEnvironment(userAgent: string): boolean {
  if (/Edg\/|OPR\/|Opera|Firefox\/|CriOS|FxiOS|SamsungBrowser|Android|Mobile/i.test(userAgent)) return false;
  return /Chrome\/\d+/.test(userAgent) && /Safari\//.test(userAgent);
}

export function legacyCompanionSupportsIntegratedWorkflow(): false {
  return false;
}

export function classifyBrowserAssistant(input: {
  browserSupported: boolean;
  phase: "checking" | "verifying" | "ready";
  probe: AssistantProbe;
}): BrowserAssistantState {
  if (!input.browserSupported) return "unsupported_browser";
  if (input.phase === "verifying") return "verifying";
  if (input.phase === "checking" && input.probe.kind === "none") return "checking";
  switch (input.probe.kind) {
    case "none":
      return "checking";
    case "no_signal":
      return "not_detected";
    case "timeout":
    case "invalidated":
    case "unavailable":
      return "temporarily_unavailable";
    case "incompatible":
    case "legacy":
      return "update_required";
    case "status":
      return stateFromReport(input.probe.report);
    default:
      return "temporarily_unavailable";
  }
}

function stateFromReport(report: AssistantReport): BrowserAssistantState {
  if (report.protocolVersion !== 1) return "update_required";
  if (report.connectionState === "expired" || report.connectionState === "revoked" || report.connectionState === "rejected") {
    return "expired_or_revoked";
  }
  if (report.workspaceBinding === "mismatch") return "different_account";
  if (report.connectionRecovery === "renew") return "connection_renewal";
  if (report.connectionState === "unavailable" || report.workspaceBinding === "unavailable" || report.workspaceBinding === "unentitled") {
    return "temporarily_unavailable";
  }
  if (report.workspaceBinding === "bound" && report.retailerMissing) return "retailer_access_missing";
  if (report.workspaceBinding === "bound") return "connected";
  if (!report.credentialPresent || report.connectionState === "absent") return "activation_required";
  return "temporarily_unavailable";
}

export function companionLinkFor(state: BrowserAssistantState): CompanionLinkState {
  if (state === "connected") return "connected";
  if (state === "checking" || state === "verifying") return "connecting";
  return state === "temporarily_unavailable" || state === "unsupported_browser" ? "unavailable" : "disconnected";
}

export function canReplaceCredential(activeCollection: boolean): boolean {
  return !activeCollection;
}

export function beginActivation(inFlight: boolean): "start" | "ignore" {
  return inFlight ? "ignore" : "start";
}

/** A failed pairing revokes the credential that was just issued. A transient binding check does not. */
export function activationCleanup(input: {
  issued: boolean;
  pairStored: boolean;
  binding: "bound" | "mismatch" | "unentitled" | "expired" | "revoked" | "unavailable" | "unverified" | "absent";
}): { revokeIssued: boolean; forgetLocal: boolean; connected: boolean } {
  if (input.binding === "bound") return { revokeIssued: false, forgetLocal: false, connected: true };
  if (input.binding === "unavailable" || input.binding === "unverified") {
    return { revokeIssued: false, forgetLocal: false, connected: false };
  }
  return { revokeIssued: input.issued, forgetLocal: input.pairStored, connected: false };
}

export function failedPairCleanup(issued: boolean): { revokeIssued: boolean; forgetLocal: boolean } {
  return { revokeIssued: issued, forgetLocal: false };
}

/**
 * Disconnect after a reload uses the id from the latest binding response.
 * Component memory is only a fallback for the same page session.
 * An active collection blocks both revocation and local removal.
 */
/**
 * Disconnect uses the credential id from the current binding response.
 * A remembered id from an earlier page session is not authority to revoke.
 * The caller revokes that server credential and confirms it before removing the local copy.
 */
export function disconnectPlan(input: {
  rememberedId: string | null;
  reportedId: string | null;
  activeCollection: boolean;
  workspaceBinding?: string;
}): { action: "blocked" } | { action: "unavailable" } | { action: "revoke-server"; credentialId: string } {
  if (input.activeCollection || !canReplaceCredential(input.activeCollection)) return { action: "blocked" };
  if (input.workspaceBinding !== "bound" || !input.reportedId) return { action: "unavailable" };
  return { action: "revoke-server", credentialId: input.reportedId };
}
