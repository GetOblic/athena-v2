/**
 * Decides whether Athena may create a browser-assisted job, and how to describe it.
 * The server job remains the progress authority. These states only choose the customer action.
 */

import type { BrowserAssistantState } from "@/lib/monitor/browserAssistant";
import { COMPANION_PROTOCOL_VERSION, COMPANION_VERSION } from "../../prototype/monitor/chrome-companion/src/commandProtocol";

export const ASSISTED_ANALYSIS_STATES = [
  "preparing",
  "opening",
  "analyzing",
  "preparing_next",
  "complete",
  "partial",
  "interrupted",
  "attention",
  "reconnect",
  "resume",
  "cancellation_requested",
] as const;

export type AssistedAnalysisState = (typeof ASSISTED_ANALYSIS_STATES)[number];

export type CollectionReadinessReason =
  | "update"
  | "binding"
  | "permission"
  | "collection"
  | "discovery"
  | "reconnect"
  | "account"
  | "renewal"
  | "unavailable";

const REGISTERED = new Set(["bonobo", "breal", "cache-cache"]);

export function companionCollectionReadiness(input: {
  version: string | null;
  protocolVersion: number | null;
  workspaceBinding: string;
  connectionState: string;
  retailerPermissions: Readonly<Record<string, string>>;
  requiredSourceIds: readonly string[];
  activeCollection: boolean;
  activeDiscovery: boolean;
  connectionRecovery?: string | null;
}): { ok: true } | { ok: false; reason: CollectionReadinessReason } {
  if (input.protocolVersion !== COMPANION_PROTOCOL_VERSION || input.version !== COMPANION_VERSION) return { ok: false, reason: "update" };
  if (input.connectionState === "expired" || input.connectionState === "revoked" || input.connectionState === "rejected") {
    return { ok: false, reason: "reconnect" };
  }
  if (input.workspaceBinding === "mismatch") return { ok: false, reason: "account" };
  if (input.connectionRecovery === "renew") return { ok: false, reason: "renewal" };
  if (input.workspaceBinding !== "bound") return { ok: false, reason: "binding" };
  if (input.activeDiscovery) return { ok: false, reason: "discovery" };
  if (input.activeCollection) return { ok: false, reason: "collection" };
  for (const sourceId of input.requiredSourceIds) {
    if (!REGISTERED.has(sourceId)) return { ok: false, reason: "permission" };
    if (input.retailerPermissions[sourceId] !== "granted") return { ok: false, reason: "permission" };
  }
  return { ok: true };
}

export function browserJobStartPlan(input: {
  readinessOk: boolean;
  activeJob: { id: string; status: string; cancellationRequested: boolean } | null;
}): { action: "blocked" } | { action: "enqueue" } | { action: "resume"; jobId: string } {
  if (!input.readinessOk && !input.activeJob) return { action: "blocked" };
  if (input.activeJob && (input.activeJob.status === "queued" || input.activeJob.status === "processing")) {
    if (input.activeJob.cancellationRequested) return { action: "blocked" };
    return { action: "resume", jobId: input.activeJob.id };
  }
  if (!input.readinessOk) return { action: "blocked" };
  return { action: "enqueue" };
}

export type AssistedSource = { status: string; errorCode?: string | null };

export function assistedAnalysisState(input: {
  acquisitionMode: "SERVER" | "BROWSER_COMPANION";
  status: string;
  terminal: boolean;
  companionPhase: "awaiting" | "collecting" | null;
  cancellationRequested: boolean;
  coverageClass: "partial_sample" | "interrupted" | "completed_category" | null;
  sources: readonly AssistedSource[];
  delivery: "none" | "pending" | "failed" | "started";
  assistant: "connected" | "reconnect" | "account" | "unavailable" | "checking";
  attention: boolean;
}): AssistedAnalysisState | null {
  if (input.acquisitionMode !== "BROWSER_COMPANION") return null;
  const running = input.status === "queued" || input.status === "processing";
  if (input.cancellationRequested && running) return "cancellation_requested";
  if (!running || input.terminal) {
    if (input.status === "completed" && input.coverageClass !== "partial_sample" && input.coverageClass !== "interrupted") return "complete";
    if (input.status === "partial" || input.coverageClass === "partial_sample") return "partial";
    if (input.status === "cancelled") return null;
    return "interrupted";
  }
  if (input.assistant === "reconnect" || input.assistant === "account") return "reconnect";
  const blocked = input.sources.some((source) => source.status === "blocked" || source.errorCode === "ACCESS_DENIED");
  if (input.attention || blocked) return "attention";
  if (input.companionPhase === "collecting") return "analyzing";
  const movedOn = input.sources.some((source) => source.status !== "pending" && source.status !== "discovering" && source.status !== "extracting");
  if (input.delivery === "failed" && !movedOn) return "resume";
  if (movedOn) return "preparing_next";
  if (input.delivery === "pending" || input.delivery === "started") return "opening";
  return "preparing";
}

export function assistantCollectionMode(state: BrowserAssistantState): "connected" | "reconnect" | "account" | "unavailable" | "checking" {
  if (state === "checking" || state === "verifying") return "checking";
  if (state === "connected") return "connected";
  if (state === "different_account") return "account";
  if (state === "expired_or_revoked" || state === "activation_required" || state === "connection_renewal") return "reconnect";
  return "unavailable";
}

export function collectionCommandFailure(errorCode: string | null): "attention" | "reconnect" | "account" | "resume" | "active" {
  if (errorCode === "ACCESS_DENIED") return "attention";
  if (errorCode === "ACCOUNT_MISMATCH") return "account";
  if (errorCode === "CREDENTIAL_EXPIRED" || errorCode === "CREDENTIAL_REVOKED" || errorCode === "CREDENTIAL_REQUIRED") return "reconnect";
  if (errorCode === "COLLECTION_ACTIVE") return "active";
  return "resume";
}
