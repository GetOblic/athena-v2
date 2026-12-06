/**
 * Runs only on an approved Athena origin.
 * A retailer page cannot use this bridge to supply a credential.
 */

import { bridgePairingTarget } from "./athenaOrigin";

const SOURCE = "athena-monitor-companion";

type ChromeBridge = {
  runtime: {
    sendMessage: (message: unknown) => Promise<{ connected?: boolean; ok?: boolean }>;
  };
};

function chromeApi(): ChromeBridge {
  return (globalThis as unknown as { chrome: ChromeBridge }).chrome;
}

window.addEventListener("message", (event) => {
  const pageOrigin = bridgePairingTarget(window.location.href, event.origin, event.source === window);
  if (!pageOrigin) return;
  const data = event.data as { source?: string; type?: string; token?: string; athenaOrigin?: string; language?: unknown } | null;
  if (!data || data.source !== SOURCE) return;
  if (data.type === "pair" && typeof data.token === "string") {
    void chromeApi().runtime.sendMessage({
      type: "pair",
      token: data.token,
      athenaOrigin: pageOrigin,
      language: data.language,
    }).then((response) => {
      window.postMessage({ source: SOURCE, type: "paired", connected: response?.connected === true }, pageOrigin);
    });
  }
  if (data.type === "revoke") {
    void chromeApi().runtime.sendMessage({ type: "revoke-local" }).then(() => {
      window.postMessage({ source: SOURCE, type: "status", connected: false }, pageOrigin);
    });
  }
  if (data.type === "status") {
    void chromeApi().runtime.sendMessage({ type: "connection-status", language: data.language }).then((response) => {
      window.postMessage({ source: SOURCE, type: "status", connected: response?.connected === true }, pageOrigin);
    });
  }
});

export {};
