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

  // prototype/monitor/chrome-companion/src/extensionContext.ts
  function extensionContextMessage(error) {
    if (error instanceof Error) return error.message;
    if (typeof error === "string") return error;
    return "";
  }
  function isExtensionContextInvalidated(error) {
    return /extension context invalidated/i.test(extensionContextMessage(error));
  }

  // prototype/monitor/chrome-companion/src/bridge.ts
  var SOURCE = "athena-monitor-companion";
  function chromeApi() {
    return globalThis.chrome;
  }
  function postStatus(pageOrigin, connected, reason) {
    window.postMessage({ source: SOURCE, type: "status", connected, reason }, pageOrigin);
  }
  async function sendRuntime(message) {
    try {
      const runtime = chromeApi()?.runtime ?? null;
      if (!runtime || typeof runtime.sendMessage !== "function") return "unavailable";
      const response = await runtime.sendMessage(message);
      return response ?? { connected: false };
    } catch (error) {
      return isExtensionContextInvalidated(error) ? "invalidated" : "unavailable";
    }
  }
  function publish(pageOrigin, reply) {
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
    const data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === "pair" && typeof data.token === "string") {
      void sendRuntime({
        type: "pair",
        token: data.token,
        athenaOrigin: pageOrigin,
        language: data.language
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
})();
