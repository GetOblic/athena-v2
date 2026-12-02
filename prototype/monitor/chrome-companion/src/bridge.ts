/**
 * Runs only on the local Athena origin.
 * A retailer page cannot use this bridge to supply a credential.
 */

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
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data as { source?: string; type?: string; token?: string; athenaOrigin?: string } | null;
  if (!data || data.source !== SOURCE) return;
  if (data.type === "pair" && typeof data.token === "string") {
    void chromeApi().runtime.sendMessage({
      type: "pair",
      token: data.token,
      athenaOrigin: window.location.origin,
    }).then((response) => {
      window.postMessage({ source: SOURCE, type: "paired", connected: response?.connected === true }, window.location.origin);
    });
  }
  if (data.type === "revoke") {
    void chromeApi().runtime.sendMessage({ type: "revoke-local" }).then(() => {
      window.postMessage({ source: SOURCE, type: "status", connected: false }, window.location.origin);
    });
  }
  if (data.type === "status") {
    void chromeApi().runtime.sendMessage({ type: "connection-status" }).then((response) => {
      window.postMessage({ source: SOURCE, type: "status", connected: response?.connected === true }, window.location.origin);
    });
  }
});

export {};
