import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { resolveHistoricalCategoryLabel } from "../../lib/monitor/monitorDashboard";
import { presentMonitorProgress } from "../../lib/monitor/monitorWorkspaceModel";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import {
  COMPANION_LANGUAGES,
  companionCopy,
  companionLanguage,
  type CompanionCopy,
} from "../../prototype/monitor/chrome-companion/src/copy";
import {
  COMPANION_ACQUISITION_CONTRACT as CLIENT_CONTRACT,
  collectionProgress,
  companionContractDecision,
  companionView,
  confirmedOutcome,
} from "../../prototype/monitor/chrome-companion/src/interaction";
import { COMPANION_ACQUISITION_CONTRACT } from "../../services/monitor/monitorCompanionIngest";
import { createFoundation, ORG_A, USER_A } from "./helpers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const FORBIDDEN = [
  "MIN_DISTINCT_COLOR_PATTERNS",
  "minDistinctColorPatterns",
  "thresholdMatch",
  "matchingMinimum",
  "matchingFamilies",
  "minimum of 4",
  "at least 4",
  "Matches minimum",
  "Bestseller Score",
];
const BUNDLES = [
  "prototype/monitor/chrome-companion/content.js",
  "prototype/monitor/chrome-companion/popup.js",
  "prototype/monitor/chrome-companion/src/model.ts",
  "prototype/monitor/chrome-companion/src/content.ts",
  "prototype/monitor/chrome-companion/src/popup.ts",
  "prototype/monitor/chrome-companion/src/assignedCollection.ts",
];

function bonoboConfiguration() {
  return {
    version: 1 as const,
    name: "Bonobo colors",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [CATEGORY] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function singleColorObservation() {
  return {
    sourceId: "bonobo",
    familyId: "3612528222201",
    productUrl: "https://www.bonoboplanet.com/robe-courte-36125282222011111.html",
    categoryUrl: CATEGORY,
    productName: "Robe courte",
    category: "Robes",
    priceAmount: "39.99",
    currency: "EUR",
    colorPatternIds: ["100"],
    colorPatternNames: ["NOIR"],
    distinctVariationCount: 9,
    thresholdMatch: true,
    sizes: ["36"],
    lengths: [],
    imageUrl: "https://www.bonoboplanet.com/robe.jpg",
    observedAt: "2026-11-24T12:00:00.000Z",
  };
}

const connectedView = {
  supportedRetailer: true,
  connected: true,
  updateRequired: false,
  onSelectedCategory: true,
} as const;

describe("Athena Intelligence Companion boundary", () => {
  it("keeps proprietary analytical rules out of the companion source and distribution", () => {
    for (const relativePath of BUNDLES) {
      const source = readFileSync(path.join(ROOT, relativePath), "utf8");
      for (const token of FORBIDDEN) {
        assert.equal(source.includes(token), false, `${relativePath} contains ${token}`);
      }
    }
  });

  it("omits the criterion minimum from the companion assignment and still returns acquisition fields", async () => {
    assert.equal(CLIENT_CONTRACT, COMPANION_ACQUISITION_CONTRACT);
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const assignment = await service.readMonitorCompanionAssignment(issued.token);
    assert.equal(assignment.contract, "m36");
    assert.equal(assignment.monitorName, "Bonobo colors");
    assert.equal(assignment.acceptedTotal, 0);
    assert.equal(assignment.retailerAccepted, 0);
    assert.equal(typeof assignment.jobId, "string");
    assert.equal(assignment.sourceId, "bonobo");
    assert.deepEqual(assignment.categoryUrls, [CATEGORY]);
    assert.equal(assignment.cancellationRequested, false);
    const payload = JSON.stringify(assignment);
    assert.equal(payload.includes("minimum"), false);
    assert.equal(payload.includes("criterion"), false);
    assert.equal(payload.includes("threshold"), false);
    assert.equal(payload.includes("objective"), false);
    const stored = await service.getMonitorJob(ORG_A, assignment.jobId);
    assert.equal(stored.configurationSnapshot.criterion.minimum, 4);
  });

  it("retains a single-variation observation and ignores the client match flag", async () => {
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const ingested = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-single-001",
      observations: [singleColorObservation()],
    });
    assert.equal(ingested.inserted, 1);
    assert.equal("thresholdMatches" in ingested, false);
    const stored = await store.listObservations(ORG_A, job.id);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.payload.distinctVariationCount, 1);
    assert.equal(stored[0]?.payload.thresholdMatch, false);
    assert.deepEqual(stored[0]?.payload.colorPatternIds, ["100"]);
  });

  it("treats a missing contract as compatible and a future contract as an update", () => {
    assert.equal(companionContractDecision(undefined), "compatible");
    assert.equal(companionContractDecision(null), "compatible");
    assert.equal(companionContractDecision("m36"), "compatible");
    assert.equal(companionContractDecision("m38j"), "compatible");
    assert.equal(companionContractDecision("m35"), "update-required");
    assert.equal(
      companionView({
        ...connectedView,
        contract: undefined,
        hasAssignment: true,
        phase: "idle",
        serverStatus: null,
      }),
      "ready",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m36",
        hasAssignment: true,
        phase: "idle",
        serverStatus: null,
      }),
      "ready",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m37",
        hasAssignment: true,
        phase: "idle",
        serverStatus: null,
      }),
      "update-required",
    );
  });

  it("reports collected progress without a fabricated percentage and waits for server confirmation", () => {
    assert.deepEqual(collectionProgress(3, null), { mode: "indeterminate", collected: 3, expected: null });
    assert.deepEqual(collectionProgress(3, 10), { mode: "determinate", collected: 3, expected: 10 });
    assert.equal(collectionProgress(11, 10).mode, "indeterminate");
    assert.equal(confirmedOutcome(null), "finalizing");
    assert.equal(confirmedOutcome("completed"), "completed");
    assert.equal(confirmedOutcome("partial"), "partial");
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m36",
        hasAssignment: false,
        phase: "settled",
        serverStatus: null,
      }),
      "finalizing",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m36",
        hasAssignment: false,
        phase: "settled",
        serverStatus: "completed",
      }),
      "completed",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m36",
        hasAssignment: false,
        phase: "collecting",
        serverStatus: "completed",
      }),
      "collecting",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m36",
        hasAssignment: true,
        phase: "settled",
        serverStatus: "completed",
      }),
      "ready",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m38j",
        hasAssignment: true,
        onSelectedCategory: true,
        phase: "settled",
        serverStatus: "next_retailer",
      }),
      "ready",
    );
    assert.equal(
      companionView({
        ...connectedView,
        contract: "m38j",
        hasAssignment: true,
        onSelectedCategory: false,
        phase: "settled",
        serverStatus: "next_retailer",
      }),
      "next-retailer",
    );
    assert.notEqual(confirmedOutcome("next_retailer"), "completed");
    assert.equal(
      companionView({
        supportedRetailer: false,
        connected: true,
        contract: "m36",
        updateRequired: false,
        hasAssignment: false,
        onSelectedCategory: false,
        phase: "idle",
        serverStatus: null,
      }),
      "unsupported",
    );
  });

  it("provides six-language companion and workspace copy without methodology", () => {
    assert.deepEqual([...COMPANION_LANGUAGES], ["en", "fr", "es", "it", "de", "pt"]);
    assert.equal(companionLanguage("fr-FR", ["en-US"]), "fr");
    assert.equal(companionLanguage("ja", ["de-DE", "en"]), "de");
    assert.equal(companionLanguage(null, ["zh-CN"]), "en");
    const english = companionCopy("en");
    const keys = Object.keys(english) as (keyof CompanionCopy)[];
    for (const language of COMPANION_LANGUAGES) {
      const text = companionCopy(language);
      for (const key of keys) {
        assert.equal(text[key].trim().length > 0, true, `${language}.${key}`);
      }
      const joined = Object.values(text).join("\n").toLowerCase();
      assert.equal(joined.includes("sfra"), false, language);
      assert.equal(joined.includes("scrap"), false, language);
      assert.equal(joined.includes("threshold"), false, language);
      assert.equal(joined.includes("bestseller score"), false, language);
    }
    assert.equal(english.connect, "Open Athena to connect");
    assert.equal(english.disconnected, "Pairing is completed within Athena.");
    assert.match(english.pairingRefresh, /refresh that page/i);
    assert.equal(english.unsupported, "This website is not currently part of your Athena Intelligence Network.");
    assert.equal(english.collecting, "Collecting market intelligence. Keep this tab open.");
    const workspace = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    for (const copy of workspace) {
      assert.equal(copy.states.companionHowTo.trim().length > 0, true);
      assert.equal(copy.states.companionKeepOpen.trim().length > 0, true);
      assert.equal(copy.states.companionFinalizing.trim().length > 0, true);
      assert.equal(copy.states.companionReady.trim().length > 0, true);
      assert.equal(copy.states.companionPartialReady.trim().length > 0, true);
      assert.equal(copy.states.companionInterruptedGuide.trim().length > 0, true);
      assert.equal(copy.actions.connectCompanion.trim().length > 0, true);
    }
    assert.equal(monitorCopyEn.actions.connectCompanion, "Connect to Athena");
    assert.notEqual(monitorCopyFr.states.companionReady, monitorCopyEn.states.companionReady);
  });

  it("presents historical categories from authorized names and keeps the stored identifier", async () => {
    const named = new Map<string, string>([[CATEGORY, "Robes"]]);
    assert.equal(resolveHistoricalCategoryLabel(CATEGORY, named), "Robes");
    assert.equal(resolveHistoricalCategoryLabel(CATEGORY), "Robes Femme");
    assert.equal(resolveHistoricalCategoryLabel("not-a-known-category"), "Not A Known Category");
    assert.equal(resolveHistoricalCategoryLabel(""), null);
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const selection = job.configurationSnapshot.sources[0]?.selection;
    assert.equal(selection?.mode, "categories");
    if (selection?.mode !== "categories") return;
    const storedIds = [...(selection.categoryIds ?? [])];
    const labelKey = storedIds[0] ?? selection.categoryUrls[0] ?? CATEGORY;
    named.set(labelKey, "Robes");
    const progress = presentMonitorProgress(job, new Date("2026-11-24T12:00:00.000Z"), named);
    assert.equal(progress.categories[0], "Robes");
    assert.deepEqual(job.configurationSnapshot.sources[0]?.selection.mode === "categories"
      ? job.configurationSnapshot.sources[0].selection.categoryIds
      : [], storedIds);
    const fallback = presentMonitorProgress(job, new Date("2026-11-24T12:00:00.000Z"));
    assert.equal(fallback.categories[0]?.includes("http"), false);
    assert.notEqual(fallback.categories[0], storedIds[0]);
  });
});
