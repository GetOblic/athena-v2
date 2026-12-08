"use strict";
(() => {
  // lib/monitor/browserAssistantPresence.ts
  var BROWSER_ASSISTANT_BRIDGE_FLAG = "__athenaBrowserAssistant";
  function markBrowserAssistantPresence(scope = globalThis) {
    scope[BROWSER_ASSISTANT_BRIDGE_FLAG] = 1;
  }

  // prototype/monitor/chrome-companion/src/presence.ts
  markBrowserAssistantPresence(window);
})();
