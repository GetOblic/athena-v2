import { canonicalPublicUrl, classifySfraEntryUrl } from "../../publicPathPolicy";
import {
  categoryScopeId,
  clearCollection,
  normalizeStore,
  productScopeId,
  STORAGE_KEY,
  type CompanionExport,
  type CompanionRequest,
  type CompanionResult,
  type FamilyObservation,
  type InspectResult,
} from "./model";
import { detectSfraRetailer, supportedRetailerLabelList, type SfraRetailerConfig } from "./retailers";

type Tab = { id?: number; url?: string };
type ActiveTab = { id: number; url: string; retailer: SfraRetailerConfig };

type ExtensionChrome = {
  tabs: {
    query: (query: { active: boolean; currentWindow: boolean }) => Promise<Tab[]>;
    sendMessage: (tabId: number, message: CompanionRequest) => Promise<unknown>;
  };
  scripting: {
    executeScript: (injection: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
  storage: {
    local: {
      get: (keys: string) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
      remove: (keys: string) => Promise<void>;
    };
  };
};

let activeScopeId: string | null = null;

function extensionChrome(): ExtensionChrome {
  return (globalThis as unknown as { chrome: ExtensionChrome }).chrome;
}

function element<T extends Element>(id: string): T {
  const node = document.querySelector(`#${id}`);
  if (!node) throw new Error(`MISSING_${id}`);
  return node as T;
}

function shortUrl(url: string): string {
  if (url.length <= 72) return url;
  return `${url.slice(0, 69)}…`;
}

function showError(message: string | null): void {
  const node = element<HTMLParagraphElement>("error");
  if (!message) {
    node.hidden = true;
    node.textContent = "";
    return;
  }
  node.hidden = false;
  node.textContent = message;
}

function addLine(parent: HTMLElement, text: string, className?: string): void {
  const line = document.createElement("p");
  if (className) line.className = className;
  line.textContent = text;
  parent.append(line);
}

function renderObservation(observation: FamilyObservation): HTMLLIElement {
  const item = document.createElement("li");
  item.className = observation.thresholdMatch ? "match" : "below";
  addLine(item, observation.productName ?? "Unnamed product", "name");
  const identity = observation.familyId ?? "no reliable family id";
  addLine(item, `${observation.distinctColorOrPatternCount} colors or patterns · ${identity}`, "meta");
  if (observation.colorNames.length) addLine(item, observation.colorNames.join(", "), "meta");
  if (observation.patternLabels.length) addLine(item, `Pattern: ${observation.patternLabels.join(", ")}`, "meta");
  if (observation.price != null) {
    addLine(item, `${observation.price} ${observation.currency ?? ""}`.trim(), "meta");
  }
  if (observation.sizeOptions.length) addLine(item, `Sizes: ${observation.sizeOptions.join(", ")}`, "meta");
  if (observation.lengthOptions?.length) addLine(item, `Lengths: ${observation.lengthOptions.join(", ")}`, "meta");
  addLine(item, observation.thresholdMatch ? "Matches minimum of 4" : "Below minimum of 4", "meta");
  return item;
}

function renderExport(payload: CompanionExport | null): void {
  const summary = element<HTMLParagraphElement>("summary");
  const list = element<HTMLUListElement>("results");
  const unidentified = element<HTMLParagraphElement>("unidentified");
  const scope = element<HTMLParagraphElement>("scope");
  list.replaceChildren();
  if (payload?.coverage === "partial-sample" && payload.sourceCategoryUrl) {
    scope.hidden = false;
    const when = payload.collectedAt ? `Collected ${payload.collectedAt}. ` : "";
    scope.textContent = `${when}Source category: ${payload.sourceCategoryUrl}. Coverage is partial.`;
  } else {
    scope.hidden = true;
    scope.textContent = "";
  }
  const distinct = payload?.counters?.distinctFamilies ?? payload?.families.length ?? 0;
  const matching = payload?.counters?.matchingMinimum ?? payload?.matchingFamilies.length ?? 0;
  if (!payload || (payload.families.length === 0 && payload.withoutFamilyIdentity.length === 0)) {
    summary.textContent =
      payload?.coverage === "partial-sample" ? "No families saved for this category sample." : "No saved families.";
    unidentified.hidden = true;
    unidentified.textContent = "";
    return;
  }
  summary.textContent =
    payload.coverage === "single-product"
      ? `${distinct} product family on this page. ${matching} have at least 4 colors or patterns.`
      : `Partial category sample. ${distinct} distinct families. ${matching} have at least 4 colors or patterns.`;
  for (const family of payload.families) list.append(renderObservation(family));
  if (payload.withoutFamilyIdentity.length) {
    unidentified.hidden = false;
    unidentified.textContent = `${payload.withoutFamilyIdentity.length} product pages had no reliable family identifier and were kept separate.`;
  } else {
    unidentified.hidden = true;
    unidentified.textContent = "";
  }
}

async function storedCollection(): Promise<CompanionExport | null> {
  if (!activeScopeId) return null;
  const stored = await extensionChrome().storage.local.get(STORAGE_KEY);
  const store = normalizeStore(stored[STORAGE_KEY], new Date().toISOString());
  return store.collections[activeScopeId] ?? null;
}

function download(payload: CompanionExport): void {
  const file = { ...payload, exportedAt: new Date().toISOString(), completeCategoryCoverage: false };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = detectSfraRetailer(payload.retailer)?.exportFilename ?? `${payload.retailer}-product-families.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function setBusy(busy: boolean, pageKind: InspectResult["pageKind"] | null, available: boolean): void {
  element<HTMLButtonElement>("extract").disabled = busy || !available || pageKind !== "product";
  element<HTMLButtonElement>("collect").disabled = busy || !available || pageKind !== "category";
  element<HTMLButtonElement>("discover").disabled = busy || pageKind == null;
  element<HTMLButtonElement>("assigned").disabled = busy || !available;
  element<HTMLButtonElement>("export").disabled = busy;
  element<HTMLButtonElement>("clear").disabled = busy;
}

async function send(tabId: number, message: CompanionRequest): Promise<unknown> {
  await extensionChrome().scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
  return extensionChrome().tabs.sendMessage(tabId, message);
}

function isInspect(value: unknown): value is InspectResult {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<InspectResult>;
  return record.ok === true && typeof record.url === "string" && typeof record.pageKind === "string" && typeof record.retailerId === "string";
}

function isResult(value: unknown): value is CompanionResult {
  if (!value || typeof value !== "object") return false;
  const record = value as { ok?: boolean };
  return record.ok === true || record.ok === false;
}

function pageLabel(pageKind: InspectResult["pageKind"]): string {
  if (pageKind === "product") return "Product page";
  if (pageKind === "category") return "Category page";
  return "Other page";
}

function failureMessage(message: string): boolean {
  return /challenge|denying|unavailable|HTTP \d+|Collection stopped/i.test(message);
}

function scopeForUrl(retailerId: string, pageUrl: string): string | null {
  try {
    const kind = classifySfraEntryUrl(pageUrl);
    const canonical = canonicalPublicUrl(pageUrl) ?? pageUrl;
    if (kind === "category") return categoryScopeId(retailerId, canonical);
    if (kind === "product") return productScopeId(retailerId, canonical);
  } catch {
    return null;
  }
  return null;
}

async function refresh(tab: ActiveTab | null, preserveError = false): Promise<void> {
  const retailer = element<HTMLParagraphElement>("retailer");
  const page = element<HTMLParagraphElement>("page");
  if (!tab) {
    activeScopeId = null;
    retailer.textContent = "No retailer";
    page.textContent = "Extraction is unavailable here.";
    setBusy(false, null, false);
    renderExport(null);
    return;
  }
  retailer.textContent = `${tab.retailer.label} · ${tab.retailer.id}`;
  activeScopeId = scopeForUrl(tab.retailer.id, tab.url);
  renderExport(await storedCollection());
  try {
    const response = await send(tab.id, { type: "inspect" });
    if (!isInspect(response)) {
      if (!preserveError) showError("Extraction is unavailable on this page.");
      setBusy(false, null, false);
      return;
    }
    activeScopeId = response.scopeId;
    retailer.textContent = `${response.retailer} · ${response.retailerId}`;
    page.textContent = `${pageLabel(response.pageKind)} · ${shortUrl(response.url)}`;
    renderExport(await storedCollection());
    if (!preserveError) showError(response.unavailableReason);
    setBusy(false, response.pageKind, response.unavailableReason == null);
  } catch {
    page.textContent = "Page not ready";
    if (!preserveError) showError(`Reload this ${tab.retailer.label} page, then open the companion again.`);
    setBusy(false, null, false);
  }
}

async function runAction(tab: ActiveTab, message: CompanionRequest): Promise<void> {
  const status = element<HTMLParagraphElement>("status");
  showError(null);
  setBusy(true, null, false);
  status.textContent =
    message.type === "collect-sample"
      ? "Collecting a bounded sample…"
      : message.type === "collect-assigned"
        ? "Collecting the selected categories…"
        : message.type === "discover-categories"
          ? "Reading category links…"
          : "Extracting this product…";
  const timer = window.setInterval(() => {
    void storedCollection().then((payload) => {
      renderExport(payload);
      if (payload?.stoppedReason) status.textContent = payload.stoppedReason;
    });
  }, 800);
  try {
    const response = await send(tab.id, message);
    if (!isResult(response)) {
      showError("Extraction is unavailable on this page.");
      return;
    }
    if (!response.ok) {
      showError(response.error);
      status.textContent = "";
      return;
    }
    activeScopeId = response.export.scopeId;
    renderExport(response.export);
    status.textContent = response.message;
    if (failureMessage(response.message)) showError(response.message);
    else showError(null);
  } catch {
    showError("Extraction is unavailable on this page.");
  } finally {
    window.clearInterval(timer);
    await refresh(tab, true);
  }
}

function supportedTab(tab: Tab | undefined): ActiveTab | null {
  if (!tab?.id || !tab.url) return null;
  try {
    const url = new URL(tab.url);
    if (url.protocol !== "https:") return null;
    const retailer = detectSfraRetailer(url.hostname);
    if (!retailer) return null;
    return { id: tab.id, url: tab.url, retailer };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
  const active = supportedTab(tab);
  if (!active) {
    element<HTMLParagraphElement>("retailer").textContent = "No retailer";
    element<HTMLParagraphElement>("page").textContent = "Extraction is unavailable here.";
    showError(`Open a ${supportedRetailerLabelList()} page. This companion does not read other websites.`);
    setBusy(false, null, false);
    renderExport(null);
  } else {
    await refresh(active);
  }

  element<HTMLButtonElement>("extract").addEventListener("click", () => {
    if (!active) return;
    void runAction(active, { type: "extract-current" });
  });
  element<HTMLButtonElement>("collect").addEventListener("click", () => {
    if (!active) return;
    void runAction(active, { type: "collect-sample" });
  });
  element<HTMLButtonElement>("discover").addEventListener("click", () => {
    if (!active) return;
    void (async () => {
      showError(null);
      setBusy(true, null, false);
      element<HTMLParagraphElement>("status").textContent = "Reading category links…";
      try {
        const response = await send(active.id, { type: "discover-categories" });
        const record = response as { ok?: boolean; categories?: unknown[]; error?: string };
        if (!record.ok) {
          showError(record.error ?? "Category discovery is unavailable on this page.");
          return;
        }
        element<HTMLParagraphElement>("status").textContent = `${record.categories?.length ?? 0} categories sent to Athena.`;
      } catch {
        showError("Category discovery is unavailable on this page.");
      } finally {
        await refresh(active, true);
      }
    })();
  });
  element<HTMLButtonElement>("assigned").addEventListener("click", () => {
    if (!active) return;
    void runAction(active, { type: "collect-assigned" });
  });
  element<HTMLButtonElement>("export").addEventListener("click", () => {
    void storedCollection().then((payload) => {
      if (!payload || (payload.families.length === 0 && payload.withoutFamilyIdentity.length === 0)) {
        showError("There are no saved observations in this collection to export.");
        return;
      }
      download(payload);
    });
  });
  element<HTMLButtonElement>("clear").addEventListener("click", () => {
    void (async () => {
      const stored = await extensionChrome().storage.local.get(STORAGE_KEY);
      const store = normalizeStore(stored[STORAGE_KEY], new Date().toISOString());
      if (!activeScopeId || !store.collections[activeScopeId]) {
        element<HTMLParagraphElement>("status").textContent = "No saved results for this collection.";
        showError(null);
        return;
      }
      const next = clearCollection(store, activeScopeId);
      if (Object.keys(next.collections).length === 0) {
        await extensionChrome().storage.local.remove(STORAGE_KEY);
      } else {
        await extensionChrome().storage.local.set({ [STORAGE_KEY]: next });
      }
      element<HTMLParagraphElement>("status").textContent = "Saved results for this collection were cleared.";
      showError(null);
      await refresh(active, true);
    })();
  });
}

void main();
