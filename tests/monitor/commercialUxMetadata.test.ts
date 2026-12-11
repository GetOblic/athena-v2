/**
 * M6.7D commercial display contracts.
 * Stored observations, handles, and job counters stay unchanged.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { BrowserAssistant } from "../../components/monitor/BrowserAssistant";
import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { assistantStateAfterProbe } from "../../lib/monitor/browserAssistantRelevance";
import {
  monitorRequiresBrowserAssistant,
  serverOnlyMonitor,
} from "../../lib/monitor/browserAssistantRelevance";
import type { AssistantReport } from "../../lib/monitor/browserAssistant";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import { companionVersionAccepted } from "../../lib/monitor/companionCommandProtocol";
import {
  commercialModelsAnalyzed,
  explicitFailedFamilyCount,
  processedFamilyCount,
  successfulFamilyCount,
} from "../../lib/monitor/familyCounts";
import {
  humanCategoryLabel,
  summarizeMarketIntelligence,
} from "../../lib/monitor/monitorDashboard";
import {
  categoryLabelCompatible,
  presentCategoryLabel,
  selectableCategoryName,
} from "../../lib/monitor/categoryLabel";
import { classifyCredentialProbe } from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import { sessionFromResponse } from "../../prototype/monitor/chrome-companion/src/supervision";
import { enrichDisplayedMetadata } from "../../services/monitor/cachedMetadataEnrichment";
import { countQualifyingBestsellerObservations } from "../../services/monitor/intelligenceScore";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import type { MonitorObservation } from "../../services/monitor/monitorTypes";
import { readCompanionSession } from "../../services/monitor/monitorCustomerApi";
import { PAMELA_SCOTT_COLLECTION_HANDLES } from "../../services/monitor/shopifyConfig";
import { shopifyProductionAdapter } from "../../services/monitor/shopifyAdapter";
import {
  catalogRowEstablishedBy,
  commercialProductsFromPrivateObservations,
  selectCommercialCatalog,
} from "../../services/monitor/wsi/commercialCatalog";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";

const TOKEN = `amc_${"c".repeat(48)}`;
const NOW = "2026-12-10T12:00:00.000Z";
const LATER = "2026-12-18T12:00:00.000Z";
const DRESSES = "https://www.pamelascott.com/collections/dresses";
const PANTS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.bonoboplanet.com/fr/robes-femme-sc_123";
const PARTIAL = "edd938bd-4ba0-488f-b3b8-c0c60927124f";
const FINAL = "2266166f-4ccb-47fc-ae0d-39eb77ad7c1d";

function report(patch: Partial<AssistantReport> = {}): AssistantReport {
  return {
    version: "0.4.1",
    protocolVersion: 1,
    credentialPresent: true,
    connectionState: "accepted",
    workspaceBinding: "bound",
    credentialId: "66666666-6666-4666-8666-666666666666",
    activeCollection: false,
    activeDiscovery: false,
    retailerMissing: false,
    retailerPermissions: { bonobo: "granted", breal: "granted", "cache-cache": "granted" },
    ...patch,
  };
}

function reading(patch: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "pamela-scott",
    retailer: "Pamela Scott",
    productUrl: "https://www.pamelascott.com/products/lace-organza-puff-sleeve-midi-dress",
    observedAt: NOW,
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 1 },
    assortment: { status: "initial", added: null, removed: null },
    availability: { confirmedInventory: false, state: "missing", available: null, unavailable: null, unknown: null, conflicting: null },
    popularity: [],
    price: { status: "missing", amount: null, currency: null, priorAmount: null, direction: null, origin: null },
    ...patch,
  };
}

describe("commercial ux metadata", () => {
  it("keeps an idle assistant connection distinct from an extension failure", async () => {
    const idle = await readCompanionSession(
      {
        readMonitorCompanionAssignment: async () => {
          throw new MonitorOperationError("NOT_FOUND", "No companion collection is waiting.");
        },
      } as never,
      new Request("https://athena.example/api/monitor/companion/session", {
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
    );
    assert.deepEqual(idle, { assignment: null, terminal: null, session: "idle" });
    const body = { ok: true, ...idle };
    assert.equal(classifyCredentialProbe(body).state, "accepted");
    assert.equal(sessionFromResponse(body), "none");
    assert.equal(companionVersionAccepted("0.4.1"), true);
    assert.equal(
      assistantStateAfterProbe({
        browserSupported: true,
        phase: "ready",
        probe: { kind: "timeout" },
        prior: "connected",
        bridgePresent: true,
      }),
      "connected",
    );
    assert.equal(
      assistantStateAfterProbe({
        browserSupported: true,
        phase: "ready",
        probe: { kind: "timeout" },
        prior: "connected",
        bridgePresent: false,
      }),
      "temporarily_unavailable",
    );
    assert.equal(
      assistantStateAfterProbe({
        browserSupported: true,
        phase: "ready",
        probe: { kind: "status", report: report({ connectionState: "expired", workspaceBinding: "expired" }) },
        prior: "connected",
        bridgePresent: true,
      }),
      "expired_or_revoked",
    );
    assert.equal(
      assistantStateAfterProbe({
        browserSupported: true,
        phase: "ready",
        probe: { kind: "no_signal" },
        prior: "connected",
        bridgePresent: false,
      }),
      "not_detected",
    );
    const hidden = renderToStaticMarkup(
      createElement(BrowserAssistant, {
        copy: monitorCopyEn.assistant,
        state: "temporarily_unavailable",
        collectionProtected: false,
        onActivate: () => undefined,
        onDisconnect: () => undefined,
        onReload: () => undefined,
        required: false,
      }),
    );
    assert.equal(hidden, "");
    const shown = renderToStaticMarkup(
      createElement(BrowserAssistant, {
        copy: monitorCopyEn.assistant,
        state: "temporarily_unavailable",
        collectionProtected: false,
        onActivate: () => undefined,
        onDisconnect: () => undefined,
        onReload: () => undefined,
        required: true,
      }),
    );
    assert.match(shown, /temporarily unavailable/);
  });

  it("requires the assistant only for a monitor that collects in the browser", () => {
    assert.equal(serverOnlyMonitor(["pamela-scott"]), true);
    assert.equal(serverOnlyMonitor(["toscane", "armand-thiery"]), true);
    assert.equal(monitorRequiresBrowserAssistant(["pamela-scott"]), false);
    assert.equal(monitorRequiresBrowserAssistant(["pamela-scott", "bonobo"]), true);
    assert.equal(serverOnlyMonitor(["pamela-scott", "bonobo"]), false);
    assert.equal(monitorRequiresBrowserAssistant(["cache-cache"]), true);
    assert.equal(monitorRequiresBrowserAssistant([]), false);
  });

  it("presents known collection handles without changing their identity", async () => {
    assert.equal(presentCategoryLabel("dresses"), "Dresses");
    assert.equal(presentCategoryLabel("blouses-shirts"), "Blouses & Shirts");
    assert.equal(presentCategoryLabel("bodywarmers-and-gilets"), "Bodywarmers & Gilets");
    assert.equal(presentCategoryLabel("coats-outer-wear"), "Coats & Outerwear");
    assert.equal(presentCategoryLabel("co-ords"), "Co-ords");
    assert.equal(presentCategoryLabel("Evening Dresses"), "Evening Dresses");
    assert.equal(humanCategoryLabel(PANTS), "Pantalons");
    assert.equal(humanCategoryLabel(ROBES), "Robes Femme");
    assert.equal(selectableCategoryName("dresses", DRESSES), "Dresses");
    assert.ok(PAMELA_SCOTT_COLLECTION_HANDLES.includes("dresses"));
    assert.ok(PAMELA_SCOTT_COLLECTION_HANDLES.includes("coats-outer-wear"));
    assert.equal(categoryLabelCompatible("tops", [DRESSES]), false);
    assert.equal(categoryLabelCompatible("dresses", [DRESSES]), true);
    const discovered = await shopifyProductionAdapter.discoverCategories({
      registrableDomain: "pamelascott.com",
      canonicalUrl: "https://www.pamelascott.com/",
      timeoutMs: 1000,
      fetchPage: async () => {
        throw new Error("category labels must not request the retailer");
      },
    });
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      const dresses = discovered.value.categories.find((category) => category.canonicalUrl === DRESSES);
      assert.equal(dresses?.displayName, "Dresses");
      assert.equal(dresses?.canonicalUrl, DRESSES);
    }
    const labels = ["en", "fr", "es", "it", "de", "pt"].map(() => presentCategoryLabel("blouses-shirts"));
    assert.deepEqual(labels, Array(6).fill("Blouses & Shirts"));
    const chrome = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    assert.equal(new Set(chrome.map((copy) => copy.intelligence.modelsAnalyzed)).size, 6);
  });

  it("uses successful unique families in a finished summary and keeps processed counts for progress", () => {
    assert.equal(processedFamilyCount(179), 179);
    assert.equal(successfulFamilyCount(["a", "a", "b", " "]), 2);
    assert.equal(explicitFailedFamilyCount(20), 20);
    assert.equal(explicitFailedFamilyCount(null), null);
    assert.equal(
      commercialModelsAnalyzed({ status: "partial", processed: 179, familiesSuccessful: 159, successfulCounted: true }),
      159,
    );
    assert.equal(
      commercialModelsAnalyzed({ status: "completed", processed: 179, familiesSuccessful: 179, successfulCounted: true }),
      179,
    );
    assert.equal(
      commercialModelsAnalyzed({ status: "processing", processed: 40, familiesSuccessful: 10, successfulCounted: true }),
      40,
    );
    assert.equal(commercialModelsAnalyzed({ status: "completed", processed: 179, successfulCounted: false }), 179);
    const partial = {
      id: PARTIAL,
      monitorId: "partial-monitor",
      status: "partial",
      createdAt: NOW,
      completedAt: NOW,
      progress: { familiesAnalyzed: 179, familiesSuccessful: 159 },
    };
    const finalJob = {
      id: FINAL,
      monitorId: "final-monitor",
      status: "completed",
      createdAt: LATER,
      completedAt: LATER,
      progress: { familiesAnalyzed: 179, familiesSuccessful: 179 },
    };
    const summary = summarizeMarketIntelligence({
      monitors: [
        { id: partial.monitorId, name: "Partial", configuration: { sources: [] }, lastSuccessfulJobId: null },
        { id: finalJob.monitorId, name: "Final", configuration: { sources: [] }, lastSuccessfulJobId: FINAL },
      ],
      jobs: [partial, finalJob],
    });
    assert.equal(summary.modelsAnalyzed, 159 + 179);
    const original = [
      { id: "strong", distinctVariationCount: 3, category: null, priceAmount: null },
      { id: "emerging", distinctVariationCount: 2, category: null, priceAmount: null },
      { id: "plain", distinctVariationCount: 1, category: null, priceAmount: null },
    ];
    assert.equal(countQualifyingBestsellerObservations(original), 2);
    assert.equal(original[0]?.category, null);
    assert.equal(original[0]?.priceAmount, null);
  });

  it("fills missing display metadata from the same family without rewriting stored evidence", () => {
    const cached = reading({
      catalog: {
        productName: "Lace Organza Puff Sleeve Midi Dress",
        imageUrl: "https://cdn.example/lace.jpg",
        category: "Dresses",
      },
      price: { status: "comparable", amount: "49.00", currency: "EUR", priorAmount: null, direction: null, origin: "observed" },
    });
    const filled = enrichDisplayedMetadata(
      { category: null, productName: null, imageUrl: null, productUrl: null, priceAmount: null, currency: null },
      cached,
    );
    assert.equal(filled.category, "Dresses");
    assert.equal(filled.productName, "Lace Organza Puff Sleeve Midi Dress");
    assert.equal(filled.imageUrl, "https://cdn.example/lace.jpg");
    assert.equal(filled.priceAmount, "49.00");
    assert.equal(filled.currency, "EUR");
    const kept = enrichDisplayedMetadata(
      {
        category: "Evening Dresses",
        productName: "Kept title",
        imageUrl: "https://cdn.example/kept.jpg",
        productUrl: "https://www.pamelascott.com/products/kept",
        priceAmount: "49.00",
        currency: null,
      },
      reading({
        catalog: { productName: "Other", imageUrl: "https://cdn.example/other.jpg", category: "Tops" },
        price: { status: "comparable", amount: "49.00", currency: "EUR", priorAmount: null, direction: null, origin: "observed" },
      }),
    );
    assert.equal(kept.category, "Evening Dresses");
    assert.equal(kept.productName, "Kept title");
    assert.equal(kept.priceAmount, "49.00");
    assert.equal(kept.currency, "EUR");
    const mismatchedAmount = enrichDisplayedMetadata(
      { category: null, productName: null, imageUrl: null, productUrl: null, priceAmount: "49.00", currency: null },
      reading({
        price: { status: "comparable", amount: "59.00", currency: "EUR", priorAmount: null, direction: null, origin: "observed" },
      }),
    );
    assert.equal(mismatchedAmount.priceAmount, "49.00");
    assert.equal(mismatchedAmount.currency, null);
    const ranged = enrichDisplayedMetadata(
      { category: null, productName: null, imageUrl: null, productUrl: null, priceAmount: null, currency: null },
      reading({
        price: {
          status: "range",
          amount: null,
          minAmount: "40.00",
          maxAmount: "55.00",
          currency: "EUR",
          priorAmount: null,
          direction: null,
          origin: "observed",
        },
      }),
    );
    assert.equal(ranged.priceAmount, null);
    assert.equal(ranged.currency, null);
    const byFamily = new Map<string, CommercialReading>([
      ["pamela-scott\u0000lace", cached],
      ["pamela-scott\u0000other", reading({ catalog: { productName: "Other", imageUrl: null, category: "Tops" } })],
    ]);
    const exact = byFamily.get("pamela-scott\u0000lace") ?? null;
    const absent = byFamily.get("bonobo\u0000lace") ?? null;
    assert.equal(enrichDisplayedMetadata({ category: null, productName: null, imageUrl: null, productUrl: null, priceAmount: null, currency: null }, exact).category, "Dresses");
    assert.equal(enrichDisplayedMetadata({ category: null, productName: null, imageUrl: null, productUrl: null, priceAmount: null, currency: null }, absent).category, null);
    const url = "https://www.pamelascott.com/products/lace";
    const stored = [
      {
        familyId: "lace",
        productName: "Lace Organza Puff Sleeve Midi Dress",
        imageUrl: null,
        categoryName: null,
        observedAt: NOW,
        canonicalUrl: url,
        createdAt: NOW,
      },
      {
        familyId: "lace",
        productName: "Future title",
        imageUrl: "https://cdn.example/future.jpg",
        categoryName: "dresses",
        observedAt: LATER,
        canonicalUrl: url,
        createdAt: LATER,
      },
    ];
    const eligible = stored.filter((row) => catalogRowEstablishedBy(row.createdAt, NOW));
    const catalog = selectCommercialCatalog(eligible, url, [DRESSES]);
    assert.equal(catalog?.productName, "Lace Organza Puff Sleeve Midi Dress");
    assert.equal(catalog?.category, null);
    assert.equal(catalog?.imageUrl, null);
    const primary = stored[0]!;
    const siblingRow = {
      ...primary,
      canonicalUrl: "https://www.pamelascott.com/products/other-color",
      categoryName: "dresses",
      imageUrl: "https://cdn.example/lace.jpg",
    };
    assert.equal(selectCommercialCatalog([primary, siblingRow], url)?.category, null);
    assert.equal(selectCommercialCatalog([primary, siblingRow], url)?.imageUrl, null);
    const sibling = selectCommercialCatalog([primary, siblingRow], url, [DRESSES]);
    assert.equal(sibling?.category, "dresses");
    assert.equal(sibling?.imageUrl, "https://cdn.example/lace.jpg");
    assert.equal(sibling?.productName, primary.productName);
    assert.equal(
      selectCommercialCatalog([{ ...primary, categoryName: "Evening Dresses" }, siblingRow], url, [DRESSES])?.category,
      "Evening Dresses",
    );
    const owned = {
      organizationId: "11111111-1111-4111-8111-111111111111",
      sourceId: "pamela-scott",
      familyId: "lace",
      productUrl: url,
      payload: { productName: "Lace", imageUrl: null, category: "dresses" },
      observedAt: NOW,
      createdAt: NOW,
    } as MonitorObservation;
    const foreign = { ...owned, organizationId: "22222222-2222-4222-8222-222222222222" } as MonitorObservation;
    const otherSource = { ...owned, sourceId: "bonobo" } as MonitorObservation;
    assert.equal(
      commercialProductsFromPrivateObservations([owned, foreign, otherSource], {
        organizationId: owned.organizationId,
        sourceId: "pamela-scott",
      }).length,
      1,
    );
    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "lace",
          sourceId: "pamela-scott",
          retailer: "Pamela Scott",
          productName: "Lace Organza Puff Sleeve Midi Dress",
          category: "dresses",
          priceAmount: null,
          currency: null,
          productUrl: url,
          imageUrl: null,
          changes: [],
          score: null,
          observedAt: null,
        },
        copy: monitorCopyEn.intelligence.resultsView,
        locale: "fr",
        imageUnavailable: "Image unavailable",
        openProduct: "Open",
        observedAt: "Observed",
        changeLabels: monitorCopyEn.changes,
        unscoredLabel: "Unscored",
        commercial: reading({
          price: {
            status: "range",
            amount: null,
            minAmount: "40.00",
            maxAmount: "55.00",
            currency: "EUR",
            priorAmount: null,
            direction: null,
            origin: "observed",
          },
        }),
      }),
    );
    assert.match(html, /Dresses/);
    assert.match(html, /40\.00–55\.00 EUR/);
    assert.doesNotMatch(html, /Lace Organza Puff Sleeve Midi Dress[\s\S]*Robes/);
  });
});
