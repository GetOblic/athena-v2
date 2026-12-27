/**
 * Market Intelligence foundation.
 * Catalogs, the private score contract, and existing configuration compatibility.
 * These tests do not fetch a website and do not rewrite stored criteria.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { configurationAcquisitionMode } from "../../services/monitor/monitorAcquisition";
import { parseMonitorConfiguration } from "../../services/monitor/monitorConfig";
import { matchMonitorCriterion } from "../../services/monitor/monitorCriterion";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { MONITOR_SOURCES } from "../../services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import {
  BESTSELLER_SCORE_CONTRACT,
  bestsellerScoreForDistinctColorPatternCount,
} from "../../services/monitor/bestsellerScoreContract";
import {
  BESTSELLER_INTELLIGENCE_DESCRIPTION,
  BESTSELLER_INTELLIGENCE_ID,
  FUTURE_INTELLIGENCE_CAPABILITIES,
  assertExecutableCapability,
  listExecutableCapabilities,
  listIntelligenceCapabilityRegistry,
} from "../../services/monitor/intelligenceCapabilities";
import {
  deriveCapabilityAssociation,
  HISTORICAL_SCORE_COMPATIBILITY_RULE,
  presentExistingMonitorIntelligence,
} from "../../services/monitor/intelligenceCompatibility";
import { FASHION_AND_APPAREL_INDUSTRY_ID } from "../../services/monitor/intelligenceIndustries";
import {
  getIntelligenceSource,
  listIntelligenceSources,
  marketIntelligenceWorkspaceContract,
  resolveIntelligenceSourceByWebsite,
  selectIntelligenceSource,
} from "../../services/monitor/intelligenceNetwork";
import { mixedConfiguration, toscaneConfiguration } from "./helpers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const PRIVATE_PUBLIC_KEYS = new Set([
  "adapter",
  "adapterId",
  "platform",
  "extractionConfig",
  "registrableDomain",
  "productionAccess",
  "blockedReason",
  "acquisitionMode",
  "minimum",
  "threshold",
  "formula",
  "weights",
  "parser",
  "parserVersion",
  "distinctColorPatternCount",
  "distinctVariationCount",
  "criterion",
  "score",
]);

function assertCustomerFacing(value: unknown, location = "catalog"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertCustomerFacing(item, `${location}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") {
    if (typeof value === "string") {
      assert.doesNotMatch(
        value,
        /solusquare|sfra|distinct color|exceptional signal|strong signal|emerging signal|threshold/i,
        location,
      );
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    assert.equal(PRIVATE_PUBLIC_KEYS.has(key), false, `${location}.${key}`);
    assertCustomerFacing(child, `${location}.${key}`);
  }
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") return [];
      return sourceFiles(fullPath);
    }
    return /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) ? [fullPath] : [];
  });
}

describe("intelligence network", () => {
  it("lists the four authoritative fashion sources and no other websites", () => {
    const sources = listIntelligenceSources();
    assert.deepEqual(
      sources.map((source) => source.id),
      MONITOR_SOURCES.map((source) => source.id),
    );
    assert.deepEqual(
      sources.map((source) => source.displayName),
      ["Toscane", "Armand Thiery", "Pamela Scott", "Carraig Donn", "McElhinneys", "iClothing", "Dunnes Stores", "Marks & Spencer", "Bréal", "Bonobo", "Cache Cache"],
    );
    for (const registered of MONITOR_SOURCES) {
      const listed = getIntelligenceSource(registered.id);
      const identity = normalizeSupportedWebsite(`https://${registered.registrableDomain}/`);
      assert.equal(listed?.industryId, FASHION_AND_APPAREL_INDUSTRY_ID);
      assert.equal(listed?.industryName, "Fashion & Apparel");
      assert.equal(listed?.canonicalWebsite, identity.canonicalUrl);
      assert.equal(listed?.availability, "available");
      assert.deepEqual(listed?.supportedCapabilityIds, [BESTSELLER_INTELLIGENCE_ID]);
      assert.equal(
        listed?.requiredCustomerAcquisitionInteraction.id,
        registered.acquisitionMode === "SERVER" ? "autonomous" : "browser_companion",
      );
      assert.equal("adapter" in listed!, false);
      assert.equal("acquisitionMode" in listed!, false);
    }
    assert.equal(sources[0]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[1]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[2]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[3]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[4]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[5]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[6]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[7]?.requiredCustomerAcquisitionInteraction.customerActionRequired, false);
    assert.equal(sources[8]?.requiredCustomerAcquisitionInteraction.customerActionRequired, true);
  });

  it("rejects websites outside the authoritative registry", () => {
    for (const website of [
      "https://www.zara.com/",
      "https://example.com/",
      "https://shop.toscane-boutique.fr/",
      "https://www.breal.net/on/demandware.store/Sites-BRL_FR_SFRA-Site/fr_FR/Home-Show",
      "http://www.toscane-boutique.fr/",
    ]) {
      assert.throws(
        () => resolveIntelligenceSourceByWebsite(website),
        (error: unknown) => {
          assert.ok(error instanceof MonitorOperationError);
          assert.equal(error.code, "UNSUPPORTED_SOURCE");
          assert.doesNotMatch(error.message, /adapter|sfra|solusquare/i);
          return true;
        },
      );
    }
    assert.equal(resolveIntelligenceSourceByWebsite("https://www.bonoboplanet.com/").id, "bonobo");
    assert.equal(resolveIntelligenceSourceByWebsite("https://cache-cache.fr/").id, "cache-cache");
    assert.throws(
      () => selectIntelligenceSource({
        industryId: FASHION_AND_APPAREL_INDUSTRY_ID,
        capabilityId: BESTSELLER_INTELLIGENCE_ID,
        sourceId: "zara",
      }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SOURCE",
    );
  });
});

describe("intelligence capabilities", () => {
  it("publishes Bestseller Intelligence for Fashion & Apparel and the four sources", () => {
    const [capability] = listExecutableCapabilities();
    assert.equal(listExecutableCapabilities().length, 1);
    assert.equal(capability?.id, BESTSELLER_INTELLIGENCE_ID);
    assert.equal(capability?.displayName, "Bestseller Intelligence");
    assert.equal(capability?.description, BESTSELLER_INTELLIGENCE_DESCRIPTION);
    assert.deepEqual(capability?.industryIds, [FASHION_AND_APPAREL_INDUSTRY_ID]);
    assert.deepEqual(
      capability?.compatibleSourceIds,
      MONITOR_SOURCES.map((source) => source.id),
    );
    assert.equal(capability?.scoreType, "BESTSELLER_SCORE");
    assert.equal(capability?.methodologyVersion, 1);
    assert.equal(capability?.availability, "available");
    for (const source of listIntelligenceSources()) {
      const selected = selectIntelligenceSource({
        industryId: source.industryId,
        capabilityId: BESTSELLER_INTELLIGENCE_ID,
        sourceId: source.id,
      });
      assert.equal(selected.capability.id, BESTSELLER_INTELLIGENCE_ID);
      assert.equal(selected.source.id, source.id);
    }
  });

  it("keeps future capabilities in the server registry and out of executable options", () => {
    const registry = listIntelligenceCapabilityRegistry();
    assert.equal(registry.length, 1 + FUTURE_INTELLIGENCE_CAPABILITIES.length);
    const contract = marketIntelligenceWorkspaceContract();
    assert.deepEqual(
      contract.capabilities.map((capability) => capability.id),
      [BESTSELLER_INTELLIGENCE_ID],
    );
    for (const future of FUTURE_INTELLIGENCE_CAPABILITIES) {
      const stored = registry.find((capability) => capability.id === future.id);
      assert.equal(stored?.displayName, future.displayName);
      assert.equal(stored?.availability, "unavailable");
      assert.deepEqual(stored?.compatibleSourceIds, []);
      assert.equal(stored?.scoreType, null);
      assert.equal(
        contract.capabilities.some((capability) => capability.id === future.id),
        false,
      );
      assert.throws(
        () => assertExecutableCapability(future.id),
        (error: unknown) => error instanceof MonitorOperationError && error.code === "UNAVAILABLE_CAPABILITY",
      );
      assert.throws(
        () => selectIntelligenceSource({
          industryId: FASHION_AND_APPAREL_INDUSTRY_ID,
          capabilityId: future.id,
          sourceId: "toscane",
        }),
        (error: unknown) => error instanceof MonitorOperationError && error.code === "UNAVAILABLE_CAPABILITY",
      );
    }
  });
});

describe("bestseller score contract", () => {
  it("defines methodology version 1 without applying it to historical threshold matches", () => {
    assert.equal(BESTSELLER_SCORE_CONTRACT.scoreType, "BESTSELLER_SCORE");
    assert.equal(BESTSELLER_SCORE_CONTRACT.methodologyVersion, 1);
    assert.equal(BESTSELLER_SCORE_CONTRACT.scale, 5);
    assert.equal(BESTSELLER_SCORE_CONTRACT.sizesIncluded, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.lengthsIncluded, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.countEachVariationOnce, true);
    assert.equal(BESTSELLER_SCORE_CONTRACT.compositeScore, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.preserveRawObservations, true);
    assert.equal(BESTSELLER_SCORE_CONTRACT.appliedToCustomerResults, true);
    assert.equal(BESTSELLER_SCORE_CONTRACT.appliedToHistoricalThresholdMatches, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.representsVerifiedSalesVolume, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.representsStatisticalConfidence, false);

    assert.deepEqual(bestsellerScoreForDistinctColorPatternCount(4), {
      scoreType: "BESTSELLER_SCORE",
      methodologyVersion: 1,
      score: 5,
      scale: 5,
      label: "Exceptional signal",
      representsVerifiedSalesVolume: false,
      representsStatisticalConfidence: false,
    });
    assert.equal(bestsellerScoreForDistinctColorPatternCount(6)?.score, 5);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(3)?.label, "Strong signal");
    assert.equal(bestsellerScoreForDistinctColorPatternCount(2)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(0), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1.5), null);
  });
});

describe("existing configuration compatibility", () => {
  it("derives Bestseller Intelligence without rewriting the stored criterion or rescoring history", () => {
    const parsed = parseMonitorConfiguration(toscaneConfiguration({ minimum: 2 }));
    const before = structuredClone(parsed);
    const association = deriveCapabilityAssociation(parsed);
    assert.deepEqual(parsed, before);
    assert.equal(parsed.criterion.minimum, 2);
    assert.equal(association?.capabilityId, BESTSELLER_INTELLIGENCE_ID);
    assert.equal(association?.scoreApplied, false);
    assert.equal(association?.historicalComparisonSemantics, "threshold_match");
    assert.equal(HISTORICAL_SCORE_COMPATIBILITY_RULE.reinterpretThresholdMatchAsVersionedScore, false);
    assert.equal(HISTORICAL_SCORE_COMPATIBILITY_RULE.rewriteStoredCriterion, false);
    assert.equal(HISTORICAL_SCORE_COMPATIBILITY_RULE.persistenceMigration, false);
    assert.equal(matchMonitorCriterion(parsed.criterion, 2), true);
    assert.equal(matchMonitorCriterion(parsed.criterion, 1), false);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(2)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);

    const presented = presentExistingMonitorIntelligence(parsed);
    assert.equal(presented.scored, false);
    assert.equal(presented.historicalCriterionPreserved, true);
    assert.equal(presented.sources[0]?.id, "toscane");
    assert.equal("criterion" in presented, false);
    assert.equal(deriveCapabilityAssociation({
      ...parsed,
      criterion: { id: "otherCriterion", operator: "gte", minimum: 2 },
    }), null);
    assert.equal(deriveCapabilityAssociation({
      ...parsed,
      sources: [{ ...parsed.sources[0]!, sourceId: "unregistered" }],
    }), null);
    assert.equal(
      deriveCapabilityAssociation(parseMonitorConfiguration(mixedConfiguration()))?.capabilityId,
      BESTSELLER_INTELLIGENCE_ID,
    );
  });

  it("preserves server and browser companion acquisition modes", () => {
    assert.deepEqual(
      MONITOR_SOURCES.map((source) => ({
        id: source.id,
        acquisitionMode: source.acquisitionMode,
        productionAccess: source.productionAccess,
        adapter: source.adapter,
      })),
      [
        { id: "toscane", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "solusquare" },
        { id: "armand-thiery", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "solusquare" },
        { id: "pamela-scott", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "shopify" },
        { id: "carraig-donn", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "shopify" },
        { id: "mcelhinneys", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "shopify" },
        { id: "iclothing", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "shopify" },
        { id: "dunnes-stores", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "vtex" },
        { id: "marks-and-spencer", acquisitionMode: "SERVER", productionAccess: "feasible", adapter: "mands-ssr" },
        { id: "breal", acquisitionMode: "BROWSER_COMPANION", productionAccess: "blocked", adapter: "sfra" },
        { id: "bonobo", acquisitionMode: "BROWSER_COMPANION", productionAccess: "blocked", adapter: "sfra" },
        { id: "cache-cache", acquisitionMode: "BROWSER_COMPANION", productionAccess: "blocked", adapter: "sfra" },
      ],
    );
    assert.equal(configurationAcquisitionMode(parseMonitorConfiguration(toscaneConfiguration())), "SERVER");
    assert.equal(configurationAcquisitionMode(parseMonitorConfiguration(mixedConfiguration())), "MIXED");
    assert.equal(
      configurationAcquisitionMode(parseMonitorConfiguration({
        ...toscaneConfiguration(),
        sources: [{
          sourceId: "bonobo",
          websiteUrl: "https://www.bonoboplanet.com/",
          selection: { mode: "whole_catalog" },
        }],
      })),
      "BROWSER_COMPANION",
    );
  });
});

describe("market intelligence workspace contract", () => {
  it("prepares guided creation without treating an unsupported website as a source", () => {
    const contract = marketIntelligenceWorkspaceContract();
    assert.equal(contract.navigationKey, "monitor");
    assert.equal(contract.workspaceName, "Market Intelligence");
    assert.equal(
      contract.positioning,
      "Proprietary competitive intelligence that transforms market activity into actionable business opportunities.",
    );
    assert.deepEqual(contract.creationSteps, ["industry", "capability", "source", "category"]);
    assert.deepEqual(contract.industries, [{ id: "fashion-apparel", displayName: "Fashion & Apparel" }]);
    assert.deepEqual(contract.categorySelection.modes, ["whole_catalog", "categories"]);
    assert.equal(contract.categorySelection.usesDiscoveredCategories, true);
    assert.equal(contract.sourceRequest.kind, "request_new_intelligence_source");
    assert.equal(contract.sourceRequest.acceptsArbitraryWebsiteMonitoring, false);
    assert.equal(contract.existingConfigurations.readableWithoutMigration, true);
    assert.equal(contract.existingConfigurations.historicalCriteriaRewritten, false);
    assert.equal(contract.existingConfigurations.historicalResultsRescored, false);
    assertCustomerFacing(contract);
    assertCustomerFacing(listExecutableCapabilities());
    assertCustomerFacing(listIntelligenceSources());
  });
});

describe("public and private registry separation", () => {
  it("keeps the score contract out of customer, client, and companion modules", () => {
    const privateModule = path.join(ROOT, "services/monitor/bestsellerScoreContract.ts");
    const scoringModule = path.join(ROOT, "services/monitor/intelligenceScore.ts");
    const roots = ["services", "components", "lib", "app", "prototype", "workers"].map((name) =>
      path.join(ROOT, name),
    );
    const offenders = roots
      .flatMap((directory) => sourceFiles(directory))
      .filter((file) => file !== privateModule && file !== scoringModule)
      .filter((file) => readFileSync(file, "utf8").includes("bestsellerScoreContract"));
    assert.deepEqual(offenders, []);
    assert.match(readFileSync(scoringModule, "utf8"), /import "server-only"/);
    assert.match(readFileSync(privateModule, "utf8"), /import "server-only"/);
    const customerModules = [
      "services/monitor/intelligenceIndustries.ts",
      "services/monitor/intelligenceCapabilities.ts",
      "services/monitor/intelligenceNetwork.ts",
      "services/monitor/intelligenceCompatibility.ts",
      "services/monitor/intelligenceCreation.ts",
    ];
    for (const relativePath of customerModules) {
      const source = readFileSync(path.join(ROOT, relativePath), "utf8");
      assert.equal(source.includes("bestsellerScoreContract"), false, relativePath);
      assert.equal(source.includes("Exceptional signal"), false, relativePath);
      assert.doesNotMatch(source, /solusquare|\bsfra\b/);
    }
  });

  it("records the remaining companion and legacy methodology exposure", () => {
    const removed = [
      ["services/monitor/monitorCustomerApi.ts", "criterionMinimum: refiltered.criterionMinimum"],
      ["services/monitor/monitorCustomerApi.ts", "configuration: monitor.configuration"],
      ["lib/monitor/monitorWorkspaceModel.ts", 'params.set("minVariations"'],
    ] as const;
    for (const [relativePath, snippet] of removed) {
      assert.equal(readFileSync(path.join(ROOT, relativePath), "utf8").includes(snippet), false, relativePath);
    }
    const exposure = [
      ["lib/tenantI18n/monitorCopy.ts", "Minimum distinct colors or patterns"],
      ["prototype/monitor/filter.ts", "family.distinctVariationCount >= minDistinctColorPatterns"],
      ["services/monitor/monitorComparison.ts", "colorPatternIds: string[]"],
    ] as const;
    for (const [relativePath, snippet] of exposure) {
      assert.equal(readFileSync(path.join(ROOT, relativePath), "utf8").includes(snippet), true, relativePath);
    }
    const removedCompanion = [
      ["services/monitor/monitorCompanionIngest.ts", "minimum: job.configurationSnapshot.criterion.minimum"],
      ["prototype/monitor/chrome-companion/src/model.ts", "export const MIN_DISTINCT_COLOR_PATTERNS = 4"],
      ["prototype/monitor/chrome-companion/src/content.ts", "minDistinctColorPatterns: 4"],
      ["prototype/monitor/chrome-companion/src/popup.ts", "Matches minimum of 4"],
      ["prototype/monitor/chrome-companion/content.js", "var MIN_DISTINCT_COLOR_PATTERNS = 4"],
      ["prototype/monitor/chrome-companion/popup.js", "Matches minimum of 4"],
    ] as const;
    for (const [relativePath, snippet] of removedCompanion) {
      assert.equal(readFileSync(path.join(ROOT, relativePath), "utf8").includes(snippet), false, relativePath);
    }
    const workspace = readFileSync(path.join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.equal(workspace.includes("monitor.configuration.criterion.minimum"), false);
    assert.equal(workspace.includes("bestsellerScoreContract"), false);
  });
});
