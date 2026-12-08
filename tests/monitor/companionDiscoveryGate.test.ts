import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import { applyCategoryDiscoveryResult } from "../../lib/monitor/categoryDiscoveryUx";
import { disconnectPlan } from "../../lib/monitor/browserAssistant";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import { getMonitorSource } from "../../services/monitor/monitorSources";
import { dispatchCompanionCommand, dispatchExtensionDiscovery, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import {
  COMPANION_PROTOCOL_VERSION,
  registeredRetailerEntryUrl,
} from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import {
  acceptRetailerNavigation,
  claimDiscoveryTurn,
  confirmSynchronizedDiscovery,
  DISCOVERY_FRESH_MS,
  localCredentialRemoval,
  planDurableDiscovery,
  planOwnedTab,
  planTabClose,
  releaseDiscoveryTurn,
} from "../../prototype/monitor/chrome-companion/src/discoveryControl";

const ROOT = process.cwd();
const TOKEN = `amc_${"b".repeat(48)}`;
const SENDER = "https://athena-v2.getoblic.com/monitor";
const CREDENTIAL_ID = "66666666-6666-4666-8666-666666666666";
const NOW = Date.parse("2026-12-08T12:00:00.000Z");

function command(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    type: "companion-command",
    protocol: COMPANION_PROTOCOL_VERSION,
    requestId: "discover-request",
    command: "discover-registered-retailer",
    payload: {},
    ...fields,
  };
}

function boundDeps(overrides: Partial<CompanionCommandDeps> = {}): CompanionCommandDeps {
  return {
    readCredential: async () => ({ token: TOKEN, athenaOrigin: "https://athena-v2.getoblic.com" }),
    rememberPairing: async () => undefined,
    forgetPairing: async () => undefined,
    readSupervision: async () => null,
    probeCredential: async () => ({ ok: true }),
    probeWorkspaceBinding: async () => ({ ok: true, bound: true, credentialId: CREDENTIAL_ID }),
    retailerPermission: async () => "granted",
    now: () => NOW,
    ...overrides,
  };
}

function code(result: Record<string, unknown>): string | undefined {
  const error = result.error as { code?: string } | undefined;
  return error?.code;
}

const category = {
  categoryKey: "robes",
  displayName: "Robes",
  canonicalUrl: "https://bonoboplanet.com/robes-femme-sc_010800",
  parentCategoryKey: null,
  productFamilyCount: null,
};

describe("Athena-controlled discovery authorization", () => {
  it("revalidates the current workspace binding and rejects a different account", async () => {
    releaseDiscoveryTurn();
    const mismatch = await dispatchCompanionCommand({
      message: command({ command: "discover-registered-retailer", payload: { sourceId: "bonobo" } }),
      senderOrigin: SENDER,
      deps: boundDeps({
        probeWorkspaceBinding: async () => ({ ok: false, error: { code: "ACCOUNT_MISMATCH" } }),
        runDiscovery: async () => {
          throw new Error("ran");
        },
      }),
    });
    assert.equal(code(mismatch), "ACCOUNT_MISMATCH");
    assert.equal(JSON.stringify(mismatch).includes(TOKEN), false);

    const entitled = await dispatchCompanionCommand({
      message: command({ command: "open-registered-retailer", requestId: "entitle-request", payload: { sourceId: "breal" } }),
      senderOrigin: SENDER,
      deps: boundDeps({
        probeWorkspaceBinding: async () => ({ ok: false, error: { code: "ENTITLEMENT_REQUIRED" } }),
        runDiscovery: async () => {
          throw new Error("ran");
        },
      }),
    });
    assert.equal(code(entitled), "ENTITLEMENT_REQUIRED");

    const revoked = await dispatchCompanionCommand({
      message: command({ command: "discover-registered-retailer", requestId: "revoked-request", payload: { sourceId: "cache-cache" } }),
      senderOrigin: SENDER,
      deps: boundDeps({
        probeCredential: async () => ({ ok: false, error: { code: "CREDENTIAL_REVOKED" } }),
        runDiscovery: async () => {
          throw new Error("ran");
        },
      }),
    });
    assert.equal(code(revoked), "CREDENTIAL_REVOKED");
  });

  it("rejects a foreign retailer, Toscane, and a page-supplied organization", async () => {
    releaseDiscoveryTurn();
    for (const sourceId of ["zara", "https://evil.example", ""]) {
      const result = await dispatchCompanionCommand({
        message: command({ payload: { sourceId } }),
        senderOrigin: SENDER,
        deps: boundDeps(),
      });
      assert.equal(result.ok, false, sourceId);
      assert.notEqual(code(result), "UNAVAILABLE");
    }
    const toscane = await dispatchCompanionCommand({
      message: command({ payload: { sourceId: "toscane" } }),
      senderOrigin: SENDER,
      deps: boundDeps({
        retailerPermission: async () => {
          throw new Error("permission");
        },
      }),
    });
    assert.equal(code(toscane), "UNSUPPORTED_RETAILER");
    const organization = await dispatchCompanionCommand({
      message: command({ payload: { sourceId: "bonobo", organizationId: "org-1" } }),
      senderOrigin: SENDER,
      deps: boundDeps(),
    });
    assert.equal(code(organization), "UNEXPECTED_FIELD");
  });

  it("requires confirmed synchronization and rejects a stale content response", () => {
    assert.deepEqual(confirmSynchronizedDiscovery({ ok: true, synchronized: true, categoryCount: 3, requestId: "discover-request" }, "discover-request"), {
      ok: true,
      synchronized: true,
      categoryCount: 3,
    });
    assert.equal(confirmSynchronizedDiscovery({ ok: true, synchronized: false, requestId: "discover-request" }, "discover-request").ok, false);
    assert.equal(confirmSynchronizedDiscovery({ ok: true, requestId: "other" }, "discover-request").ok, false);
    assert.equal(
      (confirmSynchronizedDiscovery({ ok: false, error: "NONE_FOUND", requestId: "discover-request" }, "discover-request") as { synchronized?: boolean }).synchronized,
      false,
    );
    const stale = confirmSynchronizedDiscovery({ ok: true, synchronized: true, categoryCount: 2, requestId: "old" }, "discover-request");
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "STALE_RESPONSE");
  });
});

describe("retailer navigation and tab ownership", () => {
  it("uses the registered apex entry and rejects an unapproved destination", () => {
    for (const sourceId of ["bonobo", "breal", "cache-cache"] as const) {
      const entry = registeredRetailerEntryUrl(sourceId);
      const source = getMonitorSource(sourceId);
      assert.equal(entry, source ? `https://${source.registrableDomain}/` : null);
      assert.equal(acceptRetailerNavigation(entry ?? "", sourceId).ok, true);
      assert.equal(acceptRetailerNavigation(`https://www.${source?.registrableDomain}/fr/robes`, sourceId).ok, true);
    }
    for (const rejected of [
      "https://shop.bonoboplanet.com/",
      "https://bonoboplanet.com.evil.com/",
      "http://bonoboplanet.com/",
      "https://www.toscane-boutique.fr/",
      "javascript:alert(1)",
    ]) {
      assert.equal(acceptRetailerNavigation(rejected, "bonobo").ok, false, rejected);
    }
  });

  it("reuses only a tab the Assistant stored and does not close any other tab", () => {
    const token = "ab".repeat(16);
    assert.deepEqual(
      planOwnedTab({ ownedTabId: 7, liveTabId: 7, liveUrl: "https://www.bonoboplanet.com/fr", storedToken: token, pageToken: token }),
      { action: "reuse", tabId: 7 },
    );
    assert.deepEqual(
      planOwnedTab({ ownedTabId: 7, liveTabId: 7, liveUrl: "https://mail.google.com/mail", storedToken: token, pageToken: token }),
      { action: "create" },
    );
    assert.deepEqual(
      planOwnedTab({ ownedTabId: 7, liveTabId: 7, liveUrl: "https://bonoboplanet.com/", storedToken: token, pageToken: "cd".repeat(16) }),
      { action: "create" },
    );
    assert.deepEqual(planOwnedTab({ ownedTabId: 7, liveTabId: null, liveUrl: null, storedToken: token, pageToken: token }), { action: "create" });
    assert.deepEqual(planOwnedTab({ ownedTabId: null, liveTabId: 9, liveUrl: "https://bonoboplanet.com/", storedToken: token, pageToken: token }), { action: "create" });
    assert.equal(planTabClose({ ownedTabId: 7, tabId: 7, storedToken: token, pageToken: token }), "close");
    assert.equal(planTabClose({ ownedTabId: 7, tabId: 7, storedToken: token, pageToken: null }), "leave");
    assert.equal(planTabClose({ ownedTabId: 7, tabId: 9, storedToken: token, pageToken: token }), "leave");
    assert.equal(planTabClose({ ownedTabId: null, tabId: 9, storedToken: token, pageToken: token }), "leave");
    const runtime = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/discoveryRuntime.ts"), "utf8");
    assert.match(runtime, /tabs\.create/);
    assert.match(runtime, /sessionStorage/);
    assert.doesNotMatch(runtime, /tabs\.query|tabs\.remove/);
    assert.match(runtime, /content\.js/);
    assert.match(runtime, /discover-categories/);
  });
});

describe("discovery concurrency and restart recovery", () => {
  it("allows only one discovery across Athena and the popup", async () => {
    releaseDiscoveryTurn();
    let runs = 0;
    let releaseRun: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      releaseRun = resolve;
    });
    const deps = boundDeps({
      runDiscovery: async () => {
        runs += 1;
        await gate;
        return { ok: true, opened: true as const, synchronized: true as const, categoryCount: 2 };
      },
    });
    const first = dispatchCompanionCommand({
      message: command({ command: "discover-registered-retailer", requestId: "first-request", payload: { sourceId: "bonobo" } }),
      senderOrigin: SENDER,
      deps,
    });
    const second = dispatchExtensionDiscovery({ requestId: "popup-request", sourceId: "breal", deps });
    try {
      const blocked = await second;
      assert.equal(code(blocked), "DISCOVERY_ACTIVE");
    } finally {
      releaseRun();
    }
    const completed = await first;
    assert.equal(completed.ok, true);
    assert.equal(completed.synchronized, true);
    assert.equal(runs, 1);
    assert.equal(claimDiscoveryTurn(), true);
    releaseDiscoveryTurn();
  });

  it("rejects a fresh interrupted record and replaces a stale one", () => {
    const fresh = planDurableDiscovery({
      existing: { version: 1, requestId: "old-request", sourceId: "bonobo", owner: "athena", startedAt: NOW, tabId: 4 },
      requestId: "new-request",
      sourceId: "bonobo",
      owner: "popup",
      nowMs: NOW + 1_000,
    });
    assert.deepEqual(fresh, { action: "reject", code: "DISCOVERY_ACTIVE" });
    const stale = planDurableDiscovery({
      existing: { version: 1, requestId: "old-request", sourceId: "bonobo", owner: "athena", startedAt: NOW - DISCOVERY_FRESH_MS - 1, tabId: 4 },
      requestId: "new-request",
      sourceId: "cache-cache",
      owner: "athena",
      nowMs: NOW,
    });
    assert.equal(stale.action, "start");
    if (stale.action === "start") {
      assert.equal(stale.interruptedPrevious, true);
      assert.equal(stale.record.requestId, "new-request");
      assert.equal(stale.record.tabId, null);
    }
  });

  it("refuses discovery while a collection is active", async () => {
    releaseDiscoveryTurn();
    const result = await dispatchCompanionCommand({
      message: command({ payload: { sourceId: "bonobo" } }),
      senderOrigin: SENDER,
      deps: boundDeps({
        readSupervision: async () => ({ jobId: "job-1", sourceId: "bonobo", tabId: 4, phase: "collecting", generation: 1 }),
        runDiscovery: async () => {
          throw new Error("ran");
        },
      }),
    });
    assert.equal(code(result), "COLLECTION_ACTIVE");
  });
});

describe("category refresh preservation", () => {
  const previous = { mode: "categories" as const, categories: [category], selectedKeys: ["robes"] };

  it("keeps selections and other state when synchronization is confirmed", () => {
    const applied = applyCategoryDiscoveryResult({
      previous: { ...previous, mode: "whole_catalog", selectedKeys: [] },
      command: { ok: true, errorCode: null, synchronized: true, categoryCount: 1 },
      fetched: [category, { ...category, categoryKey: "jeans", displayName: "Jeans" }],
    });
    assert.equal(applied.mode, "whole_catalog");
    assert.equal(applied.notice, "synchronized");
    assert.equal(applied.categories.length, 2);
    assert.deepEqual(applied.selectedKeys, []);
    const kept = applyCategoryDiscoveryResult({
      previous: { ...previous, selectedKeys: ["robes", "gone"] },
      command: { ok: true, errorCode: null, synchronized: true, categoryCount: 1 },
      fetched: [category],
    });
    assert.deepEqual(kept.selectedKeys, ["robes"]);
    assert.deepEqual(kept.categories.map((item) => item.categoryKey), ["robes"]);
  });

  it("does not erase categories when discovery or refresh fails or finds nothing", () => {
    const failed = applyCategoryDiscoveryResult({
      previous,
      command: { ok: false, errorCode: "SYNC_UNCONFIRMED", synchronized: false, categoryCount: 0 },
      fetched: [],
    });
    assert.deepEqual(failed.categories, previous.categories);
    assert.deepEqual(failed.selectedKeys, ["robes"]);
    assert.equal(failed.notice, "retry");
    const empty = applyCategoryDiscoveryResult({
      previous,
      command: { ok: true, errorCode: "NONE_FOUND", synchronized: false, categoryCount: 0 },
      fetched: [],
    });
    assert.deepEqual(empty.categories, previous.categories);
    assert.deepEqual(empty.selectedKeys, ["robes"]);
    assert.equal(empty.notice, "empty");
    assert.notEqual(empty.mode, "whole_catalog");
  });
});

describe("disconnect revocation order", () => {
  it("revokes the bound server credential before any local removal", () => {
    const plan = disconnectPlan({
      rememberedId: "11111111-1111-4111-8111-111111111111",
      reportedId: CREDENTIAL_ID,
      activeCollection: false,
      workspaceBinding: "bound",
    });
    assert.deepEqual(plan, { action: "revoke-server", credentialId: CREDENTIAL_ID });
    assert.equal(localCredentialRemoval({
      serverConfirmed: false,
      requestedId: CREDENTIAL_ID,
      storedId: CREDENTIAL_ID,
      requestedGeneration: null,
      storedGeneration: null,
    }).action, "keep");
    assert.equal(localCredentialRemoval({
      serverConfirmed: true,
      requestedId: CREDENTIAL_ID,
      storedId: CREDENTIAL_ID,
      requestedGeneration: null,
      storedGeneration: null,
    }).action, "remove");
    assert.equal(localCredentialRemoval({
      serverConfirmed: true,
      requestedId: CREDENTIAL_ID,
      storedId: "77777777-7777-4777-8777-777777777777",
      requestedGeneration: null,
      storedGeneration: null,
    }).action, "mismatch");
    assert.equal(disconnectPlan({ rememberedId: CREDENTIAL_ID, reportedId: CREDENTIAL_ID, activeCollection: true, workspaceBinding: "bound" }).action, "blocked");
  });
});

describe("customer discovery copy", () => {
  const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

  it("publishes the discovery states in all six languages", () => {
    const keys = Object.keys(monitorCopyEn.intelligence.discovery);
    for (const copy of copies) {
      assert.deepEqual(Object.keys(copy.intelligence.discovery), keys);
      for (const value of Object.values(copy.intelligence.discovery)) {
        assert.equal(typeof value, "string");
        assert.equal(value.trim().length > 0, true);
        assert.equal(/credential|bearer|protocol|amc_|extension id/i.test(value), false);
      }
    }
    assert.notEqual(monitorCopyFr.intelligence.discovery.discovering, monitorCopyEn.intelligence.discovery.discovering);
    assert.notEqual(monitorCopyEs.intelligence.discovery.reconnect, monitorCopyEn.intelligence.discovery.reconnect);
    assert.notEqual(monitorCopyIt.intelligence.discovery.interrupted, monitorCopyEn.intelligence.discovery.interrupted);
    assert.notEqual(monitorCopyDe.intelligence.discovery.attention, monitorCopyEn.intelligence.discovery.attention);
    assert.notEqual(monitorCopyPt.intelligence.discovery.retry, monitorCopyEn.intelligence.discovery.retry);
  });

  it("shows refresh and a synchronized notice without a technical error", () => {
    const html = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: monitorCopyEn,
        locale: "en",
        catalog: customerIntelligenceCatalog(),
        step: "scope",
        draft: draft(),
        mixed: false,
        saving: false,
        companionConnected: true,
        companionLink: "connected",
        onIndustry: () => undefined,
        onCapability: () => undefined,
        onAnalysisMethod: () => undefined,
        onToggleSource: () => undefined,
        onScopeMode: () => undefined,
        onToggleCategory: () => undefined,
        onName: () => undefined,
        onContinue: () => undefined,
        onBack: () => undefined,
        onReviewStep: () => undefined,
        onActivate: () => undefined,
        onCancel: () => undefined,
        onConnectCompanion: () => undefined,
        onDisconnectCompanion: () => undefined,
        onDiscoverCategories: () => undefined,
      }),
    );
    assert.match(html, /Refresh categories/);
    assert.match(html, /Categories synchronized/);
    assert.equal(/credential|bearer|protocol/i.test(html), false);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /assistant\.discover/);
    assert.match(workspace, /applyCategoryDiscoveryResult/);
    assert.match(workspace, /reloadSyncedCategories/);
    const popup = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/popup.ts"), "utf8");
    assert.match(popup, /popup-discover/);
    assert.match(popup, /collect-assigned/);
    const content = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/content.ts"), "utf8");
    assert.match(content, /assessCategoryDiscovery/);
    assert.match(content, /saved\.ok !== true/);
  });
});

function draft(): CreationDraft {
  return {
    id: null,
    name: "Spring intelligence",
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "companion",
    sourceIds: ["bonobo"],
    scopes: {
      bonobo: {
        mode: "categories",
        categories: [category],
        selectedKeys: ["robes"],
        status: "ready",
        notice: "synchronized",
      },
    },
  };
}
