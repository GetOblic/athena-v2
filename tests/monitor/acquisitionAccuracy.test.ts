/**
 * M6.7B acquisition accuracy.
 * Deterministic fixtures only. No retailer HTTP and no Pamela Scott reacquisition.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { mergeVariantEvidence, type VariantEvidence } from "../../lib/monitor/variantEvidence";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { canonicalProductLink } from "../../services/monitor/canonicalProductUrl";
import {
  createAcquisitionEconomicsLedger,
  readAcquisitionTelemetry,
} from "../../services/monitor/acquisitionEconomics";
import { normalizeShopifyProduct, shopifyPositivePrice } from "../../services/monitor/shopifyProduct";
import { PAMELA_SCOTT_SHOPIFY } from "../../services/monitor/shopifyConfig";
import {
  mergeRecoveredColorVariants,
  planSfraColorRecovery,
  SFRA_COLOR_RECOVERY_ATTEMPT_LIMIT,
  sfraCoverageSemantics,
} from "../../services/monitor/sfraColorRecovery";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import {
  applyWeeklyPriceSpan,
  comparePrice,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";

const NOW = "2026-12-11T12:00:00.000Z";
const PRIOR = "2026-12-04T12:00:00.000Z";
const DRESSES = "https://www.pamelascott.com/collections/dresses";
const KEY = categoryKeyFromUrl(DRESSES);
const SOURCE = "88888888-8888-4888-8888-888888888888";

function product(input: {
  familyId: string;
  url: string;
  source?: string;
  price?: string | null;
  currency?: string | null;
  span?: { minAmount: string; maxAmount: string } | null;
  prior?: WeeklyProductRecord | null;
  at?: string;
  cycle?: string;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: "99999999-9999-4999-8999-999999999999",
    sourceId: SOURCE,
    registeredSourceId: input.source ?? "pamela-scott",
    familyId: input.familyId,
    canonicalUrl: input.url,
    cycleKey: input.cycle ?? "2026-W50",
    acquiredAt: input.at ?? NOW,
    categoryKeys: [KEY],
    coverageStatus: "complete",
    colorIds: ["Black"],
    priceAmount: input.price === undefined ? "69.99" : input.price,
    currency: input.currency === undefined ? "EUR" : input.currency,
    priceSpan: input.span ?? null,
    variantRows: null,
    popularity: null,
    prior: input.prior ?? null,
    finalizedAt: input.at ?? NOW,
    createdAt: input.at ?? NOW,
  });
}

function readingFor(record: WeeklyProductRecord, prior?: WeeklyProductRecord) {
  const [reading] = readingsFromWeeklyCycles([
    {
      registeredSourceId: record.registeredSourceId,
      retailer: "Pamela Scott",
      allowedCategoryKeys: [KEY],
      current: [record],
      previous: prior ? [prior] : [],
      earlier: [],
    },
  ]);
  return reading ?? null;
}

describe("M6.7B SFRA color recovery", () => {
  const kaki = "https://www.bonoboplanet.com/robe-fluide-col-v-sans-manches-vert-kaki-femme-36125282820370746.html";
  const noir = "https://www.bonoboplanet.com/robe-fluide-col-v-sans-manches-noir-femme-36125282820370866.html";

  it("does not invent a fetch when the swatch has no public URL", () => {
    const plan = planSfraColorRecovery({
      sourceId: "bonobo",
      familyId: "3612528282037",
      knownColors: [
        { id: "866", name: "NOIR", publicUrl: noir },
        { id: "746", name: "VERT KAKI", publicUrl: null },
      ],
      observedColorIds: ["866"],
    });
    assert.equal(plan.requestCount, 0);
    assert.deepEqual(plan.attempts, []);
    assert.deepEqual(
      plan.outcomes.map((outcome) => outcome.code),
      ["already_observed", "no_public_url"],
    );
    const coverage = sfraCoverageSemantics({
      listingComplete: true,
      knownColorIds: ["866", "746"],
      observedColorIds: ["866"],
    });
    assert.equal(coverage.listingCoverage, "complete");
    assert.equal(coverage.colorIdentityCoverage, "complete");
    assert.equal(coverage.observedVariantCoverage, "partial");
  });

  it("schedules only a missing color that already has a product URL", () => {
    const plan = planSfraColorRecovery({
      sourceId: "bonobo",
      familyId: "3612528282037",
      knownColors: [
        { id: "866", name: "NOIR", publicUrl: noir },
        { id: "746", name: "VERT KAKI", publicUrl: kaki },
      ],
      observedColorIds: ["866"],
    });
    assert.equal(plan.requestCount, 1);
    assert.equal(plan.attempts[0]?.colorId, "746");
    assert.equal(plan.attempts[0]?.url, kaki);
    assert.equal(plan.outcomes.find((outcome) => outcome.colorId === "866")?.code, "already_observed");
  });

  it("records an inaccessible color without treating it as observed", () => {
    const plan = planSfraColorRecovery({
      sourceId: "breal",
      familyId: "3612511272029",
      knownColors: [
        { id: "4897", name: "VERT KAKI", publicUrl: "https://www.breal.net/jupe-vert-kaki-femme-36125112720294897.html" },
        { id: "3061", name: "VERT CLAIR", publicUrl: "https://www.breal.net/jupe-vert-clair-femme-36125112720293061.html" },
      ],
      observedColorIds: ["4897"],
      blockedUrls: ["https://www.breal.net/jupe-vert-clair-femme-36125112720293061.html"],
    });
    assert.equal(plan.requestCount, 0);
    assert.equal(plan.outcomes.find((outcome) => outcome.colorId === "3061")?.code, "inaccessible");
    const merged = mergeRecoveredColorVariants({
      existing: [{ colorId: "4897", optionId: "36", state: "AVAILABLE" }],
      colorId: "3061",
      reachable: false,
      pageColorId: null,
      pageVariants: [],
    });
    assert.equal(merged.code, "inaccessible");
    assert.deepEqual(merged.variants.map((variant) => variant.colorId), ["4897"]);
    assert.equal(
      sfraCoverageSemantics({
        listingComplete: true,
        knownColorIds: ["4897", "3061"],
        observedColorIds: merged.variants.map((variant) => variant.colorId),
      }).observedVariantCoverage,
      "partial",
    );
  });

  it("collapses a duplicate color identity to one attempt", () => {
    const plan = planSfraColorRecovery({
      sourceId: "breal",
      familyId: "3612519291009",
      knownColors: [
        { id: "622", name: "VERT KAKI", publicUrl: "https://www.breal.net/jupe-vert-kaki-femme-36125192910090622.html" },
        { id: "622", name: "VERT KAKI", publicUrl: "https://www.breal.net/jupe-vert-kaki-femme-36125192910090622.html?utm_source=ad" },
      ],
      observedColorIds: [],
    });
    assert.equal(plan.requestCount, 1);
    assert.equal(plan.outcomes.filter((outcome) => outcome.code === "duplicate_identity").length, 1);
    assert.equal(plan.attempts[0]?.url.includes("utm_"), false);
  });

  it("keeps option and length identity when a later batch adds one color", () => {
    const first: VariantEvidence[] = [
      { colorId: "6115", optionId: "36", lengthId: "R", state: "AVAILABLE", observedAt: "2026-12-10T20:31:31.577Z" },
      { colorId: "6115", optionId: "38", lengthId: "R", state: "UNAVAILABLE", observedAt: "2026-12-10T20:31:31.577Z" },
    ];
    const second: VariantEvidence[] = [
      { colorId: "5932", optionId: "36", lengthId: "R", state: "AVAILABLE", observedAt: "2026-12-10T20:31:40.000Z" },
    ];
    const held = mergeVariantEvidence(first, second);
    const recovered = mergeRecoveredColorVariants({
      existing: held,
      colorId: "5465",
      reachable: true,
      pageColorId: "5465",
      pageVariants: [{ colorId: "5465", optionId: "36", lengthId: "R", state: "AVAILABLE" }],
    });
    assert.equal(recovered.code, "recovered");
    assert.deepEqual(
      recovered.variants.map((variant) => `${variant.colorId}:${variant.optionId}:${variant.lengthId}`),
      ["5465:36:R", "5932:36:R", "6115:36:R", "6115:38:R"],
    );
    const mismatch = mergeRecoveredColorVariants({
      existing: held,
      colorId: "6119",
      reachable: true,
      pageColorId: "5529",
      pageVariants: [{ colorId: "5529", optionId: "36", state: "AVAILABLE" }],
    });
    assert.equal(mismatch.code, "identity_mismatch");
    assert.equal(mismatch.variants.some((variant) => variant.colorId === "6119"), false);
    assert.equal(mismatch.variants.some((variant) => variant.colorId === "5529"), false);
  });

  it("stops scheduling once the attempt limit is spent", () => {
    const colors = ["5465", "5529", "6119", "622", "3061"].map((id) => ({
      id,
      name: id,
      publicUrl: `https://www.breal.net/jupe-femme-3612515272019${id.padStart(4, "0")}.html`,
    }));
    const plan = planSfraColorRecovery({
      sourceId: "breal",
      familyId: "3612515272019",
      knownColors: colors,
      observedColorIds: [],
      attemptLimit: SFRA_COLOR_RECOVERY_ATTEMPT_LIMIT,
    });
    assert.equal(SFRA_COLOR_RECOVERY_ATTEMPT_LIMIT, 4);
    assert.equal(plan.requestCount, 4);
    assert.equal(plan.outcomes.filter((outcome) => outcome.code === "attempt_limit").length, 1);
    const spent = planSfraColorRecovery({
      sourceId: "breal",
      familyId: "3612515272019",
      knownColors: colors,
      observedColorIds: [],
      priorAttempts: 4,
    });
    assert.equal(spent.requestCount, 0);
    assert.equal(spent.outcomes.every((outcome) => outcome.code === "attempt_limit"), true);
  });
});

describe("M6.7B canonical product links", () => {
  const cases: Array<[string, string, string, string | null]> = [
    ["toscane", "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm", "9330", null],
    ["armand-thiery", "https://www.armandthiery.fr/fr/robes/armand-thiery-femme/robe-courte-col-mao-p-3490-coul-14.htm", "3490", null],
    ["bonobo", "https://www.bonoboplanet.com/robe-fluide-col-v-sans-manches-noir-femme-36125282820370866.html", "3612528282037", null],
    ["breal", "https://www.breal.net/jupe-vert-kaki-femme-36125112720294897.html", "3612511272029", null],
    ["cache-cache", "https://www.cache-cache.fr/jean-wide-leg-taille-haute-femme-36125331610060238.html", "3612533161006", null],
    ["pamela-scott", "https://www.pamelascott.com/products/annette-wrap-midi-dress", "101", null],
  ];

  it("accepts one absolute product URL per registered retailer", () => {
    for (const [sourceId, url, familyId] of cases) {
      const link = canonicalProductLink(sourceId, url, familyId);
      assert.equal(link.state, "product", sourceId);
      if (link.state === "product") {
        assert.equal(link.url, url);
        assert.equal(link.check, "static");
      }
    }
  });

  it("keeps a variant query, strips tracking, and rejects a category or foreign host", () => {
    const kept = canonicalProductLink(
      "pamela-scott",
      "https://www.pamelascott.com/products/annette-wrap-midi-dress?variant=1001&utm_source=mail",
      "101",
    );
    assert.equal(kept.state, "product");
    if (kept.state === "product") {
      assert.equal(kept.url, "https://www.pamelascott.com/products/annette-wrap-midi-dress?variant=1001");
    }
    assert.equal(
      canonicalProductLink("breal", "https://www.breal.net/jupes-femme-sc_010400", "3612511272029").state,
      "rejected",
    );
    assert.equal(
      canonicalProductLink("toscane", "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm", "9330").state,
      "rejected",
    );
    assert.equal(
      canonicalProductLink("armand-thiery", "https://www.armandthiery.fr/fr/femme/robes-c-18-page-2.htm", "3490").state,
      "rejected",
    );
    assert.equal(
      canonicalProductLink("pamela-scott", "https://www.pamelascott.com/collections/dresses", "101").state,
      "rejected",
    );
    const foreign = canonicalProductLink(
      "breal",
      "https://www.bonoboplanet.com/robe-noir-femme-36125282820370866.html",
      "3612528282037",
    );
    assert.equal(foreign.state, "rejected");
    if (foreign.state === "rejected") assert.equal(foreign.reason, "wrong_origin");
    const mismatch = canonicalProductLink(
      "bonobo",
      "https://www.bonoboplanet.com/robe-noir-femme-36125282820370866.html",
      "3612511272029",
    );
    assert.equal(mismatch.state, "rejected");
    if (mismatch.state === "rejected") assert.equal(mismatch.reason, "identity_mismatch");
    const malformed = canonicalProductLink(
      "pamela-scott",
      "https://www.pamelascott.com/products/annette-wrap-midi-dress?&variant=1001",
      "101",
    );
    assert.equal(malformed.state, "rejected");
    if (malformed.state === "rejected") assert.equal(malformed.reason, "malformed_query");
    const denied = canonicalProductLink(
      "breal",
      "https://www.breal.net/on/demandware.store/Sites-BRL_FR_SFRA-Site/fr_FR/Product-Variation?dwvar_1_color=100",
      "1",
    );
    assert.equal(denied.state, "rejected");
    if (denied.state === "rejected") assert.equal(denied.reason, "hard_denied");
  });
});

describe("M6.7B Shopify price range", () => {
  function shopify(id: number, variants: Array<{ id: number; price?: string; compareAt?: string; available?: boolean | null }>) {
    return normalizeShopifyProduct(
      {
        id,
        handle: `dress-${id}`,
        title: `Dress ${id}`,
        options: [{ name: "Color" }, { name: "Size" }],
        variants: variants.map((variant) => ({
          id: variant.id,
          option1: "Black",
          option2: "8",
          available: variant.available === undefined ? true : variant.available,
          price: variant.price ?? "69.99",
          compare_at_price: variant.compareAt ?? "0.00",
        })),
      },
      PAMELA_SCOTT_SHOPIFY,
    );
  }

  it("keeps one confirmed price when every variant matches", () => {
    const same = shopify(101, [
      { id: 1, price: "69.99", compareAt: "79.99" },
      { id: 2, price: "69.99", compareAt: "0.00" },
    ]);
    assert.equal(same?.sharedPriceAmount, "69.99");
    assert.deepEqual(same?.priceEvidence, { kind: "single", amount: "69.99" });
    assert.equal(same?.sharedCompareAtAmount, null);
    const record = product({
      familyId: "101",
      url: "https://www.pamelascott.com/products/dress-101",
      price: "69.99",
    });
    assert.equal(record.payload.price?.amount, "69.99");
    assert.equal(record.payload.price?.minAmount, undefined);
    assert.equal(readingFor(record)?.price.status, "initial");
    assert.equal(readingFor(record)?.price.amount, "69.99");
  });

  it("stores a min and max when variant prices differ and ignores compare-at", () => {
    const split = shopify(103, [
      { id: 1, price: "59.99", compareAt: "79.99" },
      { id: 2, price: "49.99", compareAt: "59.99" },
    ]);
    assert.equal(split?.sharedPriceAmount, null);
    assert.deepEqual(split?.priceEvidence, { kind: "range", minAmount: "49.99", maxAmount: "59.99" });
    assert.notEqual(split?.priceEvidence.kind === "range" ? split.priceEvidence.maxAmount : null, "79.99");
    const record = product({
      familyId: "103",
      url: "https://www.pamelascott.com/products/dress-103",
      price: null,
      span: split?.priceEvidence.kind === "range" ? split.priceEvidence : null,
    });
    assert.equal(record.payload.price?.amount, null);
    assert.equal(record.payload.price?.minAmount, "49.99");
    assert.equal(record.payload.price?.maxAmount, "59.99");
    assert.equal(record.payload.price?.currency, "EUR");
    const reading = readingFor(record);
    assert.equal(reading?.price.status, "range");
    assert.equal(reading?.price.amount, null);
    assert.equal(reading?.productUrl, "https://www.pamelascott.com/products/dress-103");
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: reading!,
        copy: getTenantMessages("en").monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(html, /data-price-range="true"/);
    assert.match(html, /49\.99–59\.99 EUR/);
    assert.doesNotMatch(html, /79\.99/);
  });

  it("leaves a gap, a zero compare-at, or a missing currency unavailable", () => {
    const gap = shopify(104, [
      { id: 1, price: "30.00" },
      { id: 2, price: "" },
    ]);
    assert.equal(gap?.priceEvidence.kind, "unavailable");
    assert.equal(shopifyPositivePrice("0.00"), null);
    const bare = product({
      familyId: "104",
      url: "https://www.pamelascott.com/products/dress-104",
      price: null,
      currency: null,
      span: { minAmount: "30.00", maxAmount: "40.00" },
    });
    assert.equal(bare.payload.price?.amount, null);
    assert.equal(bare.payload.price?.minAmount, undefined);
    assert.equal(readingFor(bare)?.price.status, "missing");
  });

  it("compares single prices and refuses to treat a range as the same representation", () => {
    const earlier = product({
      familyId: "101",
      url: "https://www.pamelascott.com/products/dress-101",
      price: "69.99",
      at: PRIOR,
      cycle: "2026-W49",
    });
    const later = product({
      familyId: "101",
      url: "https://www.pamelascott.com/products/dress-101",
      price: "59.99",
      prior: earlier,
    });
    assert.equal(later.payload.price?.comparable, true);
    assert.equal(later.payload.price?.direction, "reduced");
    assert.equal(later.payload.price?.priorAmount, "69.99");
    assert.equal(readingFor(later, earlier)?.price.status, "comparable");
    const ranged = product({
      familyId: "103",
      url: "https://www.pamelascott.com/products/dress-103",
      price: null,
      span: { minAmount: "49.99", maxAmount: "59.99" },
      prior: earlier,
    });
    assert.equal(ranged.payload.price?.comparable, false);
    assert.equal(ranged.payload.price?.direction, null);
    assert.equal(ranged.payload.price?.priorAmount, null);
    const priorRange = product({
      familyId: "103",
      url: "https://www.pamelascott.com/products/dress-103",
      price: null,
      span: { minAmount: "59.99", maxAmount: "69.99" },
      at: PRIOR,
      cycle: "2026-W49",
    });
    const nextRange = product({
      familyId: "103",
      url: "https://www.pamelascott.com/products/dress-103",
      price: null,
      span: { minAmount: "49.99", maxAmount: "59.99" },
      prior: priorRange,
    });
    assert.equal(nextRange.payload.price?.comparable, true);
    assert.equal(nextRange.payload.price?.direction, "reduced");
    assert.equal(nextRange.payload.price?.priorMinAmount, "59.99");
    assert.equal(nextRange.payload.price?.priorMaxAmount, "69.99");
    const opposed = applyWeeklyPriceSpan(
      comparePrice({
        amount: null,
        currency: "EUR",
        acquiredAt: NOW,
        origin: "observed",
        currentCategoryKeys: [KEY],
        currentComplete: true,
        prior: priorRange,
      }),
      { minAmount: "49.99", maxAmount: "79.99" },
      { currency: "EUR", currentCategoryKeys: [KEY], currentComplete: true, prior: priorRange },
    );
    assert.equal(opposed.comparable, false);
    assert.equal(opposed.direction, null);
    const historical = product({
      familyId: "101",
      url: "https://www.pamelascott.com/products/dress-101",
      price: "69.99",
    });
    assert.equal(historical.payload.price?.minAmount, undefined);
    assert.equal(historical.payload.price?.amount, "69.99");
  });
});

describe("M6.7B telemetry non-regression", () => {
  it("still reads a server economics snapshot and does not record browser HTTP", () => {
    const ledger = createAcquisitionEconomicsLedger();
    ledger.recordHttp({ purpose: "product_detail", attempts: 1, successes: 1, failures: 0, retry: false, durationMs: 10 });
    const reading = readAcquisitionTelemetry(ledger.snapshot());
    assert.equal(reading.serverHttp, "RECORDED");
    assert.equal(reading.browserHttp, "NOT_APPLICABLE");
    assert.equal(reading.additionalColorRequests, "ZERO");
    assert.equal(reading.productDetailRequests, 1);
  });
});
