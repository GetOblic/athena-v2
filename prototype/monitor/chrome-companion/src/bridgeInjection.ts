/**
 * Injects the existing Athena bridge into tabs that are already open.
 * Query patterns stay on approved Athena hosts. Each tab URL is checked again
 * before bridge.js is injected. The same tabs receive the main-world presence
 * script. Retailer tabs are never a target.
 */

import { ATHENA_BRIDGE_MATCH_PATTERNS, selectBridgeInjectionTabs } from "./commandProtocol";

const BRIDGE_FILE = "bridge.js";
const PRESENCE_FILE = "presence.js";

type ScriptInjection = {
  target: { tabId: number };
  files: string[];
  world?: "MAIN" | "ISOLATED";
};

export async function injectApprovedAthenaBridges(chrome: {
  tabs: {
    query: (query: { url: string[] }) => Promise<Array<{ id?: number; url?: string }>>;
  };
  scripting?: {
    executeScript: (details: ScriptInjection) => Promise<unknown>;
  };
}): Promise<{ injected: number[]; rejected: number; failed: number }> {
  const tabs = await chrome.tabs.query({ url: [...ATHENA_BRIDGE_MATCH_PATTERNS] });
  const plan = selectBridgeInjectionTabs(tabs);
  const injected: number[] = [];
  let failed = 0;
  if (!chrome.scripting) return { injected, rejected: plan.rejected, failed: plan.targets.length };
  for (const target of plan.targets) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: target.tabId }, files: [BRIDGE_FILE] });
      injected.push(target.tabId);
    } catch {
      failed += 1;
      continue;
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        files: [PRESENCE_FILE],
        world: "MAIN",
      });
    } catch {
      failed += 1;
    }
  }
  return { injected, rejected: plan.rejected, failed };
}
