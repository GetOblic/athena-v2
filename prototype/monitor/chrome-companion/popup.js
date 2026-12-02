"use strict";
(() => {
  // prototype/monitor/publicPathPolicy.ts
  var SFRA_PRODUCT_PATH = /-\d{12,}\.html$/i;
  var SFRA_CATEGORY_PATH = /-(?:sc|c|tp)_[0-9a-z]+$/i;
  function classifySfraEntryUrl(rawUrl) {
    const path = new URL(rawUrl).pathname;
    if (SFRA_PRODUCT_PATH.test(path)) return "product";
    if (SFRA_CATEGORY_PATH.test(path)) return "category";
    return "home";
  }
  function canonicalPublicUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      parsed.hash = "";
      parsed.username = "";
      parsed.password = "";
      const dropKeys = [];
      parsed.searchParams.forEach((_value, key) => {
        if (/^(utm_|fbclid|gclid|mc_|session|sid|ref)$/i.test(key) || key.toLowerCase().startsWith("utm_")) {
          dropKeys.push(key);
        }
      });
      for (const key of dropKeys) parsed.searchParams.delete(key);
      let href = parsed.toString();
      if (parsed.pathname !== "/" && href.endsWith("/")) href = href.slice(0, -1);
      return href;
    } catch {
      return null;
    }
  }

  // prototype/monitor/limits.ts
  var MONITOR_LIMITS = {
    maxFamilies: 20,
    maxListingPages: 2,
    maxProductUrls: 80,
    maxRequests: 40,
    maxConcurrency: 1,
    delayMs: 400,
    pageTimeoutMs: 2e4,
    siteDeadlineMs: 8 * 6e4,
    maxHtmlBytes: 4e6,
    maxTextLength: 300
  };

  // prototype/monitor/chrome-companion/src/model.ts
  var STORAGE_KEY = "monitorCompanion";
  var MIN_DISTINCT_COLOR_PATTERNS = 4;
  var SAMPLE_FAMILY_TARGET = MONITOR_LIMITS.maxFamilies;
  var STORE_PROTOTYPE = "athena-monitor-chrome-companion-store";
  function categoryScopeId(retailerId, categoryUrl) {
    return `category:${retailerId}:${categoryUrl}`;
  }
  function productScopeId(retailerId, productUrl) {
    return `product:${retailerId}:${productUrl}`;
  }
  function sampleCounters(families, unidentified, errors) {
    return {
      distinctFamilies: families.length,
      matchingMinimum: families.filter((family) => family.thresholdMatch).length,
      unidentified: unidentified.length,
      errors: errors.length,
      sampleFamilyTarget: SAMPLE_FAMILY_TARGET
    };
  }
  function buildCompanionExport(input) {
    const families = [...input.families];
    const unidentified = [...input.unidentified];
    const retailer = input.retailer ?? "bonoboplanet.com";
    return {
      prototype: "athena-monitor-chrome-companion",
      retailer,
      scopeId: input.scopeId || `legacy:${retailer}`,
      scopeKind: input.scopeKind ?? "category",
      sourceCategoryUrl: input.sourceCategoryUrl ?? null,
      collectedAt: input.collectedAt === void 0 ? input.exportedAt : input.collectedAt,
      coverage: input.coverage ?? "partial-sample",
      completeCategoryCoverage: input.coverage === "completed-category",
      minDistinctColorPatterns: MIN_DISTINCT_COLOR_PATTERNS,
      sampleFamilyTarget: SAMPLE_FAMILY_TARGET,
      counters: sampleCounters(families, unidentified, input.errors),
      exportedAt: input.exportedAt,
      stoppedReason: input.stoppedReason,
      errors: input.errors,
      families,
      matchingFamilies: families.filter((family) => family.thresholdMatch),
      withoutFamilyIdentity: unidentified,
      duplicatesRemoved: input.duplicatesRemoved
    };
  }
  function isCompanionExport(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.prototype === "athena-monitor-chrome-companion" && Array.isArray(record.families);
  }
  function emptyStore() {
    return { prototype: STORE_PROTOTYPE, collections: {} };
  }
  function isCompanionStore(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.prototype === STORE_PROTOTYPE && !!record.collections && typeof record.collections === "object" && !Array.isArray(record.collections);
  }
  function coerceExport(value, now) {
    const retailer = typeof value.retailer === "string" && value.retailer ? value.retailer : "bonoboplanet.com";
    return buildCompanionExport({
      families: Array.isArray(value.families) ? value.families : [],
      unidentified: Array.isArray(value.withoutFamilyIdentity) ? value.withoutFamilyIdentity : [],
      duplicatesRemoved: typeof value.duplicatesRemoved === "number" ? value.duplicatesRemoved : 0,
      errors: Array.isArray(value.errors) ? value.errors : [],
      stoppedReason: value.stoppedReason ?? null,
      exportedAt: value.exportedAt ?? now,
      retailer,
      scopeId: value.scopeId || `legacy:${retailer}`,
      scopeKind: value.scopeKind ?? "category",
      sourceCategoryUrl: value.sourceCategoryUrl ?? null,
      collectedAt: value.collectedAt ?? value.exportedAt ?? now,
      coverage: value.coverage ?? "partial-sample"
    });
  }
  function normalizeStore(value, now) {
    if (isCompanionStore(value)) {
      const collections = {};
      for (const [key, entry] of Object.entries(value.collections)) {
        if (!isCompanionExport(entry)) continue;
        const coerced = coerceExport(entry, now);
        collections[coerced.scopeId || key] = coerced;
      }
      return { prototype: STORE_PROTOTYPE, collections };
    }
    if (isCompanionExport(value)) {
      const coerced = coerceExport(value, now);
      return { prototype: STORE_PROTOTYPE, collections: { [coerced.scopeId]: coerced } };
    }
    return emptyStore();
  }
  function clearCollection(store, scopeId) {
    const collections = { ...store.collections };
    delete collections[scopeId];
    return { prototype: STORE_PROTOTYPE, collections };
  }

  // prototype/monitor/chrome-companion/src/retailers.ts
  var RETAILERS = [
    {
      id: "bonoboplanet.com",
      label: "Bonobo",
      exportFilename: "bonobo-product-families.json"
    },
    {
      id: "breal.net",
      label: "Br\xE9al",
      exportFilename: "breal-product-families.json"
    },
    {
      id: "cache-cache.fr",
      label: "Cache Cache",
      exportFilename: "cache-cache-product-families.json"
    }
  ];
  function detectSfraRetailer(hostname) {
    const host = hostname.toLowerCase().replace(/^www\./, "");
    return RETAILERS.find((retailer) => retailer.id === host) ?? null;
  }
  function supportedRetailerLabelList() {
    return "Bonobo, Br\xE9al, or Cache Cache";
  }

  // prototype/monitor/chrome-companion/src/popup.ts
  var activeScopeId = null;
  function extensionChrome() {
    return globalThis.chrome;
  }
  function element(id) {
    const node = document.querySelector(`#${id}`);
    if (!node) throw new Error(`MISSING_${id}`);
    return node;
  }
  function shortUrl(url) {
    if (url.length <= 72) return url;
    return `${url.slice(0, 69)}\u2026`;
  }
  function showError(message) {
    const node = element("error");
    if (!message) {
      node.hidden = true;
      node.textContent = "";
      return;
    }
    node.hidden = false;
    node.textContent = message;
  }
  function addLine(parent, text, className) {
    const line = document.createElement("p");
    if (className) line.className = className;
    line.textContent = text;
    parent.append(line);
  }
  function renderObservation(observation) {
    const item = document.createElement("li");
    item.className = observation.thresholdMatch ? "match" : "below";
    addLine(item, observation.productName ?? "Unnamed product", "name");
    const identity = observation.familyId ?? "no reliable family id";
    addLine(item, `${observation.distinctColorOrPatternCount} colors or patterns \xB7 ${identity}`, "meta");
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
  function renderExport(payload) {
    const summary = element("summary");
    const list = element("results");
    const unidentified = element("unidentified");
    const scope = element("scope");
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
    if (!payload || payload.families.length === 0 && payload.withoutFamilyIdentity.length === 0) {
      summary.textContent = payload?.coverage === "partial-sample" ? "No families saved for this category sample." : "No saved families.";
      unidentified.hidden = true;
      unidentified.textContent = "";
      return;
    }
    summary.textContent = payload.coverage === "single-product" ? `${distinct} product family on this page. ${matching} have at least 4 colors or patterns.` : `Partial category sample. ${distinct} distinct families. ${matching} have at least 4 colors or patterns.`;
    for (const family of payload.families) list.append(renderObservation(family));
    if (payload.withoutFamilyIdentity.length) {
      unidentified.hidden = false;
      unidentified.textContent = `${payload.withoutFamilyIdentity.length} product pages had no reliable family identifier and were kept separate.`;
    } else {
      unidentified.hidden = true;
      unidentified.textContent = "";
    }
  }
  async function storedCollection() {
    if (!activeScopeId) return null;
    const stored = await extensionChrome().storage.local.get(STORAGE_KEY);
    const store = normalizeStore(stored[STORAGE_KEY], (/* @__PURE__ */ new Date()).toISOString());
    return store.collections[activeScopeId] ?? null;
  }
  function download(payload) {
    const file = { ...payload, exportedAt: (/* @__PURE__ */ new Date()).toISOString(), completeCategoryCoverage: false };
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = detectSfraRetailer(payload.retailer)?.exportFilename ?? `${payload.retailer}-product-families.json`;
    link.click();
    URL.revokeObjectURL(url);
  }
  function setBusy(busy, pageKind, available) {
    element("extract").disabled = busy || !available || pageKind !== "product";
    element("collect").disabled = busy || !available || pageKind !== "category";
    element("discover").disabled = busy || pageKind == null;
    element("assigned").disabled = busy || !available;
    element("export").disabled = busy;
    element("clear").disabled = busy;
  }
  async function send(tabId, message) {
    await extensionChrome().scripting.executeScript({
      target: { tabId },
      files: ["content.js"]
    });
    return extensionChrome().tabs.sendMessage(tabId, message);
  }
  function isInspect(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.ok === true && typeof record.url === "string" && typeof record.pageKind === "string" && typeof record.retailerId === "string";
  }
  function isResult(value) {
    if (!value || typeof value !== "object") return false;
    const record = value;
    return record.ok === true || record.ok === false;
  }
  function pageLabel(pageKind) {
    if (pageKind === "product") return "Product page";
    if (pageKind === "category") return "Category page";
    return "Other page";
  }
  function failureMessage(message) {
    return /challenge|denying|unavailable|HTTP \d+|Collection stopped/i.test(message);
  }
  function scopeForUrl(retailerId, pageUrl) {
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
  async function refresh(tab, preserveError = false) {
    const retailer = element("retailer");
    const page = element("page");
    if (!tab) {
      activeScopeId = null;
      retailer.textContent = "No retailer";
      page.textContent = "Extraction is unavailable here.";
      setBusy(false, null, false);
      renderExport(null);
      return;
    }
    retailer.textContent = `${tab.retailer.label} \xB7 ${tab.retailer.id}`;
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
      retailer.textContent = `${response.retailer} \xB7 ${response.retailerId}`;
      page.textContent = `${pageLabel(response.pageKind)} \xB7 ${shortUrl(response.url)}`;
      renderExport(await storedCollection());
      if (!preserveError) showError(response.unavailableReason);
      setBusy(false, response.pageKind, response.unavailableReason == null);
    } catch {
      page.textContent = "Page not ready";
      if (!preserveError) showError(`Reload this ${tab.retailer.label} page, then open the companion again.`);
      setBusy(false, null, false);
    }
  }
  async function runAction(tab, message) {
    const status = element("status");
    showError(null);
    setBusy(true, null, false);
    status.textContent = message.type === "collect-sample" ? "Collecting a bounded sample\u2026" : message.type === "collect-assigned" ? "Collecting the selected categories\u2026" : message.type === "discover-categories" ? "Reading category links\u2026" : "Extracting this product\u2026";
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
  function supportedTab(tab) {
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
  async function main() {
    const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
    const active = supportedTab(tab);
    if (!active) {
      element("retailer").textContent = "No retailer";
      element("page").textContent = "Extraction is unavailable here.";
      showError(`Open a ${supportedRetailerLabelList()} page. This companion does not read other websites.`);
      setBusy(false, null, false);
      renderExport(null);
    } else {
      await refresh(active);
    }
    element("extract").addEventListener("click", () => {
      if (!active) return;
      void runAction(active, { type: "extract-current" });
    });
    element("collect").addEventListener("click", () => {
      if (!active) return;
      void runAction(active, { type: "collect-sample" });
    });
    element("discover").addEventListener("click", () => {
      if (!active) return;
      void (async () => {
        showError(null);
        setBusy(true, null, false);
        element("status").textContent = "Reading category links\u2026";
        try {
          const response = await send(active.id, { type: "discover-categories" });
          const record = response;
          if (!record.ok) {
            showError(record.error ?? "Category discovery is unavailable on this page.");
            return;
          }
          element("status").textContent = `${record.categories?.length ?? 0} categories sent to Athena.`;
        } catch {
          showError("Category discovery is unavailable on this page.");
        } finally {
          await refresh(active, true);
        }
      })();
    });
    element("assigned").addEventListener("click", () => {
      if (!active) return;
      void runAction(active, { type: "collect-assigned" });
    });
    element("export").addEventListener("click", () => {
      void storedCollection().then((payload) => {
        if (!payload || payload.families.length === 0 && payload.withoutFamilyIdentity.length === 0) {
          showError("There are no saved observations in this collection to export.");
          return;
        }
        download(payload);
      });
    });
    element("clear").addEventListener("click", () => {
      void (async () => {
        const stored = await extensionChrome().storage.local.get(STORAGE_KEY);
        const store = normalizeStore(stored[STORAGE_KEY], (/* @__PURE__ */ new Date()).toISOString());
        if (!activeScopeId || !store.collections[activeScopeId]) {
          element("status").textContent = "No saved results for this collection.";
          showError(null);
          return;
        }
        const next = clearCollection(store, activeScopeId);
        if (Object.keys(next.collections).length === 0) {
          await extensionChrome().storage.local.remove(STORAGE_KEY);
        } else {
          await extensionChrome().storage.local.set({ [STORAGE_KEY]: next });
        }
        element("status").textContent = "Saved results for this collection were cleared.";
        showError(null);
        await refresh(active, true);
      })();
    });
  }
  void main();
})();
