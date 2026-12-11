/**
 * M6.8A browser acquisition consolidation.
 * Deterministic fixtures only. No retailer network calls.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { companionVersionAccepted } from "../../lib/monitor/companionCommandProtocol";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { readAssignedSfraProduct } from "../../prototype/monitor/chrome-companion/src/sfraProductRead";
import {
  createAcquisitionEconomicsLedger,
  createBrowserAcquisitionCounter,
  mergeBrowserAcquisition,
  readAcquisitionTelemetry,
  readBrowserAcquisitionEconomics,
} from "../../services/monitor/acquisitionEconomics";
import { canonicalProductLink } from "../../services/monitor/canonicalProductUrl";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { popularityRuleForRetailerHost } from "../../services/monitor/wsi/browserSfraCapabilities";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const FAMILY = "3612528282037";
const OPEN = "36125282820370866";
const MISSING = "36125282820370746";

function colorButton(input: { id: string; sku: string; origin: string; selected: boolean; image: boolean; name?: string }): string {
  const image = input.image
    ? ` style="background-image:url(${input.origin}/img/robe-vue1-${input.sku}.jpg)"`
    : "";
  const disabled = input.selected ? " disabled" : "";
  return `<button class="color-attribute"${disabled}><span data-attr-value="${input.id}" data-attr-display-value="${input.name ?? "NOIR"}"${image}></span></button>`;
}

function productHtml(input: { origin: string; selectedId: string; colors: Array<{ id: string; sku: string; image?: boolean; name?: string }> }): string {
  const buttons = input.colors
    .map((color) =>
      colorButton({
        id: color.id,
        sku: color.sku,
        origin: input.origin,
        selected: color.id === input.selectedId,
        image: color.image !== false,
        name: color.name,
      }),
    )
    .join("");
  const selected = input.colors.find((color) => color.id === input.selectedId);
  return `<div class="product-detail"><h1>Robe</h1>${buttons}<button class="size-attribute selectable" data-attr-value="${selected?.id === "746" ? "38" : "36"}">${selected?.id === "746" ? "38" : "36"}</button></div>`;
}

function listingHtml(): string {
  return `<div class="result-count">1 produit</div><div class="product-grid"><div class="product-tile"><a href="/robe-${OPEN}.html">Robe</a></div></div>`;
}

async function collect(input: {
  origin: string;
  retailerId: string;
  selectedId?: string;
  colors: Array<{ id: string; sku: string; image?: boolean; name?: string }>;
  colorStatus?: number;
  colorSelectedId?: string;
  reportAttempts?: boolean;
}) {
  const category = `${input.origin}/robes-femme-sc_010800`;
  const opened = productHtml({ origin: input.origin, selectedId: input.selectedId ?? "866", colors: input.colors });
  const recovered = productHtml({
    origin: input.origin,
    selectedId: input.colorSelectedId ?? "746",
    colors: input.colors,
  });
  const fetched: string[] = [];
  const result = await runAssignedCollection({
    categoryUrls: [category],
    retailerId: input.retailerId,
    popularityRule: input.retailerId === "breal.net" ? null : popularityRuleForRetailerHost(input.retailerId),
    fetchPage: async (url) => {
      fetched.push(url);
      const transport = input.reportAttempts ? { fetchAttempts: 1 } : {};
      if (url === category) return { status: 200, html: listingHtml(), url, ...transport };
      if (url.includes(MISSING)) return { status: input.colorStatus ?? 200, html: input.colorStatus === 403 ? "" : recovered, url, ...transport };
      return { status: 200, html: opened, url, ...transport };
    },
    readProduct: (html, url) => {
      const read = readAssignedSfraProduct(html, url);
      if ("ok" in read) return { error: read.error };
      if (read.observation.retailer !== input.retailerId) return { error: "Retailer isolation stopped this product." };
      return { observation: read.observation, advertisedColors: read.advertisedColors, pageColorId: read.pageColorId };
    },
    submitBatch: async () => undefined,
    shouldStop: async () => "continue" as const,
  });
  return { result, fetched, category };
}

describe("M6.8A SFRA color recovery in assigned collection", () => {
  const bonoboColors = [
    { id: "866", sku: OPEN, name: "NOIR" },
    { id: "746", sku: MISSING, name: "NOIR" },
  ];

  it("recovers one missing Bonobo color and keeps an identical label as its own identity", async () => {
    const { result, fetched } = await collect({
      origin: "https://www.bonoboplanet.com",
      retailerId: "bonoboplanet.com",
      colors: bonoboColors,
      reportAttempts: true,
    });
    const recoveredUrl = "https://www.bonoboplanet.com/robe-36125282820370746.html";
    assert.equal(canonicalProductLink("bonobo", recoveredUrl, FAMILY).state, "product");
    assert.equal(fetched.filter((url) => url === recoveredUrl).length, 1);
    assert.deepEqual(
      (result.families[0]?.variants ?? []).map((variant) => `${variant.colorId}:${variant.optionId}`).sort(),
      ["746:38", "866:36"],
    );
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(result.browserAcquisition.additionalColorAttempts, 1);
    assert.equal(result.browserAcquisition.productPageAttempts, 1);
    assert.equal(result.browserAcquisition.listingAttempts, 1);
    assert.equal(result.browserAcquisition.popularityAttempts, 0);
    assert.equal(result.browserAcquisition.networkTraffic, "NOT_RECORDED");
    const reading = readAcquisitionTelemetry(result.browserAcquisition);
    assert.equal(reading.browserChannel, "RECORDED");
    assert.equal(reading.additionalColorRequests, 1);
    assert.equal(reading.collectorFetches, 3);
    assert.equal(reading.retries, "ZERO");
    assert.equal(reading.networkTraffic, "NOT_RECORDED");
    assert.equal(reading.browserHttp, "NOT_RECORDED");
  });

  it("does not fetch a Bonobo swatch that published no product URL", async () => {
    const { fetched, result } = await collect({
      origin: "https://www.bonoboplanet.com",
      retailerId: "bonoboplanet.com",
      colors: [
        { id: "866", sku: OPEN, name: "NOIR" },
        { id: "746", sku: MISSING, name: "NOIR", image: false },
      ],
    });
    assert.equal(fetched.some((url) => url.includes(MISSING)), false);
    assert.deepEqual(
      (result.families[0]?.variants ?? []).map((variant) => variant.colorId),
      ["866"],
    );
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(result.browserAcquisition.additionalColorAttempts, 0);
  });

  it("keeps a Bréal listing complete when the missing color page is denied", async () => {
    assert.equal(popularityRuleForRetailerHost("breal.net"), "Meilleures_ventes");
    const { result, fetched } = await collect({
      origin: "https://www.breal.net",
      retailerId: "breal.net",
      colors: [
        { id: "866", sku: OPEN, name: "VERT KAKI" },
        { id: "746", sku: MISSING, name: "VERT KAKI" },
      ],
      colorStatus: 403,
    });
    assert.equal(fetched.some((url) => url.includes("srule=")), false);
    assert.equal(fetched.filter((url) => url.includes(MISSING)).length, 1);
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(result.categories[0]?.accessDenied, false);
    assert.equal(result.categories[0]?.naturalEnd, true);
    assert.deepEqual(
      (result.families[0]?.variants ?? []).map((variant) => variant.colorId),
      ["866"],
    );
    const again = await collect({
      origin: "https://www.breal.net",
      retailerId: "breal.net",
      colors: [
        { id: "866", sku: OPEN, name: "VERT KAKI" },
        { id: "746", sku: MISSING, name: "VERT CLAIR" },
      ],
      colorSelectedId: "866",
    });
    assert.equal(again.fetched.filter((url) => url.includes(MISSING)).length, 1);
    assert.equal(again.result.families[0]?.variants?.some((variant) => variant.colorId === "746"), false);
  });

  it("stops after four additional color pages and does not open an unpublished path", async () => {
    const ids = [
      { id: "866", sku: OPEN },
      { id: "746", sku: MISSING },
      { id: "3061", sku: `${FAMILY}3061` },
      { id: "622", sku: `${FAMILY}0622` },
      { id: "5465", sku: `${FAMILY}5465` },
      { id: "5529", sku: `${FAMILY}5529` },
    ];
    const { fetched } = await collect({
      origin: "https://www.breal.net",
      retailerId: "breal.net",
      colors: ids,
    });
    const colorFetches = fetched.filter((url) => url.includes(".html") && !url.includes(OPEN));
    assert.equal(colorFetches.length, 4);
    assert.equal(colorFetches.some((url) => url.endsWith(`${FAMILY}5529.html`)), false);
    const parsed = readAssignedSfraProduct(
      productHtml({
        origin: "https://www.cache-cache.fr",
        selectedId: "866",
        colors: [
          { id: "866", sku: OPEN },
          { id: "746", sku: MISSING, image: false },
        ],
      }),
      "https://www.cache-cache.fr/robe-36125282820370866.html",
    );
    assert.equal("ok" in parsed, false);
    if (!("ok" in parsed)) {
      assert.equal(parsed.advertisedColors.find((color) => color.id === "746")?.publicUrl, null);
      assert.equal(parsed.advertisedColors.find((color) => color.id === "866")?.name, "NOIR");
      assert.equal(parsed.advertisedColors.filter((color) => color.name === "NOIR").length, 2);
    }
  });

  it("runs Cache Cache acquisition without a popularity request and records measured fetches separately from network traffic", async () => {
    assert.equal(popularityRuleForRetailerHost("cache-cache.fr"), null);
    const { result, fetched } = await collect({
      origin: "https://www.cache-cache.fr",
      retailerId: "cache-cache.fr",
      colors: bonoboColors,
      reportAttempts: true,
    });
    assert.equal(result.completeCategoryCoverage, true);
    assert.equal(fetched.some((url) => url.includes("srule=")), false);
    assert.equal(result.families[0]?.variants?.some((variant) => variant.colorId === "746"), true);
    assert.equal(result.browserAcquisition.popularityAttempts, 0);
    assert.equal(result.browserAcquisition.collectorFetches, result.browserAcquisition.browserNavigation);
    assert.equal(result.browserAcquisition.networkTraffic, "NOT_RECORDED");
    const quiet = createBrowserAcquisitionCounter();
    quiet.recordNavigation("listing", 25, null);
    quiet.recordNavigation("product_page", 10, 1);
    const snapshot = quiet.snapshot();
    assert.equal(snapshot.listingAttempts, 1);
    assert.equal(snapshot.productPageAttempts, 1);
    assert.equal(snapshot.collectorFetches, "NOT_RECORDED");
    assert.equal(snapshot.retries, "NOT_RECORDED");
    assert.equal(snapshot.networkTraffic, "NOT_RECORDED");
    assert.notEqual(readAcquisitionTelemetry(snapshot).collectorFetches, "ZERO");
    assert.equal(readAcquisitionTelemetry(snapshot).listingRequests, 1);
  });
});

describe("M6.8A browser telemetry contract", () => {
  it("keeps a server record free of browser measurements and an absent record unrecorded", () => {
    const ledger = createAcquisitionEconomicsLedger();
    ledger.recordHttp({ purpose: "listing", attempts: 1, successes: 1, failures: 0, retry: false, durationMs: 5 });
    const server = readAcquisitionTelemetry(ledger.snapshot());
    assert.equal(server.serverHttp, "RECORDED");
    assert.equal(server.browserHttp, "NOT_APPLICABLE");
    assert.equal(server.browserChannel, "NOT_APPLICABLE");
    assert.equal(server.browserNavigation, "NOT_APPLICABLE");
    assert.equal(server.networkTraffic, "NOT_APPLICABLE");
    const absent = readAcquisitionTelemetry(undefined);
    assert.equal(absent.browserChannel, "NOT_RECORDED");
    assert.equal(absent.listingRequests, "NOT_RECORDED");
    assert.equal(absent.collectorFetches, "NOT_RECORDED");
    assert.equal(readBrowserAcquisitionEconomics({ ...ledger.snapshot(), channel: "browser" }), null);
    assert.equal(
      readBrowserAcquisitionEconomics({
        version: 1,
        channel: "browser",
        listingAttempts: 1,
        popularityAttempts: 0,
        productPageAttempts: 0,
        additionalColorAttempts: 0,
        browserNavigation: 1,
        collectorFetches: 1,
        retries: 0,
        confirmedReuse: 0,
        acquisitionDurationMs: 5,
        networkTraffic: "NOT_RECORDED",
        urls: ["https://www.bonoboplanet.com/robe-36125282820370866.html"],
      }),
      null,
    );
  });

  it("stores a 0.4.2 finish and leaves a 0.4.1 finish unrecorded", async () => {
    const clock = createClock("2026-12-11T12:00:00.000Z");
    const { service } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Bonobo colors",
        objective: "Find families with several distinct colors.",
        sources: [
          {
            sourceId: "bonobo",
            websiteUrl: "https://www.bonoboplanet.com/",
            selection: { mode: "categories", categoryUrls: ["https://www.bonoboplanet.com/robes-femme-sc_010800"] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 4 },
      },
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const observedAt = clock.now().toISOString();
    const counter = createBrowserAcquisitionCounter();
    counter.recordNavigation("listing", 20, 2);
    counter.recordNavigation("product_page", 15, 1);
    counter.recordConfirmedReuse(1);
    const measurement = counter.snapshot();
    assert.equal(measurement.retries, 1);
    assert.equal(measurement.collectorFetches, 3);
    const current = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: current.id,
      batchId: "batch-042",
      extensionVersion: "0.4.2",
      observations: [
        {
          sourceId: "bonobo",
          familyId: FAMILY,
          productUrl: `https://www.bonoboplanet.com/robe-${OPEN}.html`,
          categoryUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
          productName: "Robe",
          category: "Robes",
          priceAmount: "49.99",
          currency: "EUR",
          colorPatternIds: ["866", "746"],
          colorPatternNames: ["NOIR", "NOIR"],
          sizes: ["36"],
          lengths: null,
          imageUrl: null,
          observedAt,
          variants: [{ colorId: "866", optionId: "36", lengthId: null, state: "AVAILABLE" }],
        },
      ],
    });
    await assert.rejects(
      () =>
        service.finishMonitorCompanionCollection({
          token: issued.token,
          jobId: current.id,
          extensionVersion: "0.4.2",
          report: {
            outcome: "interrupted",
            categories: [
              {
                categoryUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
                pagesRead: 1,
                naturalEnd: false,
                safetyBoundHit: false,
                accessDenied: false,
              },
            ],
            browserAcquisition: { version: 1, channel: "browser", listingAttempts: 0 },
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const finished = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: current.id,
      extensionVersion: "0.4.2",
      report: {
        outcome: "interrupted",
        categories: [
          {
            categoryUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
            pagesRead: 1,
            naturalEnd: false,
            safetyBoundHit: false,
            accessDenied: false,
          },
        ],
        browserAcquisition: measurement,
      },
    });
    assert.equal(finished.progress.collectorOwner?.extensionVersion, "0.4.2");
    assert.equal(finished.progress.browserAcquisition?.listingAttempts, 1);
    assert.equal(finished.progress.browserAcquisition?.retries, 1);
    assert.equal(finished.progress.browserAcquisition?.networkTraffic, "NOT_RECORDED");
    assert.equal(readAcquisitionTelemetry(finished.progress.browserAcquisition).browserNavigation, 2);
    assert.equal(companionVersionAccepted("0.4.1"), true);

    const previous = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const legacy = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: previous.id,
      extensionVersion: "0.4.1",
      report: {
        outcome: "interrupted",
        categories: [
          {
            categoryUrl: "https://www.bonoboplanet.com/robes-femme-sc_010800",
            pagesRead: 1,
            naturalEnd: false,
            safetyBoundHit: false,
            accessDenied: false,
          },
        ],
      },
    });
    assert.equal(legacy.progress.collectorOwner?.extensionVersion, "0.4.1");
    assert.equal(legacy.progress.browserAcquisition, undefined);
    assert.equal(readAcquisitionTelemetry(legacy.progress.browserAcquisition).networkTraffic, "NOT_RECORDED");
    const merged = mergeBrowserAcquisition(measurement, {
      ...measurement,
      collectorFetches: "NOT_RECORDED",
      retries: "NOT_RECORDED",
    });
    assert.equal(merged?.listingAttempts, 2);
    assert.equal(merged?.collectorFetches, "NOT_RECORDED");
    assert.equal(merged?.retries, "NOT_RECORDED");
  });
});
