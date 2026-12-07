/**
 * Runs only on an approved Athena origin.
 * A retailer page cannot use this bridge to supply a credential.
 */

import { bridgePairingTarget } from "./athenaOrigin";
import { isExtensionContextInvalidated } from "./extensionContext";

const SOURCE = "athena-monitor-companion";

type ChromeBridge = {
  runtime: {
    sendMessage: (message: unknown) => Promise<{ connected?: boolean; ok?: boolean }>;
  };
};

type RuntimeReply = { connected?: boolean; ok?: boolean } | "invalidated" | "unavailable";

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
    return response ?? { connected: false };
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

window.addEventListener("message", (event) => {
  const pageOrigin = bridgePairingTarget(window.location.href, event.origin, event.source === window);
  if (!pageOrigin) return;
  const data = event.data as { source?: string; type?: string; token?: string; athenaOrigin?: string; language?: unknown } | null;
  if (!data || data.source !== SOURCE) return;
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
  }
  if (data.type === "revoke") {
    void sendRuntime({ type: "revoke-local" }).then((reply) => {
      if (reply === "invalidated") {
        postStatus(pageOrigin, false, "context-invalidated");
        return;
      }
      postStatus(pageOrigin, false, null);
    });
  }
  if (data.type === "status") {
    void sendRuntime({ type: "connection-status", language: data.language }).then((reply) => {
      publish(pageOrigin, reply);
    });
  }
});

export {};
