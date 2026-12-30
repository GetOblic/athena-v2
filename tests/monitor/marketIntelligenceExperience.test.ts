import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceNetworkPanel } from "../../components/monitor/IntelligenceNetworkPanel";
import { MonitorCreation } from "../../components/monitor/MonitorCreation";
import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import {
  capabilityPresentation,
  humanCategoryLabel,
  networkCoverageProjection,
  resolveContextualCreation,
  selectionMixesAcquisition,
  summarizeMarketIntelligence,
  type CustomerIntelligenceCatalog,
} from "../../lib/monitor/monitorDashboard";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { BESTSELLER_INTELLIGENCE_DESCRIPTION } from "../../services/monitor/intelligenceCapabilities";
import { deriveCapabilityAssociation } from "../../services/monitor/intelligenceCompatibility";
import {
  BESTSELLER_EXECUTION_DEFAULT_MINIMUM,
  resolveCustomerMonitorConfiguration,
} from "../../services/monitor/intelligenceCreation";
import { customerIntelligenceCatalog } from "../../services/monitor/intelligenceNetwork";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { createMonitorForOperator } from "../../services/monitor/monitorCustomerApi";
import {
  ORG_A,
  USER_A,
  createFoundation,
  mixedConfiguration,
  toscaneConfiguration,
} from "./helpers";

const ROOT = process.cwd();
const PANTS = "https://www.toscane-boutique.fr/fr/pantalons-c-42.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-7.htm";
const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const CACHE = "https://www.cache-cache.fr/robes-femme-sc_010800";

function leafPaths(value: unknown, prefix = ""): string[] {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.keys(value).flatMap((key) => {
    const next = prefix ? `${prefix}.${key}` : key;
    const child = (value as Record<string, unknown>)[key];
    if (child != null && typeof child === "object") return leafPaths(child, next);
    return [next];
  });
}

function guidedToscane(input?: { name?: string; categories?: boolean }) {
  return {
    version: 1,
    name: input?.name ?? "Spring intelligence",
    industryId: "fashion-apparel",
    capabilityId: "BESTSELLER_INTELLIGENCE",
    sources: [
      {
        sourceId: "toscane",
        websiteUrl: "https://toscane-boutique.fr/",
        selection: input?.categories
          ? { mode: "categories" as const, categoryUrls: [PANTS, ROBES] }
          : { mode: "whole_catalog" as const },
      },
    ],
  };
}

describe("market intelligence dashboard", () => {
  it("summarizes the latest execution of each monitor and renders cards", () => {
    const monitors = [
      {
        id: "m1",
        name: "Toscane",
        intelligence: { capabilityId: "BESTSELLER_INTELLIGENCE", compatible: true },
        configuration: { sources: [{ sourceId: "toscane", selection: { mode: "whole_catalog" as const } }] },
      },
      {
        id: "m2",
        name: "Bonobo",
        intelligence: { capabilityId: null, compatible: false },
        configuration: {
          sources: [
            {
              sourceId: "bonobo",
              selection: { mode: "categories" as const, categoryUrls: [BONOBO], categoryIds: ["robes-femme-sc_010800"] },
            },
          ],
        },
      },
    ];
    const jobs = [
      { id: "old", monitorId: "m1", status: "completed", createdAt: "2026-12-01T00:00:00.000Z", completedAt: "2026-12-01T01:00:00.000Z", progress: { familiesAnalyzed: 40 } },
      { id: "new", monitorId: "m1", status: "completed", createdAt: "2026-12-06T00:00:00.000Z", completedAt: "2026-12-06T01:00:00.000Z", progress: { familiesAnalyzed: 7 } },
      { id: "b", monitorId: "m2", status: "partial", createdAt: "2026-12-05T00:00:00.000Z", completedAt: null, progress: { familiesAnalyzed: 3 } },
    ];
    const metrics = summarizeMarketIntelligence({ monitors, jobs });
    assert.deepEqual(metrics, { configuredMonitors: 2, modelsAnalyzed: 10, distinctSources: 2 });
    assert.equal(
      capabilityPresentation({
        compatible: false,
        capabilityId: "BESTSELLER_INTELLIGENCE",
        labels: { BESTSELLER_INTELLIGENCE: "Bestseller Intelligence" },
        unclassified: "Existing configuration",
      }),
      "Existing configuration",
    );
    assert.equal(humanCategoryLabel(PANTS), "Pantalons");
    assert.equal(humanCategoryLabel(BONOBO), "Robes Femme");

    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics,
        cards: [
          {
            id: "m1",
            name: "Toscane",
            capability: "Bestseller Intelligence",
            retailers: "Toscane",
            scope: "Entire catalog",
            status: "Completed",
            lastAnalysis: "6 Dec 2026",
            modelsAnalyzed: 7,
          },
        ],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /Toscane/);
    assert.match(html, /Bestseller Intelligence/);
    assert.match(html, /Entire catalog/);
    assert.match(html, /View intelligence/);
    assert.match(html, /Run intelligence analysis/);
    assert.match(html, /Edit configuration/);
    assert.match(html, />7</);
    assert.doesNotMatch(html, />40</);
    assert.match(html, /data-metric="monitors"/);
    assert.match(html, /data-metric="opportunities"/);
    assert.match(html, /data-intelligence-network-section/);
    assert.match(html, /data-primary-action="view"/);
    assert.match(html, /xl:grid-cols-4/);
    assert.match(html, /min-\[1100px\]:grid-cols-2/);
    assert.doesNotMatch(html, /New Monitor/);
  });

  it("renders the consolidated score overview from supplied counts", () => {
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 4, modelsAnalyzed: 439, distinctSources: 4 },
        detectedOpportunities: 119,
        distribution: { exceptional: 20, strong: 27, emerging: 72 },
        overlappingFamilies: 0,
        cards: [
          {
            id: "breal",
            name: "Bréal denim",
            capability: "Bestseller Intelligence",
            retailers: "Bréal",
            scope: "Entire catalog",
            executionScope: "Jeans Femme",
            status: "Completed",
            statusCode: "completed",
            lastAnalysis: "2 Dec 2026",
            modelsAnalyzed: 80,
            detectedOpportunities: 17,
            scoreDistribution: { exceptional: 4, strong: 5, emerging: 8 },
            acquisition: "companion",
          },
        ],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /data-intelligence-overview/);
    assert.match(html, /data-score="5"/);
    assert.match(html, /data-score="4"/);
    assert.match(html, /data-score="3"/);
    assert.match(html, /data-score-segment="exceptional"/);
    assert.match(html, /#FF6600|#ff6600/);
    assert.match(html, /#EAB308|#eab308/);
    assert.match(html, /#94A3B8|#94a3b8/);
    assert.match(html, /Expand your Intelligence Network/);
    assert.match(html, /Configured monitors/);
    assert.match(html, />119</);
    assert.match(html, />439</);
    assert.match(html, /data-execution-scope="Jeans Femme"/);
    assert.match(html, /data-acquisition="companion"/);
    assert.match(html, /Browser-assisted intelligence/);
    assert.doesNotMatch(html, /New Monitor/);
    assert.doesNotMatch(html, /distinctVariation|colorPattern|variation threshold/i);
  });

  it("guides an empty dashboard toward the first monitor", () => {
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        metrics: { configuredMonitors: 0, modelsAnalyzed: 0, distinctSources: 0 },
        cards: [],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    assert.match(html, /data-monitor-empty/);
    assert.match(html, /Create your first Monitor/);
    assert.match(html, /New Monitor/);
    assert.equal(summarizeMarketIntelligence({ monitors: [], jobs: [] }).modelsAnalyzed, 0);
  });

  it("hides the model total until job data has resolved", () => {
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: en.monitor,
        loaded: true,
        modelsReady: false,
        metrics: { configuredMonitors: 6, modelsAnalyzed: 0, distinctSources: 4 },
        detectedOpportunities: 120,
        cards: [],
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
        onView: () => undefined,
        onRun: () => undefined,
        onEdit: () => undefined,
      }),
    );
    const models = html.slice(html.indexOf('data-metric="models"'), html.indexOf('data-metric="opportunities"'));
    assert.match(models, /—/);
    assert.doesNotMatch(models, />0</);
    assert.match(html, />6</);
    assert.match(html, />120</);
    assert.match(html, />4</);
  });
});

describe("guided monitor creation", () => {
  it("renders supported sources and keeps the analytical criterion off the customer form", () => {
    const catalog = customerIntelligenceCatalog();
    const html = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: "sources",
        draft: {
          id: null,
          name: "",
          industryId: "fashion-apparel",
          capabilityId: "BESTSELLER_INTELLIGENCE",
          classified: true,
          analysisMethod: "automatic",
          sourceIds: ["toscane"],
          scopes: {},
        },
        mixed: false,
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
    assert.match(html, /Toscane/);
    assert.doesNotMatch(html, /data-source-id="bonobo"|data-source-id="breal"|data-source-id="cache-cache"/);
    assert.match(html, /https:\/\/toscane-boutique\.fr\//);
    assert.match(html, /Automatic intelligence/);
    assert.match(html, /Athena performs the analysis automatically/);
    assert.match(html, /Browser-assisted intelligence/);
    assert.equal(selectionMixesAcquisition([
      { interactionId: "autonomous" },
      { interactionId: "browser_companion" },
    ]), true);
    assert.match(html, /Looking for another brand or market\?/);
    assert.match(html, /Tell us what you would like Athena to cover/);
    assert.match(html, /Request intelligence coverage/);
    assert.match(html, />Cancel</);
    assert.doesNotMatch(html, /data-new-monitor/);
    assert.doesNotMatch(html, /type="url"|Website URL|variation threshold|\bminimum\b/i);
    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    const assistant = readFileSync(join(ROOT, "components/monitor/useBrowserAssistant.ts"), "utf8");
    assert.match(workspace, /\/api\/monitor\/companion\/categories/);
    assert.match(assistant, /\/api\/monitor\/companion\/credentials/);
    assert.doesNotMatch(workspace, /minimum:\s*4|bestsellerScoreContract|draft\.minimum/);
    assert.equal(workspace.includes("criterion:"), false);
  });

  it("shows the intelligence network and the coverage request form", () => {
    const catalog = customerIntelligenceCatalog();
    const network = renderToStaticMarkup(
      createElement(IntelligenceNetworkPanel, {
        copy: en.monitor,
        catalog,
        showRequest: false,
        onRequestSource: () => undefined,
        onClose: () => undefined,
        onCreateCapability: () => undefined,
        onCreateSource: () => undefined,
      }),
    );
    const hero = network.indexOf("data-network-hero");
    const metrics = network.indexOf("data-network-metrics");
    const industry = network.indexOf("data-industry-coverage");
    const capability = network.indexOf("data-capability-showcase");
    const sources = network.indexOf("data-network-sources");
    const expansion = network.indexOf("data-coverage-expansion");
    assert.ok(hero >= 0 && hero < metrics && metrics < industry && industry < capability && capability < sources && sources < expansion);
    assert.match(network, /An intelligence network built around your market/);
    assert.match(network, /Purpose-built intelligence capabilities\. Dedicated market coverage\. Continuously expanding opportunities\./);
    assert.match(network, /data-network-visualization/);
    assert.match(network, /data-network-hub="athena"/);
    assert.equal((network.match(/data-network-node=/g) ?? []).length, catalog.sources.length);
    assert.equal((network.match(/data-network-link=/g) ?? []).length, catalog.sources.length);
    assert.match(network, /data-network-metric="industries"[\s\S]*?<p[^>]*>1<\/p>/);
    assert.match(network, /data-network-metric="sources"[\s\S]*?<p[^>]*>11<\/p>/);
    assert.match(network, /data-network-metric="capabilities"[\s\S]*?<p[^>]*>1<\/p>/);
    assert.match(network, /Fashion &amp; Apparel|Fashion & Apparel/);
    assert.match(network, /data-industry-card="fashion-apparel"/);
    assert.match(network, /data-industry-sources="11"/);
    assert.match(network, /data-industry-capabilities="1"/);
    assert.match(network, /data-capability-card="BESTSELLER_INTELLIGENCE"/);
    assert.match(network, /Create a Bestseller Monitor/);
    assert.match(network, /Exceptional signal/);
    assert.match(network, /Strong signal/);
    assert.match(network, /Emerging signal/);
    assert.match(network, /Athena Bestseller Score/);
    assert.match(network, /#FF6600|#ff6600/);
    assert.match(network, /#EAB308|#eab308/);
    assert.match(network, /#94A3B8|#94a3b8/);
    assert.equal((network.match(/data-network-source=/g) ?? []).length, catalog.sources.length);
    assert.equal((network.match(/data-create-source=/g) ?? []).length, catalog.sources.length);
    assert.match(network, /https:\/\/toscane-boutique\.fr\//);
    assert.match(network, /Automatic analysis/);
    assert.match(network, /Browser-assisted intelligence/);
    assert.match(network, /Your market\. Your intelligence\./);
    assert.match(network, /GetOblic can assess additional brands, competitors and markets/);
    assert.match(network, /does not activate coverage/);
    assert.match(network, /Request intelligence coverage/);
    assert.match(network, /grid-cols-1/);
    assert.match(network, /md:grid-cols-2/);
    assert.match(network, /min-\[720px\]:grid-cols-3/);
    assert.match(network, /repeat\(auto-fit, minmax\(min\(100%, 18rem\), 1fr\)\)/);
    assert.doesNotMatch(network, /data-network-close|>Close</);
    assert.doesNotMatch(network, /zara|arbitrary website|coming soon|methodology/i);
    assert.doesNotMatch(network, /Emerging Trend Intelligence|Pricing Intelligence|Assortment Intelligence|Market Gap Intelligence|Product Lifecycle Intelligence/);
    assert.doesNotMatch(network, /Automotive|Furniture/);
    assert.doesNotMatch(network, /Preview|data-coverage-request/);
    assert.doesNotMatch(readFileSync(join(ROOT, "components/monitor/IntelligenceNetworkPanel.tsx"), "utf8"), /toscane|breal|bonobo|cache-cache/i);
    const focused = renderToStaticMarkup(
      createElement(IntelligenceNetworkPanel, {
        copy: en.monitor,
        catalog: { ...catalog, sources: catalog.sources.filter((source) => source.id === "bonobo") },
        showRequest: false,
        onRequestSource: () => undefined,
        onClose: () => undefined,
        onCreateCapability: () => undefined,
        onCreateSource: () => undefined,
      }),
    );
    assert.equal((focused.match(/data-network-source=/g) ?? []).length, 1);
    assert.match(focused, /data-network-node="bonobo"/);
    assert.match(focused, /data-network-metric="sources"[\s\S]*?<p[^>]*>1<\/p>/);
    assert.doesNotMatch(focused, /data-network-source="toscane"|data-network-node="toscane"/);
    const panel = renderToStaticMarkup(
      createElement(IntelligenceNetworkPanel, {
        copy: en.monitor,
        catalog,
        showRequest: false,
        presentation: "panel",
        onRequestSource: () => undefined,
        onClose: () => undefined,
        onCreateCapability: () => undefined,
        onCreateSource: () => undefined,
      }),
    );
    assert.match(panel, /data-network-close/);
    assert.match(panel, />Close</);
    const request = renderToStaticMarkup(
      createElement(IntelligenceNetworkPanel, {
        copy: en.monitor,
        catalog,
        showRequest: true,
        onRequestSource: () => undefined,
        onClose: () => undefined,
        onBackToNetwork: () => undefined,
        onCreateCapability: () => undefined,
        onCreateSource: () => undefined,
      }),
    );
    assert.match(request, /data-coverage-request/);
    assert.match(request, /Expand your intelligence coverage/);
    assert.match(request, /Company or brand/);
    assert.match(request, /Website URL/);
    assert.doesNotMatch(request, /Preview|not submitted or saved|data-source-request-preview/);
    assert.match(request, /Your market\. Your intelligence\./);
  });

  it("prefills contextual creation and keeps market scope explicit", () => {
    const catalog = customerIntelligenceCatalog();
    assert.deepEqual(networkCoverageProjection(catalog).metrics, {
      industries: 1,
      sources: 11,
      capabilities: 1,
    });
    const hidden = {
      ...catalog,
      industries: [...catalog.industries, { id: "automotive", displayName: "Automotive" }],
      capabilities: [
        ...catalog.capabilities,
        {
          ...catalog.capabilities[0]!,
          id: "PRICING_INTELLIGENCE",
          displayName: "Pricing Intelligence",
          description: "Do not show",
          industryIds: ["automotive"],
          compatibleSourceIds: [],
          availability: "unavailable" as "available",
        },
      ],
    } as CustomerIntelligenceCatalog;
    assert.deepEqual(networkCoverageProjection(hidden).metrics, {
      industries: 1,
      sources: 11,
      capabilities: 1,
    });
    const fromCapability = resolveContextualCreation(catalog, {
      industryId: "fashion-apparel",
      capabilityId: "BESTSELLER_INTELLIGENCE",
    });
    assert.equal(fromCapability.step, "sources");
    assert.equal(fromCapability.industryId, "fashion-apparel");
    assert.equal(fromCapability.capabilityId, "BESTSELLER_INTELLIGENCE");
    assert.equal(fromCapability.analysisMethod, "");
    assert.deepEqual(fromCapability.sourceIds, []);
    const fromSource = resolveContextualCreation(catalog, {
      sourceId: "toscane",
    });
    assert.equal(fromSource.step, "scope");
    assert.deepEqual(fromSource.sourceIds, ["toscane"]);
    assert.equal(fromSource.analysisMethod, "automatic");
    assert.equal(fromSource.capabilityId, "BESTSELLER_INTELLIGENCE");
    const rejected = resolveContextualCreation(catalog, {
      industryId: "automotive",
      capabilityId: "EMERGING_TREND_INTELLIGENCE",
      sourceId: "zara",
    });
    assert.equal(rejected.industryId, "fashion-apparel");
    assert.equal(rejected.capabilityId, "BESTSELLER_INTELLIGENCE");
    assert.deepEqual(rejected.sourceIds, []);
    assert.equal(rejected.analysisMethod, "");
    assert.equal(rejected.step, "sources");
    const scope = renderToStaticMarkup(
      createElement(MonitorCreation, {
        copy: en.monitor,
        locale: "en",
        catalog,
        step: fromSource.step,
        draft: {
          id: null,
          name: "",
          industryId: fromSource.industryId,
          capabilityId: fromSource.capabilityId,
          classified: true,
          analysisMethod: fromSource.analysisMethod,
          sourceIds: [...fromSource.sourceIds],
          scopes: {
            toscane: { mode: "categories", categories: [], selectedKeys: [], status: "idle" },
          },
        },
        mixed: false,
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
    assert.match(scope, /data-creation-step="scope"/);
    assert.match(scope, />Continue</);
    assert.match(scope, />Back</);
    assert.match(scope, />Cancel</);
    assert.match(scope, /Toscane/);
    assert.match(scope, /Selected categories/);
    assert.match(scope, /Entire catalog/);
    assert.doesNotMatch(scope, /Activate monitor/);
    assert.doesNotMatch(scope, /data-new-monitor/);
  });

  it("applies the server default, rejects unsupported choices, and preserves custom criteria", async () => {
    assert.equal(BESTSELLER_EXECUTION_DEFAULT_MINIMUM, 4);
    const payload = guidedToscane();
    assert.equal("criterion" in payload, false);
    assert.equal(JSON.stringify(payload).includes("minimum"), false);
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const created = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: payload,
    });
    assert.equal(created.configuration.criterion.minimum, 4);
    assert.equal(created.configuration.criterion.id, "distinctColorPatternCount");
    assert.equal(created.configuration.objective, BESTSELLER_INTELLIGENCE_DESCRIPTION);
    assert.equal(deriveCapabilityAssociation(created.configuration)?.capabilityId, "BESTSELLER_INTELLIGENCE");

    const categorized = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: guidedToscane({ name: "Categories", categories: true }),
    });
    const selection = categorized.configuration.sources[0]?.selection;
    assert.equal(selection?.mode, "categories");
    if (selection?.mode === "categories") {
      assert.deepEqual(selection.categoryUrls, [PANTS, ROBES]);
      assert.deepEqual(selection.categoryIds, [categoryKeyFromUrl(PANTS), categoryKeyFromUrl(ROBES)]);
    }

    const browsers = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Companion retailers",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        sources: [
          {
            sourceId: "bonobo",
            websiteUrl: "https://bonoboplanet.com/",
            selection: { mode: "categories", categoryUrls: [BONOBO] },
          },
          {
            sourceId: "cache-cache",
            websiteUrl: "https://cache-cache.fr/",
            selection: { mode: "categories", categoryUrls: [CACHE] },
          },
        ],
      },
    });
    assert.deepEqual(
      browsers.configuration.sources.map((source) => source.sourceId),
      ["bonobo", "cache-cache"],
    );

    await assert.rejects(
      () =>
        service.createMonitor({
          organizationId: ORG_A,
          userId: USER_A,
          configuration: { ...guidedToscane(), capabilityId: "EMERGING_TREND_INTELLIGENCE" },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNAVAILABLE_CAPABILITY",
    );
    await assert.rejects(
      () =>
        service.createMonitor({
          organizationId: ORG_A,
          userId: USER_A,
          configuration: {
            ...guidedToscane(),
            sources: [{ sourceId: "zara", websiteUrl: "https://www.zara.com/", selection: { mode: "whole_catalog" } }],
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SOURCE",
    );
    await assert.rejects(
      () =>
        service.createMonitor({
          organizationId: ORG_A,
          userId: USER_A,
          configuration: {
            ...guidedToscane(),
            sources: [
              {
                sourceId: "toscane",
                websiteUrl: "https://www.zara.com/",
                selection: { mode: "whole_catalog" },
              },
            ],
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_CONFIGURATION",
    );
    await assert.rejects(
      () =>
        service.createMonitor({
          organizationId: ORG_A,
          userId: USER_A,
          configuration: {
            ...guidedToscane(),
            sources: [
              ...guidedToscane().sources,
              {
                sourceId: "bonobo",
                websiteUrl: "https://bonoboplanet.com/",
                selection: { mode: "categories", categoryUrls: [BONOBO] },
              },
            ],
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "MIXED_ACQUISITION",
    );
    await assert.rejects(
      () =>
        service.createMonitor({
          organizationId: ORG_A,
          userId: USER_A,
          configuration: {
            version: 1,
            name: "Whole browser catalog",
            industryId: "fashion-apparel",
            capabilityId: "BESTSELLER_INTELLIGENCE",
            sources: [
              {
                sourceId: "breal",
                websiteUrl: "https://breal.net/",
                selection: { mode: "whole_catalog" },
              },
            ],
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "BROWSER_SCOPE_REQUIRED",
    );

    const custom = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration({ name: "Custom", minimum: 2, objective: "Keep this custom objective." }),
    });
    const queued = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: custom.id });
    const renamed = await service.updateMonitor({
      organizationId: ORG_A,
      monitorId: custom.id,
      configuration: {
        version: 1,
        name: "Renamed",
        industryId: "fashion-apparel",
        capabilityId: "BESTSELLER_INTELLIGENCE",
        sources: custom.configuration.sources,
      },
    });
    assert.equal(renamed.configuration.criterion.minimum, 2);
    assert.equal(renamed.configuration.objective, "Keep this custom objective.");
    assert.equal(renamed.name, "Renamed");
    const job = await service.getMonitorJob(ORG_A, queued.id);
    assert.equal(job.configurationSnapshot.criterion.minimum, 2);
    assert.equal(job.configurationSnapshot.name, "Custom");

    const legacy = await service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        ...toscaneConfiguration({ name: "Legacy signal" }),
        criterion: { id: "legacySignal", operator: "gte", minimum: 9 },
      },
    }).catch(() => null);
    assert.equal(legacy, null);
    const { store, service: direct } = createFoundation({ plans: { [ORG_A]: "full" } });
    const legacyId = "44444444-4444-4444-8444-444444444444";
    await store.insertMonitor({
      id: legacyId,
      organizationId: ORG_A,
      name: "Legacy signal",
      configurationVersion: 1,
      configuration: {
        ...toscaneConfiguration({ name: "Legacy signal" }),
        criterion: { id: "legacySignal", operator: "gte", minimum: 9 },
      },
      lastSuccessfulJobId: null,
      lastSuccessfulAt: null,
      createdBy: null,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    const preserved = await direct.updateMonitor({
      organizationId: ORG_A,
      monitorId: legacyId,
      configuration: {
        version: 1,
        name: "Legacy renamed",
        sources: toscaneConfiguration().sources,
      },
    });
    assert.equal(preserved.configuration.criterion.id, "legacySignal");
    assert.equal(preserved.configuration.criterion.minimum, 9);
    assert.equal(deriveCapabilityAssociation(preserved.configuration), null);
    const legacyStillSaves = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: mixedConfiguration(),
    });
    assert.equal(legacyStillSaves.configuration.sources.length, 2);

    const catalog = customerIntelligenceCatalog();
    const serialized = JSON.stringify(catalog);
    assert.equal(serialized.includes("BESTSELLER_SCORE"), false);
    assert.equal(serialized.includes("methodologyVersion"), false);
    assert.equal(serialized.includes("Exceptional signal"), false);
    assert.equal(serialized.includes("minimum"), false);
    assert.equal(catalog.sourceRequest.submissionAvailable, false);
    assert.equal(catalog.sourceRequest.acceptsArbitraryWebsiteMonitoring, false);
    assert.equal(catalog.capabilities.length, 1);

    const free = createFoundation({ plans: { [ORG_A]: "free" } });
    await assert.rejects(
      () => createMonitorForOperator(free.service, { configuration: guidedToscane() }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    const full = createFoundation({ plans: { [ORG_A]: "full" } });
    const entitled = await createMonitorForOperator(full.service, { configuration: guidedToscane({ name: "Entitled" }) });
    assert.equal("criterion" in entitled.monitor.configuration, false);
    assert.equal(
      (await full.service.getMonitor(ORG_A, entitled.monitor.id)).configuration.criterion.minimum,
      4,
    );
    assert.equal(entitled.monitor.intelligence.compatible, true);
    const resolved = resolveCustomerMonitorConfiguration({
      configuration: guidedToscane({ name: "Direct" }),
      existing: null,
    });
    assert.equal(resolved.criterion.minimum, BESTSELLER_EXECUTION_DEFAULT_MINIMUM);
  });
});

describe("market intelligence languages", () => {
  it("keeps the new customer copy complete in six languages", () => {
    const dictionaries = [en, fr, es, itMessages, de, pt];
    const canonical = leafPaths(en.monitor.intelligence);
    assert.ok(canonical.length > 20);
    const bodies = new Set<string>();
    for (const messages of dictionaries) {
      assert.deepEqual(leafPaths(messages.monitor.intelligence), canonical);
      bodies.add(messages.monitor.intelligence.networkBody);
      const serialized = JSON.stringify(messages.monitor.intelligence);
      assert.doesNotMatch(serialized, /scraper|adapter|parser|variation threshold|access blocked|check website/i);
      for (const path of canonical) {
        const value = path.split(".").reduce<unknown>((current, key) => {
          return current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined;
        }, messages.monitor.intelligence);
        assert.equal(typeof value, "string");
        assert.ok((value as string).trim().length > 0, path);
      }
    }
    assert.equal(bodies.size, 6);
    assert.equal(
      en.monitor.intelligence.networkBody,
      "Athena's intelligence network is continuously expanding. Explore available sources or request additional coverage for your market.",
    );
    assert.equal(
      en.monitor.intelligence.requestBody,
      "Your market is unique. Tell us which brands, competitors or markets you would like Athena to cover.",
    );
    assert.equal(en.monitor.intelligence.capabilities.BESTSELLER_INTELLIGENCE.description, BESTSELLER_INTELLIGENCE_DESCRIPTION);
    assert.equal(en.monitor.intelligence.capabilities.BESTSELLER_INTELLIGENCE.create, "Create a Bestseller Monitor");
    assert.equal(en.monitor.intelligence.showcase.heroTitle, "An intelligence network built around your market.");
    assert.equal(new Set(dictionaries.map((messages) => messages.monitor.intelligence.showcase.heroTitle)).size, 6);
    assert.equal(new Set(dictionaries.map((messages) => messages.monitor.intelligence.showcase.expansionTitle)).size, 6);
    assert.equal(en.monitor.title, "Market Intelligence");
    assert.equal(
      en.monitor.subtitle,
      "Understand what retailers offer, identify commercially interesting products and follow changes in their ranges, prices and availability.",
    );
    assert.notEqual(fr.monitor.title, en.monitor.title);
    assert.deepEqual(
      [en.nav.monitor, fr.nav.monitor, es.nav.monitor, itMessages.nav.monitor, de.nav.monitor, pt.nav.monitor],
      ["Monitor", "Veille", "Monitorización", "Monitoraggio", "Monitoring", "Monitorização"],
    );
  });
});
