"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/bridge.ts
  var SOURCE = "athena-monitor-companion";
  function chromeApi() {
    return globalThis.chrome;
  }
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === "pair" && typeof data.token === "string") {
      void chromeApi().runtime.sendMessage({
        type: "pair",
        token: data.token,
        athenaOrigin: window.location.origin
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
})();
