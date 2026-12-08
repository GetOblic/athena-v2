/**
 * Installation signal for Athena Browser Assistant.
 * The main-world presence script assigns this window flag.
 * React hydration compares the document element, which this signal does not modify.
 */

export const BROWSER_ASSISTANT_BRIDGE_FLAG = "__athenaBrowserAssistant";

export function browserAssistantBridgePresent(scope: object = globalThis): boolean {
  return (scope as Record<string, unknown>)[BROWSER_ASSISTANT_BRIDGE_FLAG] === 1;
}

/** Page-world assignment. Call only where `scope` is the page window. */
export function markBrowserAssistantPresence(scope: object = globalThis): void {
  (scope as Record<string, unknown>)[BROWSER_ASSISTANT_BRIDGE_FLAG] = 1;
}
