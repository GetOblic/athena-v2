/**
 * M11.3A compact colour-label retention and named colour intelligence.
 * Synthetic fixtures only. Not genuine production validation.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { CommercialCardBadges } from "../../components/monitor/CommercialCardBadges";
import { CommercialIndicators } from "../../components/monitor/CommercialIndicators";
import { commercialCardFaceBadges } from "../../lib/monitor/commercialCardPresentation";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import { en } from "../../lib/tenantI18n/messages/en";
import {
  colourAvailabilityOf,
  colourSetEvolution,
  persistentVariantUnavailability,
  repeatedAvailabilityCycles,
} from "../../services/monitor/commercialWeakSignals";
import { familyReadingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { normalizeShopifyProduct } from "../../services/monitor/shopifyProduct";
import { PAMELA_SCOTT_SHOPIFY } from "../../services/monitor/shopifyConfig";
import {
  parseSolusquareProduct,
  trustworthyColourLabel,
} from "../../services/monitor/solusquareProduct";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { readBrowserFamilyEvidence } from "../../services/monitor/wsi/browserCompanionEvidence";
import type { WeeklyCycleGroup } from "../../services/monitor/wsi/commercialProjection";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  compactColourLabels,
  isoWeekCycleKey,
  qualifyWeeklyRecordForPersistence,
  weeklyPayloadByteMeasurements,
  weeklyProductFromObserved,
  withoutOptionalDescriptiveEnrichment,
  type WeeklyColourLabelMap,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const CATEGORY = categoryKeyFromUrl(PANTALONS);
const FAMILY = "colour-01";
const URL = "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-colour-01-coul-12.htm";
const EARLIER = "2026-12-01T08:00:00.000Z";
const PRIOR = "2026-12-08T08:00:00.000Z";
const CURRENT = "2026-12-15T08:00:00.000Z";

function variants(
  rows: Array<{
    colorId: string;
    optionId: string;
    state: WeeklyVariantFact["state"];
    size?: string;
  }>,
): WeeklyVariantFact[] {
  return rows.map((row) => ({
    optionId: row.optionId,
    ref: null,
    colorId: row.colorId,
    state: row.state,
    ...(row.size ? { size: row.size } : {}),
  }));
}

function observed(input: {
  acquiredAt: string;
  colorIds: string[];
  variants: WeeklyVariantFact[];
  colorLabels?: WeeklyColourLabelMap | null;
  familyId?: string;
  sourceId?: string;
  coverageStatus?: "complete" | "partial";
  organizationId?: string | null;
  prior?: WeeklyProductRecord | null;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: `syn-${input.familyId ?? FAMILY}-${input.acquiredAt}`,
    sourceId: SOURCE,
    registeredSourceId: input.sourceId ?? "toscane",
    familyId: input.familyId ?? FAMILY,
    canonicalUrl: URL,
    cycleKey: isoWeekCycleKey(input.acquiredAt),
    acquiredAt: input.acquiredAt,
    categoryKeys: [CATEGORY],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: input.colorIds,
    colorLabels: input.colorLabels,
    priceAmount: "69.00",
    currency: "EUR",
    variantRows: null,
    variants: input.variants,
    organizationId: input.organizationId ?? null,
    popularity: null,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

function group(overrides: Partial<WeeklyCycleGroup> = {}): WeeklyCycleGroup {
  return {
    registeredSourceId: "toscane",
    retailer: "Toscane",
    allowedCategoryKeys: [CATEGORY],
    current: [],
    previous: [],
    earlier: [],
    ...overrides,
  };
}

function commercial(overrides: Partial<CommercialReading> = {}): CommercialReading {
  return {
    sourceId: "toscane",
    retailer: "Toscane",
    productUrl: URL,
    observedAt: CURRENT,
    cycle: "compared",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 2 },
    assortment: { status: "unchanged", added: 0, removed: 0 },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 1,
      unavailable: 1,
      unknown: 0,
      conflicting: 0,
    },
    popularity: [],
    price: {
      status: "initial",
      amount: "69.00",
      currency: "EUR",
      priorAmount: null,
      direction: null,
      origin: "observed",
    },
    ...overrides,
  };
}

describe("M11.3A colour-label retention", () => {
  it("propagates Solusquare colorLbl once per stable colour identity", () => {
    const parsed = parseSolusquareProduct(
      `<html><body><ul>
        <li id="p9330-12" data-params="{ colorID: '12', colorLbl: 'ANTHRACITE' }">ANTHRACITE</li>
        <li id="p9330-14" data-params="{ colorID: '14', colorLbl: 'MARINE' }">MARINE</li>
        <li data-cID="12" class="btn btn-default" data-params="{ optionID: 36, ref: 'R36' }">36</li>
        <li data-cID="14" class="btn btn-default no_stock" data-params="{ optionID: 38, ref: 'R38' }">38</li>
      </ul></body></html>`,
      "https://www.toscane-boutique.fr/fr/p-9330-coul-12.htm",
      CURRENT,
    );
    assert.deepEqual(parsed.colours, [
      { id: "12", label: "ANTHRACITE" },
      { id: "14", label: "MARINE" },
    ]);
    const record = weeklyProductFromObserved({
      id: "syn-propagate",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: URL,
      cycleKey: isoWeekCycleKey(CURRENT),
      acquiredAt: CURRENT,
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      colorIds: ["12", "14"],
      colourReadings: parsed.colours,
      priceAmount: "69.00",
      currency: "EUR",
      variantRows: parsed.variants,
      popularity: null,
      prior: null,
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.deepEqual(record.payload.colors?.ids, ["12", "14"]);
    assert.deepEqual(record.payload.colorLabels, { "12": "ANTHRACITE", "14": "MARINE" });
    assert.equal(record.payload.variants?.[0]?.colorId, "12");
    assert.equal(record.payload.variants?.[0]?.size, "36");
    assert.equal("colorLbl" in (record.payload.variants?.[0] ?? {}), false);
    assert.doesNotThrow(() => assertWeeklyRecord(record));
  });

  it("omits missing, conflicting, invalid, and markup-bearing labels", () => {
    assert.equal(trustworthyColourLabel(""), null);
    assert.equal(trustworthyColourLabel("ANTHRACITE"), "ANTHRACITE");
    assert.equal(trustworthyColourLabel("<b>NOIR</b>"), null);
    assert.equal(trustworthyColourLabel("x".repeat(81)), null);
    assert.deepEqual(
      compactColourLabels({
        colorIds: ["12", "14", "2"],
        readings: [
          { id: "12", label: "ANTHRACITE" },
          { id: "12", label: "NOIR" },
          { id: "14", label: "" },
          { id: "2", label: "BLANC" },
        ],
      }),
      { "2": "BLANC" },
    );
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE" }]),
      colorLabels: { "12": "ANTHRACITE" },
    });
    record.payload.colorLabels = { "12": "<ANTHRACITE>" };
    assert.throws(() => assertWeeklyRecord(record));
  });

  it("does not duplicate Shopify colour names already retained as identities", () => {
    const product = normalizeShopifyProduct(
      {
        id: 101,
        handle: "annette-wrap-midi-dress",
        title: "Annette Wrap Midi Dress",
        options: [{ name: "Color" }, { name: "Size" }],
        variants: [
          { id: 1001, option1: "Wine", option2: "8", available: true, price: "69.99" },
          { id: 1002, option1: "Black", option2: "10", available: false, price: "69.99" },
        ],
      },
      PAMELA_SCOTT_SHOPIFY,
    );
    const record = weeklyProductFromObserved({
      id: "syn-shopify",
      sourceId: SOURCE,
      registeredSourceId: "pamela-scott",
      familyId: "101",
      canonicalUrl: "https://www.pamelascott.com/products/annette-wrap-midi-dress",
      cycleKey: isoWeekCycleKey(CURRENT),
      acquiredAt: CURRENT,
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      colorIds: product?.colorIds ?? null,
      priceAmount: "69.99",
      currency: "EUR",
      variantRows: product?.variantRows ?? null,
      popularity: null,
      prior: null,
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.deepEqual(record.payload.colors?.ids, ["Black", "Wine"]);
    assert.equal(record.payload.colorLabels, undefined);
    assert.equal(colourAvailabilityOf(record).find((reading) => reading.label === "Wine")?.observed, 1);
  });

  it("preserves qualified colour labels when a stored weekly row is reused", () => {
    const stored = observed({
      acquiredAt: CURRENT,
      colorIds: ["12", "14"],
      variants: variants([
        { colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" },
        { colorId: "14", optionId: "36", state: "UNAVAILABLE", size: "36" },
      ]),
      colorLabels: { "12": "ANTHRACITE", "14": "MARINE" },
    });
    const reused = weeklyProductFromObserved({
      id: "syn-reuse",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: URL,
      cycleKey: isoWeekCycleKey(CURRENT),
      acquiredAt: CURRENT,
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      colorIds: stored.payload.colors?.ids ?? null,
      colorLabels: stored.payload.colorLabels,
      priceAmount: "69.00",
      currency: "EUR",
      variantRows: null,
      variants: stored.payload.variants,
      popularity: null,
      prior: null,
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.deepEqual(reused.payload.colorLabels, { "12": "ANTHRACITE", "14": "MARINE" });
    assert.equal(reused.payload.variants?.[0]?.size, "36");
    assert.equal(reused.observationOutcome, "observed");
  });

  it("keeps historical payloads without colour labels valid", () => {
    const historical = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE" }]),
    });
    assert.equal(historical.payload.colorLabels, undefined);
    assert.doesNotThrow(() => assertWeeklyRecord(historical));
    assert.equal(colourAvailabilityOf(historical)[0]?.label, null);
  });

  it("does not treat a changed colour label as assortment expansion", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE" }]),
      colorLabels: { "12": "ANTHRACITE" },
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE" }]),
      colorLabels: { "12": "GRAPHITE" },
      prior,
    });
    const evolution = colourSetEvolution(prior, current);
    assert.equal(evolution.status, "qualified");
    assert.equal(evolution.added, 0);
    assert.equal(evolution.removed, 0);
    assert.equal(colourAvailabilityOf(current)[0]?.label, "GRAPHITE");
  });
});

describe("M11.3A named colour intelligence", () => {
  it("reads qualified named colour availability without exposing opaque identifiers", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["12", "14"],
      variants: variants([
        { colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" },
        { colorId: "12", optionId: "38", state: "UNAVAILABLE", size: "38" },
        { colorId: "14", optionId: "36", state: "AVAILABLE", size: "36" },
        { colorId: "14", optionId: "38", state: "AVAILABLE", size: "38" },
      ]),
      colorLabels: { "12": "ANTHRACITE", "14": "MARINE" },
    });
    const readings = colourAvailabilityOf(record);
    assert.equal(readings.find((reading) => reading.label === "ANTHRACITE")?.availableOfTotal?.available, 1);
    assert.equal(readings.find((reading) => reading.label === "ANTHRACITE")?.availableOfTotal?.total, 2);
    assert.equal(readings.some((reading) => reading.label === "12"), false);
  });

  it("names colour additions and removals from the observation that retained the label", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["12", "14"],
      variants: variants([
        { colorId: "12", optionId: "36", state: "AVAILABLE" },
        { colorId: "14", optionId: "36", state: "AVAILABLE" },
      ]),
      colorLabels: { "12": "ANTHRACITE", "14": "MARINE" },
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["12", "2"],
      variants: variants([
        { colorId: "12", optionId: "36", state: "AVAILABLE" },
        { colorId: "2", optionId: "36", state: "AVAILABLE" },
      ]),
      colorLabels: { "12": "ANTHRACITE", "2": "BLANC" },
      prior,
    });
    const evolution = colourSetEvolution(prior, current);
    assert.deepEqual(evolution.addedLabels, ["BLANC"]);
    assert.deepEqual(evolution.removedLabels, ["MARINE"]);
  });

  it("does not assign current colour labels to historical unlabelled observations", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "UNAVAILABLE", size: "36" }]),
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" }]),
      colorLabels: { "12": "ANTHRACITE" },
      prior,
    });
    assert.equal(colourAvailabilityOf(prior)[0]?.label, null);
    assert.equal(colourSetEvolution(prior, current).removedLabels, undefined);
  });

  it("adds colour context to named size persistence when current labels exist", () => {
    const labeled = (
      acquiredAt: string,
      prior: WeeklyProductRecord | null,
      state: WeeklyVariantFact["state"],
    ) =>
      observed({
        acquiredAt,
        colorIds: ["12"],
        variants: variants([{ colorId: "12", optionId: "36", state, size: "M" }]),
        colorLabels: { "12": "ANTHRACITE" },
        prior,
      });
    const earlier = labeled(EARLIER, null, "UNAVAILABLE");
    const prior = labeled(PRIOR, earlier, "UNAVAILABLE");
    const current = labeled(CURRENT, prior, "UNAVAILABLE");
    assert.deepEqual(persistentVariantUnavailability(earlier, prior, current), {
      unavailableCount: 1,
      observationCount: 3,
      labels: ["ANTHRACITE / M"],
    });
    const recoveredEarlier = labeled(EARLIER, null, "AVAILABLE");
    const recoveredPrior = labeled(PRIOR, recoveredEarlier, "UNAVAILABLE");
    const recoveredCurrent = labeled(CURRENT, recoveredPrior, "AVAILABLE");
    assert.deepEqual(repeatedAvailabilityCycles(recoveredEarlier, recoveredPrior, recoveredCurrent)?.labels, [
      "ANTHRACITE / M",
    ]);
  });
});

describe("M11.3A isolation, capacity fallback, and presentation", () => {
  it("keeps named colour readings inside the selected organization", async () => {
    const store = createMemoryMonitorStore();
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["12", "14"],
      variants: variants([
        { colorId: "12", optionId: "36", state: "AVAILABLE" },
        { colorId: "14", optionId: "36", state: "UNAVAILABLE" },
      ]),
      colorLabels: { "12": "ANTHRACITE", "14": "MARINE" },
      organizationId: ORG_A,
    });
    await store.saveWeeklyIndicator(current);
    const own = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, ORG_A);
    const foreign = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, ORG_B);
    const publicRows = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, null);
    assert.equal(own.length, 1);
    assert.equal(own[0]?.recordKind === "product" ? own[0].payload.colorLabels?.["12"] : null, "ANTHRACITE");
    assert.equal(foreign.length, 0);
    assert.equal(publicRows.length, 0);
    const visible = familyReadingsFromWeeklyCycles([
      group({ current: own.filter((row): row is WeeklyProductRecord => row.recordKind === "product") }),
    ]);
    assert.equal(visible[0]?.reading.colourAvailability?.[0]?.label, "ANTHRACITE");
  });

  it("retains enrichment within capacity and falls back without dropping mandatory evidence", () => {
    const enriched = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" }]),
      colorLabels: { "12": "ANTHRACITE" },
    });
    const retained = qualifyWeeklyRecordForPersistence(enriched);
    assert.equal(retained.enrichment, "retained");
    assert.equal(retained.record.recordKind === "product" ? retained.record.payload.colorLabels?.["12"] : null, "ANTHRACITE");

    const near = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" }]),
      colorLabels: { "12": "ANTHRACITE" },
    });
    const mandatory = withoutOptionalDescriptiveEnrichment(near);
    mandatory.payload.colors = {
      ids: ["x"],
      count: 1,
      acquiredAt: CURRENT,
      origin: "observed",
    };
    while (weeklyPayloadByteMeasurements(mandatory.payload).sqlCompatibleUpperBound < WEEKLY_PAYLOAD_MAX_BYTES) {
      mandatory.payload.colors.ids[0] = `${mandatory.payload.colors.ids[0]}x`;
    }
    while (
      weeklyPayloadByteMeasurements(mandatory.payload).sqlCompatibleUpperBound > WEEKLY_PAYLOAD_MAX_BYTES &&
      mandatory.payload.colors.ids[0]!.length > 1
    ) {
      mandatory.payload.colors.ids[0] = mandatory.payload.colors.ids[0]!.slice(0, -1);
    }
    near.payload.colors = {
      ...mandatory.payload.colors,
      ids: [...mandatory.payload.colors.ids],
    };
    near.payload.colorLabels = { [`${mandatory.payload.colors.ids[0]}`]: "ANTHRACITE" };
    assert.equal(weeklyPayloadByteMeasurements(mandatory.payload).sqlCompatibleUpperBound <= WEEKLY_PAYLOAD_MAX_BYTES, true);
    assert.equal(weeklyPayloadByteMeasurements(near.payload).sqlCompatibleUpperBound > WEEKLY_PAYLOAD_MAX_BYTES, true);
    const fallback = qualifyWeeklyRecordForPersistence(near);
    assert.equal(fallback.enrichment, "withheld");
    assert.equal(fallback.diagnostic?.reason, "optional_enrichment_capacity");
    assert.equal(fallback.diagnostic?.outcome, "mandatory_candidate_selected");
    assert.equal(fallback.record.recordKind === "product" ? fallback.record.payload.colorLabels : "missing", undefined);
    assert.equal(fallback.record.recordKind === "product" ? fallback.record.payload.variants?.[0]?.size : "missing", undefined);
    assert.equal(fallback.record.recordKind === "product" ? fallback.record.payload.price?.amount : null, "69.00");
    assert.equal(fallback.record.coverageStatus, "complete");
    assert.doesNotThrow(() => assertWeeklyRecord(fallback.record));

    const invalid = observed({
      acquiredAt: CURRENT,
      colorIds: ["12"],
      variants: variants([{ colorId: "12", optionId: "36", state: "AVAILABLE", size: "36" }]),
      colorLabels: { "12": "ANTHRACITE" },
    });
    invalid.payload.colors = {
      ids: ["x".repeat(WEEKLY_PAYLOAD_MAX_BYTES)],
      count: 1,
      acquiredAt: CURRENT,
      origin: "observed",
    };
    invalid.payload.colorLabels = { ["x".repeat(WEEKLY_PAYLOAD_MAX_BYTES)]: "ANTHRACITE" };
    assert.throws(() => qualifyWeeklyRecordForPersistence(invalid));
  });

  it("renders named colour readings and keeps the three-badge cap", () => {
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          colourEvolution: {
            status: "qualified",
            added: 1,
            removed: 1,
            addedLabels: ["BLANC"],
            removedLabels: ["MARINE"],
          },
          colourAvailability: [
            {
              label: "ANTHRACITE",
              observed: 2,
              available: 1,
              unavailable: 1,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 1, total: 2 },
            },
          ],
          variantPersistence: {
            unavailableCount: 1,
            observationCount: 3,
            labels: ["ANTHRACITE / M"],
          },
        }),
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(html, /ANTHRACITE — 1 of 2 options available/);
    assert.match(html, /Colour added: BLANC/);
    assert.match(html, /Colour removed: MARINE/);
    assert.match(html, /ANTHRACITE \/ M: unavailable in 3 comparable weekly observations\./);
    assert.doesNotMatch(html, /optionId|colorId|familyId|payload_too_large|32768/);
    const badges = commercialCardFaceBadges({
      commercial: commercial({
        colourAvailability: [
          {
            label: "ANTHRACITE",
            observed: 2,
            available: 1,
            unavailable: 1,
            unknown: 0,
            conflicting: 0,
            coverage: "established",
            availableOfTotal: { available: 1, total: 2 },
          },
        ],
      }),
    });
    assert.equal(badges.length <= 3, true);
    const markup = renderToStaticMarkup(
      createElement(CommercialCardBadges, {
        commercial: commercial(),
        copy: en.monitor.intelligence.cardFace,
      }),
    );
    assert.doesNotMatch(markup, /ANTHRACITE/);
  });

  it("does not expand private browser acquisition to accept colour labels", () => {
    assert.throws(() =>
      readBrowserFamilyEvidence(
        { variants: [{ colorId: "5260", optionId: "36", state: "AVAILABLE", colorLbl: "NOIR" }] },
        "breal",
      ),
    );
    const accepted = readBrowserFamilyEvidence(
      { variants: [{ colorId: "5260", optionId: "36", state: "AVAILABLE" }] },
      "breal",
    );
    assert.equal(accepted?.variants[0]?.colorId, "5260");
  });

  it("keeps Pamela Scott default catalogue position withheld", () => {
    const acquisition = readFileSync("services/monitor/wsi/weeklyAcquisition.ts", "utf8");
    assert.match(acquisition, /if \(input\.registeredSourceId === "toscane"\)/);
    assert.doesNotMatch(acquisition, /registeredSourceId === "pamela-scott"[\s\S]{0,200}defaultWalk/);
  });
});
