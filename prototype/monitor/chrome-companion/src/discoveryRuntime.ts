/**
 * Opens one Assistant-owned retailer tab and runs the packaged category discovery.
 * Customer tabs are never adopted or closed. Success is decided by discoveryControl.
 */

import { acceptRetailerNavigation, confirmSynchronizedDiscovery, currentSessionRelease, DISCOVERY_READY_MS, DISCOVERY_RESPONSE_MS, OWNED_TAB_KEY, planOwnedTab, type RetailerOperationResult } from "./discoveryControl";
import { exactRetailerPage, registeredRetailerEntryUrl, type CommandErrorCode, type RegisteredRetailerId, type RetailerPermissionState } from "./commandProtocol";

type TabSnapshot = { id?: number; url?: string; status?: string };

type DiscoveryChrome = {
  tabs: {
    get: (tabId: number) => Promise<TabSnapshot>;
    create: (properties: { url: string; active: boolean }) => Promise<TabSnapshot>;
    update: (tabId: number, properties: { url: string; active: boolean }) => Promise<TabSnapshot>;
    sendMessage: (tabId: number, message: unknown) => Promise<unknown>;
  };
  scripting: {
    executeScript: (details: {
      target: { tabId: number };
      files?: string[];
      func?: (...args: string[]) => unknown;
      args?: string[];
    }) => Promise<Array<{ result?: unknown }>>;
  };
  storage: {
    local: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

function chromeApi(): DiscoveryChrome {
  return (globalThis as unknown as { chrome: DiscoveryChrome }).chrome;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readOwnedTab(): Promise<{ tabId: number; ownerToken: string } | null> {
  const stored = await chromeApi().storage.local.get(OWNED_TAB_KEY);
  const value = stored[OWNED_TAB_KEY];
  if (!value || typeof value !== "object") return null;
  const tabId = (value as { tabId?: unknown }).tabId;
  const ownerToken = (value as { ownerToken?: unknown }).ownerToken;
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return null;
  if (typeof ownerToken !== "string" || !/^[a-f0-9]{32}$/.test(ownerToken)) return null;
  return { tabId, ownerToken };
}

async function writeOwnedTab(tabId: number, sourceId: RegisteredRetailerId, ownerToken: string): Promise<void> {
  await chromeApi().storage.local.set({ [OWNED_TAB_KEY]: { version: 1, tabId, sourceId, ownerToken } });
}

function newOwnerToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readPageOwnerToken(tabId: number): Promise<string | null> {
  try {
    const [injected] = await chromeApi().scripting.executeScript({
      target: { tabId },
      func: () => sessionStorage.getItem("athenaCompanionOwner"),
    });
    return typeof injected?.result === "string" ? injected.result : null;
  } catch {
    return null;
  }
}

async function stampPageOwner(tabId: number, ownerToken: string): Promise<void> {
  try {
    await chromeApi().scripting.executeScript({
      target: { tabId },
      func: (token: string) => {
        sessionStorage.setItem("athenaCompanionOwner", token);
      },
      args: [ownerToken],
    });
  } catch {
    // The tab stays usable for this operation. The next one opens a new tab.
  }
}

async function readTab(tabId: number): Promise<TabSnapshot | null> {
  try {
    const tab = await chromeApi().tabs.get(tabId);
    return tab ?? null;
  } catch {
    return null;
  }
}

async function waitForRetailer(
  tabId: number,
  sourceId: string,
  released: () => boolean,
): Promise<{ ok: true; url: string } | { ok: false; code: CommandErrorCode }> {
  const deadline = Date.now() + DISCOVERY_READY_MS;
  while (Date.now() < deadline) {
    if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
    const tab = await readTab(tabId);
    if (!tab || tab.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
    const url = typeof tab.url === "string" ? tab.url : "";
    if (tab.status === "complete" && url && !url.startsWith("about:")) {
      if (!acceptRetailerNavigation(url, sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
      return { ok: true, url };
    }
    await delay(250);
  }
  return { ok: false, code: "DISCOVERY_TIMEOUT" };
}

export async function runRegisteredRetailerOperation(input: {
  command: "open-registered-retailer" | "discover-registered-retailer";
  requestId: string;
  sourceId: RegisteredRetailerId;
  revalidate: () => Promise<{ ok: true } | { ok: false; code: CommandErrorCode }>;
  permission: () => Promise<RetailerPermissionState>;
}): Promise<RetailerOperationResult> {
  const startedEpoch = currentSessionRelease();
  const released = () => currentSessionRelease() !== startedEpoch;
  const entryUrl = registeredRetailerEntryUrl(input.sourceId);
  if (!entryUrl) return { ok: false, code: "UNSUPPORTED_RETAILER" };
  const owned = await readOwnedTab();
  const live = owned == null ? null : await readTab(owned.tabId);
  const liveUrl = typeof live?.url === "string" ? live.url : null;
  const pageToken = owned && live?.id === owned.tabId && liveUrl && exactRetailerPage(liveUrl) ? await readPageOwnerToken(owned.tabId) : null;
  const plan = planOwnedTab({
    ownedTabId: owned?.tabId ?? null,
    liveTabId: live?.id ?? null,
    liveUrl,
    storedToken: owned?.ownerToken ?? null,
    pageToken,
  });
  const ownerToken = plan.action === "reuse" && owned ? owned.ownerToken : newOwnerToken();
  if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
  let tabId: number;
  try {
    if (plan.action === "reuse") {
      const updated = await chromeApi().tabs.update(plan.tabId, { url: entryUrl, active: false });
      tabId = typeof updated?.id === "number" ? updated.id : plan.tabId;
    } else {
      const created = await chromeApi().tabs.create({ url: entryUrl, active: false });
      if (typeof created?.id !== "number") return { ok: false, code: "UNAVAILABLE" };
      tabId = created.id;
    }
  } catch {
    return { ok: false, code: "UNAVAILABLE" };
  }
  await writeOwnedTab(tabId, input.sourceId, ownerToken);
  const ready = await waitForRetailer(tabId, input.sourceId, released);
  if (!ready.ok) return ready;
  if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
  await stampPageOwner(tabId, ownerToken);
  if (input.command === "open-registered-retailer") return { ok: true, opened: true, synchronized: false, categoryCount: 0 };
  const permission = await input.permission();
  if (permission === "unknown") return { ok: false, code: "HOST_PERMISSION_UNKNOWN" };
  if (permission !== "granted") return { ok: false, code: "HOST_PERMISSION_REQUIRED" };
  const binding = await input.revalidate();
  if (!binding.ok) return binding;
  const current = await readTab(tabId);
  const currentUrl = typeof current?.url === "string" ? current.url : "";
  if (!current || current.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
  if (!acceptRetailerNavigation(currentUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
  try {
    await chromeApi().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  } catch {
    return { ok: false, code: "CONTEXT_INVALIDATED" };
  }
  const afterInject = await readTab(tabId);
  const injectedUrl = typeof afterInject?.url === "string" ? afterInject.url : "";
  if (!afterInject || afterInject.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
  if (!acceptRetailerNavigation(injectedUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
  if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
  let response: unknown;
  try {
    response = await Promise.race([
      chromeApi().tabs.sendMessage(tabId, { type: "discover-categories", requestId: input.requestId }),
      delay(DISCOVERY_RESPONSE_MS).then(() => null),
    ]);
  } catch {
    return { ok: false, code: "CONTEXT_INVALIDATED" };
  }
  if (!response) return { ok: false, code: "DISCOVERY_TIMEOUT" };
  const confirmed = confirmSynchronizedDiscovery(response, input.requestId);
  if (!confirmed.ok) return confirmed;
  const settled = await readTab(tabId);
  const settledUrl = typeof settled?.url === "string" ? settled.url : "";
  if (!settled || settled.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
  if (!acceptRetailerNavigation(settledUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
  if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
  if (!confirmed.synchronized) return { ok: true, opened: true, synchronized: false, categoryCount: 0 };
  return { ok: true, opened: true, synchronized: true, categoryCount: confirmed.categoryCount };
}
