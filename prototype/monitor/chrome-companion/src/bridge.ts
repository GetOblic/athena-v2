/**
 * Runs only on an approved Athena origin.
 * A retailer page cannot use this bridge to supply a credential.
 * Versioned commands share this bridge. Legacy status, pair, and revoke stay available.
 */

import { approvedAthenaOrigin, bridgePairingTarget } from "./athenaOrigin";
import { commandFailure, COMPANION_PROTOCOL_VERSION, isCommandResult, omitSecrets, safeRequestId } from "./commandProtocol";
import { isExtensionContextInvalidated } from "./extensionContext";

const SOURCE = "athena-monitor-companion";
const BRIDGE_INSTALL_KEY = "__athenaMonitorCompanionBridge";

type BridgeInstall = { listener: (event: MessageEvent) => void };

type ChromeBridge = {
  runtime: {
    sendMessage: (message: unknown) => Promise<unknown>;
  };
};

type RuntimeReply = Record<string, unknown> | "invalidated" | "unavailable";

type PageMessage = {
  source?: string;
  type?: string;
  token?: string;
  athenaOrigin?: string;
  language?: unknown;
  protocol?: unknown;
  requestId?: unknown;
  command?: unknown;
  payload?: unknown;
  connected?: unknown;
  reason?: unknown;
};

function chromeApi(): ChromeBridge {
  return (globalThis as unknown as { chrome: ChromeBridge }).chrome;
}

function postStatus(pageOrigin: string, connected: boolean, reason: string | null): void {
  window.postMessage({ source: SOURCE, type: "status", connected, reason }, pageOrigin);
}

async function sendRuntime(message: unknown): Promise<RuntimeReply> {
  try {
    const runtime = chromeApi()?.runtime ?? null;
    if (!runtime || typeof runtime.sendMessage !== "function") return "unavailable";
    const response = await runtime.sendMessage(message);
    if (!response || typeof response !== "object") return { connected: false };
    return response as Record<string, unknown>;
  } catch (error) {
    return isExtensionContextInvalidated(error) ? "invalidated" : "unavailable";
  }
}

function publish(pageOrigin: string, reply: RuntimeReply): void {
  if (reply === "invalidated") {
    postStatus(pageOrigin, false, "context-invalidated");
    return;
  }
  if (reply === "unavailable") {
    postStatus(pageOrigin, false, null);
    return;
  }
  postStatus(pageOrigin, reply.connected === true, null);
}

/** A legacy status that already carries connected or reason is a reply. `connected: false` is still a reply. */
function isLegacyStatusReply(data: object): boolean {
  return Object.prototype.hasOwnProperty.call(data, "connected") || Object.prototype.hasOwnProperty.call(data, "reason");
}

function postCommand(pageOrigin: string, result: unknown): void {
  const body = omitSecrets(isCommandResult(result) ? result : commandFailure(null, null, "UNAVAILABLE"));
  const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  window.postMessage({ ...record, source: SOURCE, type: "command-result" }, pageOrigin);
}

function onPageMessage(event: MessageEvent): void {
  const pageOrigin = bridgePairingTarget(window.location.href, event.origin, event.source === window);
  if (!pageOrigin) return;
  const data = event.data as PageMessage | null;
  if (!data || data.source !== SOURCE) return;
  if (data.type === "command") {
    const requestId = safeRequestId(data.requestId);
    void sendRuntime({
      type: "companion-command",
      protocol: data.protocol,
      requestId: data.requestId,
      command: data.command,
      payload: data.payload,
    }).then((reply) => {
      if (reply === "invalidated") {
        postCommand(pageOrigin, commandFailure(requestId, null, "CONTEXT_INVALIDATED"));
        return;
      }
      if (reply === "unavailable") {
        postCommand(pageOrigin, commandFailure(requestId, null, "UNAVAILABLE"));
        return;
      }
      postCommand(pageOrigin, reply);
    });
    return;
  }
  if (data.type === "pair" && typeof data.token === "string") {
    void sendRuntime({
      type: "pair",
      token: data.token,
      athenaOrigin: pageOrigin,
      language: data.language,
    }).then((reply) => {
      if (reply === "invalidated") {
        postStatus(pageOrigin, false, "context-invalidated");
        return;
      }
      if (reply === "unavailable") {
        postStatus(pageOrigin, false, null);
        return;
      }
      window.postMessage({ source: SOURCE, type: "paired", connected: reply.connected === true, reason: null }, pageOrigin);
    });
    return;
  }
  if (data.type === "revoke") {
    void sendRuntime({ type: "connection-status" }).then((reply) => {
      publish(pageOrigin, reply);
    });
    return;
  }
  if (data.type === "status") {
    if (isLegacyStatusReply(data)) return;
    void sendRuntime({ type: "connection-status", language: data.language }).then((reply) => {
      publish(pageOrigin, reply);
    });
  }
}

function announce(): void {
  const origin = approvedAthenaOrigin(window.location.href);
  if (!origin) return;
  window.postMessage({ source: SOURCE, type: "bridge-ready", protocol: COMPANION_PROTOCOL_VERSION }, origin);
}

/**
 * Replacing the previous listener keeps one handler in this extension world.
 * An invalidated world from an older injection cannot clear this flag, so a new
 * injection still installs. The page accepts the correlated success if both answer.
 */
function installBridge(): void {
  const holder = globalThis as typeof globalThis & { [BRIDGE_INSTALL_KEY]?: BridgeInstall };
  const existing = holder[BRIDGE_INSTALL_KEY];
  if (existing?.listener) window.removeEventListener("message", existing.listener);
  const listener = (event: MessageEvent) => onPageMessage(event);
  holder[BRIDGE_INSTALL_KEY] = { listener };
  window.addEventListener("message", listener);
  announce();
}

installBridge();

export {};
