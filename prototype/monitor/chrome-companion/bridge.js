"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/athenaOrigin.ts
  var PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";
  var LOCAL_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1"]);
  function approvedAthenaOrigin(value) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.username !== "" || url.password !== "") return null;
    if (url.protocol === "https:" && url.hostname === "athena-v2.getoblic.com" && url.port === "") {
      return PRODUCTION_ATHENA_ORIGIN;
    }
    if ((url.protocol === "http:" || url.protocol === "https:") && LOCAL_HOSTS.has(url.hostname)) {
      return url.origin;
    }
    return null;
  }
  function bridgePairingTarget(pageHref, eventOrigin, sameWindow) {
    if (!sameWindow) return null;
    const pageOrigin = approvedAthenaOrigin(pageHref);
    if (!pageOrigin || eventOrigin !== pageOrigin) return null;
    return pageOrigin;
  }

  // prototype/monitor/chrome-companion/src/bridge.ts
  var SOURCE = "athena-monitor-companion";
  function chromeApi() {
    return globalThis.chrome;
  }
  window.addEventListener("message", (event) => {
    const pageOrigin = bridgePairingTarget(window.location.href, event.origin, event.source === window);
    if (!pageOrigin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === "pair" && typeof data.token === "string") {
      void chromeApi().runtime.sendMessage({
        type: "pair",
        token: data.token,
        athenaOrigin: pageOrigin,
        language: data.language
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
})();
