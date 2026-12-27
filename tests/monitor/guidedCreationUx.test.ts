import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { AnalysisMethodSwitchNotice, MonitorCreation, type CreationDraft } from "../../components/monitor/MonitorCreation";
import {
  applyGuidedChoice,
  availableAnalysisMethods,
  creationContinueEnabled,
  creationStepState,
  type CreationStep,
  existingMonitorCreationSelection,
  planAnalysisMethodSwitch,
  previousCreationStep,
  resolveContextualCreation,
  sourcesForAnalysisMethod,
  type CustomerIntelligenceCatalog,
} from "../../lib/monitor/monitorDashboard";
import { creationReturnLocation, createLocation, networkLocation } from "../../lib/monitor/monitorNavigation";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { resolveCustomerMonitorConfiguration } from "../../services/monitor/intelligenceCreation";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";

const ROOT = process.cwd();
const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const CACHE = "https://www.cache-cache.fr/robes-femme-sc_010800";

function creation(step: CreationStep, draft: CreationDraft, mixed = false) {
  return renderToStaticMarkup(
    createElement(MonitorCreation, {
      copy: en.monitor,
      locale: "en",
      catalog: customerIntelligenceCatalog(),
      step,
      draft,
      mixed,
      saving: false,
      companionConnected: false,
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
}

function draft(overrides: Partial<CreationDraft> = {}): CreationDraft {
  return {
    id: null,
    name: "Spring intelligence",
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    classified: true,
    analysisMethod: "",
    sourceIds: [],
    scopes: {},
    ...overrides,
  };
}

function withoutInteraction(catalog: CustomerIntelligenceCatalog, interactionId: "autonomous" | "browser_companion") {
  const removed = new Set(
    catalog.sources
      .filter((source) => source.requiredCustomerAcquisitionInteraction.id === interactionId)
      .map((source) => source.id),
  );
  return {
    ...catalog,
    sources: catalog.sources.filter((source) => !removed.has(source.id)),
    capabilities: catalog.capabilities.map((capability) => ({
      ...capability,
      compatibleSourceIds: capability.compatibleSourceIds.filter((sourceId) => !removed.has(sourceId)),
    })),
  };
}

describe("guided creation ux", () => {
  it("derives analysis methods from the source registry", () => {
    const catalog = customerIntelligenceCatalog();
    const methods = availableAnalysisMethods(catalog, "fashion-apparel", "BESTSELLER_INTELLIGENCE");
    assert.deepEqual(methods, ["automatic", "companion"]);
    const automatic = sourcesForAnalysisMethod(catalog, "fashion-apparel", "BESTSELLER_INTELLIGENCE", "automatic");
    const companion = sourcesForAnalysisMethod(catalog, "fashion-apparel", "BESTSELLER_INTELLIGENCE", "companion");
    assert.deepEqual(
      automatic.map((source) => source.id),
      catalog.sources
        .filter((source) => source.requiredCustomerAcquisitionInteraction.id === "autonomous")
        .map((source) => source.id),
    );
    assert.deepEqual(
      companion.map((source) => source.id),
      catalog.sources
        .filter((source) => source.requiredCustomerAcquisitionInteraction.id === "browser_companion")
        .map((source) => source.id),
    );
    assert.deepEqual(automatic.map((source) => source.displayName), ["Toscane", "Armand Thiery", "Pamela Scott", "Carraig Donn", "McElhinneys", "iClothing", "Dunnes Stores", "Marks & Spencer"]);
    assert.deepEqual(companion.map((source) => source.displayName), ["Bréal", "Bonobo", "Cache Cache"]);
    const creationSource = readFileSync(join(ROOT, "components/monitor/MonitorCreation.tsx"), "utf8");
    const grouping = readFileSync(join(ROOT, "lib/monitor/monitorDashboard.ts"), "utf8");
    assert.doesNotMatch(creationSource, /toscane|breal|bonobo|cache-cache/i);
    assert.doesNotMatch(grouping, /toscane|breal|bonobo|cache-cache/i);
    assert.match(creationSource, /availableAnalysisMethods/);
    assert.match(creationSource, /grid-cols-1/);
    assert.match(creationSource, /sm:grid-cols-2/);
    assert.match(creationSource, /md:grid-cols-2/);
    assert.match(creationSource, /overflow-x-auto/);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const floating = workspace.lastIndexOf("<FloatingIntelligenceTasks");
    assert.ok(floating > workspace.indexOf('location.surface === "create"'));
    assert.match(workspace, /emptyScope\(mode: CreationScope\["mode"\] = "categories"\)/);
    assert.doesNotMatch(workspace, /emptyScope\("whole_catalog"\)/);
  });

  it("preselects the only available method and keeps both methods available otherwise", () => {
    const catalog = customerIntelligenceCatalog();
    const both = resolveContextualCreation(catalog, {
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    assert.equal(both.analysisMethod, "");
    assert.equal(both.step, "sources");
    const automaticOnly = resolveContextualCreation(withoutInteraction(catalog, "browser_companion"), {
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    assert.equal(automaticOnly.analysisMethod, "automatic");
    assert.equal(automaticOnly.step, "sources");
    assert.deepEqual(automaticOnly.sourceIds, []);
    const companionOnly = resolveContextualCreation(withoutInteraction(catalog, "autonomous"), {
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    assert.equal(companionOnly.analysisMethod, "companion");
    assert.deepEqual(companionOnly.sourceIds, []);
  });

  it("shows one method's retailers and blocks an incompatible mix before it can be selected", () => {
    const automatic = creation(
      "sources",
      draft({ analysisMethod: "automatic", sourceIds: ["toscane"] }),
    );
    assert.match(automatic, /data-analysis-method="automatic"[^>]*aria-pressed="true"/);
    assert.match(automatic, /data-analysis-method="companion"[^>]*aria-pressed="false"/);
    assert.match(automatic, /data-source-id="toscane"[^>]*aria-pressed="true"/);
    assert.match(automatic, /data-selected-count="1"/);
    assert.match(automatic, /1 selected/);
    assert.doesNotMatch(automatic, /data-source-id="breal"|data-source-id="bonobo"|data-source-id="cache-cache"/);
    assert.doesNotMatch(automatic, /Bréal|Bonobo|Cache Cache/);

    const companion = creation(
      "sources",
      draft({ analysisMethod: "companion", sourceIds: ["breal", "bonobo"] }),
    );
    assert.match(companion, /data-analysis-method="companion"[^>]*aria-pressed="true"/);
    assert.match(companion, /data-source-id="breal"[^>]*aria-pressed="true"/);
    assert.match(companion, /data-source-id="bonobo"[^>]*aria-pressed="true"/);
    assert.match(companion, /data-source-id="cache-cache"[^>]*aria-pressed="false"/);
    assert.match(companion, /data-selected-count="2"/);
    assert.match(companion, /2 selected/);
    assert.match(companion, /https:\/\/breal\.net\//);
    assert.match(companion, /https:\/\/bonoboplanet\.com\//);
    assert.doesNotMatch(companion, /data-source-id="toscane"|Toscane/);

    const undecided = creation("sources", draft());
    assert.doesNotMatch(undecided, /data-source-id=/);
    assert.match(undecided, /data-analysis-method="automatic"/);
    assert.match(undecided, /data-analysis-method="companion"/);
    assert.match(undecided, /<button[^>]*disabled[^>]*>Continue<\/button>/);
  });

  it("asks before a method switch removes retailers and drops incompatible sources after confirmation", () => {
    const catalog = customerIntelligenceCatalog();
    const plan = planAnalysisMethodSwitch({
      catalog,
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      sourceIds: ["breal", "bonobo"],
      nextMethod: "automatic",
    });
    assert.equal(plan.requiresConfirmation, true);
    assert.deepEqual(plan.removedSourceIds, ["breal", "bonobo"]);
    assert.deepEqual(plan.retainedSourceIds, []);
    const same = planAnalysisMethodSwitch({
      catalog,
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      sourceIds: ["toscane"],
      nextMethod: "automatic",
    });
    assert.equal(same.requiresConfirmation, false);
    assert.deepEqual(same.retainedSourceIds, ["toscane"]);
    const notice = renderToStaticMarkup(
      createElement(AnalysisMethodSwitchNotice, {
        copy: en.monitor.intelligence,
        retailers: "Bréal, Bonobo",
        onConfirm: () => undefined,
        onStay: () => undefined,
      }),
    );
    assert.match(notice, /data-method-switch/);
    assert.match(notice, /Change analysis method\?/);
    assert.match(notice, /These retailers will be removed: Bréal, Bonobo/);
    assert.match(notice, /Keep current selection/);
    const applied = applyGuidedChoice({
      catalog,
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      analysisMethod: "automatic",
      sourceIds: ["breal", "bonobo", "toscane"],
      preselectSingleMethod: false,
    });
    assert.equal(applied.analysisMethod, "automatic");
    assert.deepEqual(applied.sourceIds, ["toscane"]);
    assert.deepEqual(applied.removedSourceIds, ["breal", "bonobo"]);
    const narrowed = applyGuidedChoice({
      catalog: withoutInteraction(catalog, "autonomous"),
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      analysisMethod: "automatic",
      sourceIds: ["toscane", "bonobo"],
      preselectSingleMethod: true,
    });
    assert.equal(narrowed.analysisMethod, "companion");
    assert.deepEqual(narrowed.sourceIds, ["bonobo"]);
    assert.deepEqual(narrowed.removedSourceIds, ["toscane"]);
  });

  it("opens capability creation on sources and retailer creation on market scope", () => {
    const catalog = customerIntelligenceCatalog();
    const fromCapability = resolveContextualCreation(catalog, {
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    assert.equal(fromCapability.step, "sources");
    assert.equal(fromCapability.industryId, "fashion-apparel");
    assert.equal(fromCapability.capabilityId, "BESTSELLER_INTELLIGENCE");
    assert.deepEqual(fromCapability.sourceIds, []);
    const capabilityHtml = creation("sources", draft());
    assert.match(capabilityHtml, /data-creation-step-state="completed" data-creation-step-id="industry"/);
    assert.match(capabilityHtml, /data-creation-step-state="completed" data-creation-step-id="capability"/);
    assert.match(capabilityHtml, /data-creation-step-state="current" data-creation-step-id="sources"/);
    assert.match(capabilityHtml, /data-creation-step-state="upcoming" data-creation-step-id="scope"/);
    assert.equal((capabilityHtml.match(/data-step-mark="check"/g) ?? []).length, 2);

    const fromRetailer = resolveContextualCreation(catalog, { sourceId: "bonobo" });
    assert.equal(fromRetailer.step, "scope");
    assert.equal(fromRetailer.analysisMethod, "companion");
    assert.equal(fromRetailer.industryId, "fashion-apparel");
    assert.equal(fromRetailer.capabilityId, "BESTSELLER_INTELLIGENCE");
    assert.deepEqual(fromRetailer.sourceIds, ["bonobo"]);
    const retailerHtml = creation(
      "scope",
      draft({
        analysisMethod: "companion",
        sourceIds: ["bonobo"],
        scopes: { bonobo: { mode: "categories", categories: [], selectedKeys: [], status: "idle" } },
      }),
    );
    assert.match(retailerHtml, /data-creation-step="scope"/);
    assert.match(retailerHtml, /data-creation-step-state="completed" data-creation-step-id="sources"/);
    assert.match(retailerHtml, /data-scope-source="bonobo"/);
    assert.doesNotMatch(retailerHtml, /data-companion-scope-guide/);
    assert.match(retailerHtml, /data-discover-categories|data-scope-source="bonobo"/);
    assert.equal(creationStepState("scope", "industry"), "completed");
    assert.equal(creationStepState("scope", "scope"), "current");
    assert.equal(creationStepState("scope", "review"), "upcoming");
  });

  it("requires an explicit scope for every retailer and disables Continue until the step is valid", () => {
    const catalog = customerIntelligenceCatalog();
    assert.equal(
      creationContinueEnabled({
        catalog,
        step: "sources",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        analysisMethod: "automatic",
        sourceIds: [],
        scopes: [],
      }),
      false,
    );
    assert.equal(
      creationContinueEnabled({
        catalog,
        step: "sources",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        analysisMethod: "companion",
        sourceIds: ["breal", "cache-cache"],
        scopes: [],
      }),
      true,
    );
    assert.equal(
      creationContinueEnabled({
        catalog,
        step: "scope",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        analysisMethod: "companion",
        sourceIds: ["breal", "bonobo"],
        scopes: [
          { sourceId: "breal", mode: "categories", selectedCount: 1, wholeCatalogSupported: false },
          { sourceId: "bonobo", mode: "categories", selectedCount: 0, wholeCatalogSupported: false },
        ],
      }),
      false,
    );
    assert.equal(
      creationContinueEnabled({
        catalog,
        step: "scope",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        analysisMethod: "automatic",
        sourceIds: ["toscane"],
        scopes: [{ sourceId: "toscane", mode: "whole_catalog", selectedCount: 0, wholeCatalogSupported: true }],
      }),
      true,
    );
    assert.equal(
      creationContinueEnabled({
        catalog,
        step: "scope",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        analysisMethod: "companion",
        sourceIds: ["breal"],
        scopes: [{ sourceId: "breal", mode: "whole_catalog", selectedCount: 0, wholeCatalogSupported: false }],
      }),
      false,
    );
    const pending = creation(
      "scope",
      draft({
        analysisMethod: "companion",
        sourceIds: ["breal", "bonobo"],
        scopes: {
          breal: {
            mode: "categories",
            categories: [{ categoryKey: "robes", displayName: "Robes", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null }],
            selectedKeys: ["robes"],
            status: "ready",
          },
          bonobo: { mode: "categories", categories: [], selectedKeys: [], status: "idle" },
        },
      }),
    );
    assert.match(pending, /data-scope-source="breal"/);
    assert.match(pending, /data-scope-source="bonobo"/);
    assert.match(pending, /Robes/);
    assert.match(pending, /<button[^>]*disabled[^>]*>Continue<\/button>/);
    assert.doesNotMatch(pending, /Entire catalog/);
  });

  it("restores earlier steps on Back and returns Cancel to the originating destination", () => {
    assert.equal(previousCreationStep("scope"), "sources");
    assert.equal(previousCreationStep("sources"), "capability");
    assert.equal(previousCreationStep("capability"), "industry");
    assert.equal(previousCreationStep("industry"), null);
    const retained = draft({ analysisMethod: "automatic", sourceIds: ["toscane"] });
    const previous = previousCreationStep("scope");
    assert.equal(previous, "sources");
    assert.deepEqual(retained.sourceIds, ["toscane"]);
    assert.equal(retained.analysisMethod, "automatic");
    const fromNetwork = createLocation(null, {
      origin: "network",
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
      sourceId: "bonobo",
    });
    assert.deepEqual(creationReturnLocation(fromNetwork), networkLocation(false));
    assert.deepEqual(creationReturnLocation(createLocation(null)), { surface: "overview" });
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /previousCreationStep\(step\)/);
    assert.match(workspace, /creationReturnLocation\(location\)/);
  });

  it("summarizes the monitor and explains browser interaction for companion analysis", () => {
    const html = creation(
      "review",
      draft({
        analysisMethod: "companion",
        sourceIds: ["breal", "cache-cache"],
        scopes: {
          breal: {
            mode: "categories",
            categories: [{ categoryKey: "robes", displayName: "Robes", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null }],
            selectedKeys: ["robes"],
            status: "ready",
          },
          "cache-cache": {
            mode: "categories",
            categories: [{ categoryKey: "robes", displayName: "Robes femme", canonicalUrl: CACHE, parentCategoryKey: null, productFamilyCount: null }],
            selectedKeys: ["robes"],
            status: "ready",
          },
        },
      }),
    );
    assert.match(html, /data-review-name[\s\S]*Spring intelligence/);
    assert.match(html, /data-review-industry[\s\S]*Fashion &amp; Apparel|data-review-industry[\s\S]*Fashion & Apparel/);
    assert.match(html, /data-review-capability[\s\S]*Bestseller Intelligence/);
    assert.match(html, /data-review-method[\s\S]*Browser-assisted intelligence/);
    assert.match(html, /data-review-source="breal"[\s\S]*Robes/);
    assert.match(html, /data-review-source="cache-cache"[\s\S]*Robes femme/);
    assert.match(html, /data-companion-run-note/);
    assert.match(html, /Athena manages this analysis with Athena Browser Assistant/);
    assert.doesNotMatch(html, /variation threshold|weight|minimum|scoring rule/i);
  });

  it("keeps an existing monitor readable and refuses a new mixed-acquisition save", async () => {
    const catalog = customerIntelligenceCatalog();
    const mixed = existingMonitorCreationSelection({
      catalog,
      sourceIds: ["toscane", "bonobo"],
      capabilityId: "BESTSELLER_INTELLIGENCE",
      compatible: true,
    });
    assert.deepEqual(mixed.sourceIds, ["toscane", "bonobo"]);
    assert.equal(mixed.analysisMethod, "");
    assert.equal(mixed.classified, true);
    const saved = existingMonitorCreationSelection({
      catalog,
      sourceIds: ["toscane"],
      capabilityId: "BESTSELLER_INTELLIGENCE",
      compatible: true,
    });
    assert.deepEqual(saved.sourceIds, ["toscane"]);
    assert.equal(saved.analysisMethod, "automatic");
    const html = creation(
      "review",
      draft({
        id: "monitor-legacy",
        name: "Legacy mix",
        analysisMethod: "",
        sourceIds: ["toscane", "bonobo"],
        scopes: {
          toscane: { mode: "whole_catalog", categories: [], selectedKeys: [], status: "ready" },
          bonobo: {
            mode: "categories",
            categories: [{ categoryKey: "robes", displayName: "Robes", canonicalUrl: BONOBO, parentCategoryKey: null, productFamilyCount: null }],
            selectedKeys: ["robes"],
            status: "ready",
          },
        },
      }),
      true,
    );
    assert.match(html, /Toscane/);
    assert.match(html, /Bonobo/);
    assert.match(html, /data-legacy-mixed/);
    assert.match(html, /<button[^>]*disabled[^>]*>Save configuration<\/button>/);
    const guard = readFileSync(join(ROOT, "services/monitor/intelligenceCreation.ts"), "utf8");
    assert.match(guard, /MIXED_ACQUISITION/);
    let thrown: unknown;
    try {
      resolveCustomerMonitorConfiguration({
        configuration: {
          version: 1,
          name: "Mixed",
          industryId: "fashion-apparel",
          capabilityId: "BESTSELLER_INTELLIGENCE",
          sources: [
            { sourceId: "toscane", websiteUrl: "https://toscane-boutique.fr/", selection: { mode: "whole_catalog" } },
            {
              sourceId: "bonobo",
              websiteUrl: "https://bonoboplanet.com/",
              selection: { mode: "categories", categoryUrls: [BONOBO] },
            },
          ],
        },
        existing: null,
      });
    } catch (error) {
      thrown = error;
    }
    assert.equal(thrown instanceof MonitorOperationError, true);
    assert.equal(thrown instanceof MonitorOperationError && thrown.code, "MIXED_ACQUISITION");
  });

  it("keeps the guided creation copy complete in six languages", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const keys = [
      "analysisMethod",
      "methods.automatic.name",
      "methods.automatic.description",
      "methods.companion.name",
      "methods.companion.description",
      "selectedCount",
      "methodSwitchTitle",
      "methodSwitchBody",
      "methodSwitchRetailers",
      "methodSwitchConfirm",
      "methodSwitchStay",
      "companionRunNote",
      "coveragePromptTitle",
      "coveragePromptBody",
      "progressLabel",
      "stepState.completed",
      "stepState.current",
      "stepState.upcoming",
    ];
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const messages of dictionaries) {
      for (const path of keys) {
        const value = path.split(".").reduce<unknown>((current, key) => {
          return current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined;
        }, messages.monitor.intelligence);
        assert.equal(typeof value, "string", path);
        assert.ok((value as string).trim().length > 0, path);
      }
      titles.add(messages.monitor.intelligence.coveragePromptTitle);
      descriptions.add(messages.monitor.intelligence.methods.companion.description);
      const serialized = JSON.stringify({
        methods: messages.monitor.intelligence.methods,
        coveragePromptTitle: messages.monitor.intelligence.coveragePromptTitle,
        coveragePromptBody: messages.monitor.intelligence.coveragePromptBody,
        companionRunNote: messages.monitor.intelligence.companionRunNote,
      });
      assert.doesNotMatch(serialized, /scraper|adapter|variation threshold|weight/i);
    }
    assert.equal(titles.size, 6);
    assert.equal(descriptions.size, 6);
    assert.equal(en.monitor.intelligence.methods.automatic.description, "Athena performs the analysis automatically.");
    assert.equal(
      en.monitor.intelligence.methods.companion.description,
      "Analyze retailers using Athena Browser Assistant in your browser.",
    );
    assert.equal(en.monitor.intelligence.coveragePromptTitle, "Looking for another brand or market?");
    assert.equal(en.monitor.intelligence.coveragePromptBody, "Tell us what you would like Athena to cover.");
    assert.equal(en.monitor.intelligence.coverageRequest.submit, "Request intelligence coverage");
  });
});
