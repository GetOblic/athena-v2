/**
 * M11.3 compact size-label retention and named size intelligence.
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
  persistentVariantUnavailability,
  repeatedAvailabilityCycles,
  sizeAvailabilityOf,
  sizeRangeEvolution,
} from "../../services/monitor/commercialWeakSignals";
import { familyReadingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import { normalizeShopifyProduct } from "../../services/monitor/shopifyProduct";
import { PAMELA_SCOTT_SHOPIFY } from "../../services/monitor/shopifyConfig";
import { parseSolusquareProduct, trustworthySizeLabel } from "../../services/monitor/solusquareProduct";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { readBrowserFamilyEvidence } from "../../services/monitor/wsi/browserCompanionEvidence";
import type { WeeklyCycleGroup } from "../../services/monitor/wsi/commercialProjection";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  isoWeekCycleKey,
  resolveSolusquareVariants,
  variantIdentity,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const CATEGORY = categoryKeyFromUrl(PANTALONS);
const FAMILY = "size-01";
const URL = "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-size-01-coul-1.htm";
const EARLIER = "2026-12-01T08:00:00.000Z";
const PRIOR = "2026-12-08T08:00:00.000Z";
const CURRENT = "2026-12-15T08:00:00.000Z";

function variants(
  rows: Array<{
    colorId: string;
    optionId: string;
    state: WeeklyVariantFact["state"];
    size?: string;
    lengthId?: string;
  }>,
): WeeklyVariantFact[] {
  return rows.map((row) => ({
    optionId: row.optionId,
    ref: null,
    colorId: row.colorId,
    state: row.state,
    ...(row.size ? { size: row.size } : {}),
    ...(row.lengthId ? { lengthId: row.lengthId } : {}),
  }));
}

function observed(input: {
  acquiredAt: string;
  colorIds: string[];
  variants: WeeklyVariantFact[];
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
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "unchanged", added: 0, removed: 0 },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 1,
      unavailable: 3,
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

describe("M11.3 size-label retention", () => {
  it("propagates Solusquare source size labels onto weekly variants without replacing identities", () => {
    const parsed = parseSolusquareProduct(
      `<html><body><ul>
        <li data-cID="12" class="btn btn-default" data-params="{ optionID: 36, ref: 'R36' }">36</li>
        <li data-cID="12" class="btn btn-default no_stock" data-params="{ optionID: 38, ref: 'R38' }">38</li>
      </ul></body></html>`,
      "https://www.toscane-boutique.fr/fr/p-1-coul-12.htm",
      CURRENT,
    );
    assert.equal(parsed.variants[0]?.size, "36");
    assert.equal(parsed.variants[1]?.size, "38");
    const facts = resolveSolusquareVariants(parsed.variants);
    assert.equal(facts[0]?.optionId, "36");
    assert.equal(facts[0]?.colorId, "12");
    assert.equal(facts[0]?.size, "36");
    assert.equal(facts[1]?.size, "38");
    assert.equal(variantIdentity(facts[0]!), "12:36");
  });

  it("propagates Shopify source size labels and keeps variant identity", () => {
    const product = normalizeShopifyProduct(
      {
        id: 101,
        handle: "annette-wrap-midi-dress",
        title: "Annette Wrap Midi Dress",
        options: [{ name: "Color" }, { name: "Size" }],
        variants: [
          { id: 1001, option1: "Wine", option2: "8", available: true, price: "69.99" },
          { id: 1002, option1: "Wine", option2: "10", available: false, price: "69.99" },
        ],
      },
      PAMELA_SCOTT_SHOPIFY,
    );
    assert.equal(product?.variants[0]?.size, "8");
    assert.equal(product?.variantRows[0]?.size, "8");
    const facts = resolveSolusquareVariants(product?.variantRows ?? []);
    assert.equal(facts.find((fact) => fact.optionId === "1001")?.size, "8");
    assert.equal(facts.find((fact) => fact.optionId === "1002")?.size, "10");
    assert.equal(facts.find((fact) => fact.optionId === "1001")?.colorId, "Wine");
  });

  it("omits missing size labels and does not infer them from option identities", () => {
    const parsed = parseSolusquareProduct(
      `<html><body><ul>
        <li data-cID="12" class="btn btn-default" data-params="{ optionID: 36, ref: 'R36' }"></li>
      </ul></body></html>`,
      "https://www.toscane-boutique.fr/fr/p-1-coul-12.htm",
      CURRENT,
    );
    assert.equal(parsed.variants[0]?.size, undefined);
    const facts = resolveSolusquareVariants(parsed.variants);
    assert.equal(facts[0]?.optionId, "36");
    assert.equal(facts[0]?.size, undefined);
    const shopify = normalizeShopifyProduct(
      {
        id: 202,
        handle: "no-size",
        title: "No Size",
        options: [{ name: "Color" }],
        variants: [{ id: 2001, option1: "Navy", available: true, price: "40.00" }],
      },
      PAMELA_SCOTT_SHOPIFY,
    );
    assert.equal(shopify?.variantRows[0]?.size, undefined);
    assert.equal(trustworthySizeLabel(""), null);
    assert.equal(trustworthySizeLabel("36"), "36");
  });

  it("keeps historical payloads without size labels valid", () => {
    const historical = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    assert.equal(historical.payload.variants?.[0]?.size, undefined);
    assert.doesNotThrow(() => assertWeeklyRecord(historical));
    assert.deepEqual(sizeAvailabilityOf(historical), []);
    assert.equal(sizeRangeEvolution(null, historical).status, "initial");
  });

  it("does not merge distinct variants that share a display label", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "opt-a", state: "AVAILABLE", size: "M" },
        { colorId: "c1", optionId: "opt-b", state: "UNAVAILABLE", size: "M" },
      ]),
    });
    assert.equal(variantIdentity(record.payload.variants![0]!), "c1:opt-a");
    assert.equal(variantIdentity(record.payload.variants![1]!), "c1:opt-b");
    assert.deepEqual(sizeAvailabilityOf(record), []);
  });

  it("keeps length dimensions distinct from size labels", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", lengthId: "R", state: "AVAILABLE", size: "36" },
        { colorId: "c1", optionId: "36", lengthId: "L", state: "UNAVAILABLE", size: "36" },
      ]),
    });
    const readings = sizeAvailabilityOf(record);
    assert.equal(readings.length, 2);
    assert.deepEqual(
      readings.map((reading) => reading.label).sort(),
      ["36 · L", "36 · R"],
    );
    assert.equal(variantIdentity(record.payload.variants![0]!), "c1:36:R");
  });
});

describe("M11.3 named size availability and evolution", () => {
  const fourColourM = variants([
    { colorId: "c1", optionId: "M", state: "AVAILABLE", size: "M" },
    { colorId: "c2", optionId: "M", state: "UNAVAILABLE", size: "M" },
    { colorId: "c3", optionId: "M", state: "UNAVAILABLE", size: "M" },
    { colorId: "c4", optionId: "M", state: "UNAVAILABLE", size: "M" },
  ]);

  it("reads qualified named size availability as available of observed variants", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2", "c3", "c4"],
      variants: fourColourM,
    });
    assert.deepEqual(sizeAvailabilityOf(record), [
      {
        label: "M",
        observed: 4,
        available: 1,
        unavailable: 3,
        unknown: 0,
        conflicting: 0,
        coverage: "established",
        availableOfTotal: { available: 1, total: 4 },
      },
    ]);
  });

  it("keeps unknown and conflicting states out of a complete named share", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([
        { colorId: "c1", optionId: "M", state: "UNKNOWN", size: "M" },
        { colorId: "c2", optionId: "M", state: "CONFLICTING", size: "M" },
      ]),
    });
    const reading = sizeAvailabilityOf(record)[0];
    assert.equal(reading?.coverage, "partial");
    assert.equal(reading?.availableOfTotal, null);
    assert.equal(reading?.unknown, 1);
    assert.equal(reading?.conflicting, 1);
  });

  it("withholds a complete named share when the variant universe is incomplete", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([{ colorId: "c1", optionId: "M", state: "AVAILABLE", size: "M" }]),
    });
    const reading = sizeAvailabilityOf(record)[0];
    assert.equal(reading?.coverage, "partial");
    assert.equal(reading?.availableOfTotal, null);
  });

  it("does not invent named size intelligence from historical unlabelled rows", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1", "c2"],
      variants: variants([
        { colorId: "c1", optionId: "M", state: "AVAILABLE" },
        { colorId: "c2", optionId: "M", state: "AVAILABLE" },
      ]),
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2"],
      variants: variants([
        { colorId: "c1", optionId: "M", state: "AVAILABLE", size: "M" },
        { colorId: "c2", optionId: "M", state: "AVAILABLE", size: "M" },
      ]),
      prior,
    });
    assert.deepEqual(sizeAvailabilityOf(prior), []);
    assert.equal(sizeRangeEvolution(prior, current).status, "withheld");
  });

  it("reports added and removed sizes separately from availability loss", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE", size: "36" },
        { colorId: "c1", optionId: "38", state: "AVAILABLE", size: "38" },
      ]),
    });
    const added = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "AVAILABLE", size: "36" },
        { colorId: "c1", optionId: "38", state: "AVAILABLE", size: "38" },
        { colorId: "c1", optionId: "40", state: "AVAILABLE", size: "40" },
      ]),
      prior,
    });
    const addedEvolution = sizeRangeEvolution(prior, added);
    assert.equal(addedEvolution.status, "qualified");
    assert.equal(addedEvolution.addedSizes, 1);
    assert.equal(addedEvolution.removedSizes, 0);
    assert.equal(addedEvolution.addedVariants, 1);

    const removed = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE", size: "36" }]),
      prior,
    });
    const removedEvolution = sizeRangeEvolution(prior, removed);
    assert.equal(removedEvolution.removedSizes, 1);
    assert.equal(removedEvolution.removedVariants, 1);

    const unavailable = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([
        { colorId: "c1", optionId: "36", state: "UNAVAILABLE", size: "36" },
        { colorId: "c1", optionId: "38", state: "AVAILABLE", size: "38" },
      ]),
      prior,
    });
    const availabilityEvolution = sizeRangeEvolution(prior, unavailable);
    assert.equal(availabilityEvolution.removedSizes, 0);
    assert.equal(availabilityEvolution.changedAvailability, 1);
  });

  it("treats a changed display label as a label change rather than assortment expansion", () => {
    const prior = observed({
      acquiredAt: PRIOR,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE", size: "36" }]),
    });
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE", size: "S" }]),
      prior,
    });
    const evolution = sizeRangeEvolution(prior, current);
    assert.equal(evolution.status, "qualified");
    assert.equal(evolution.addedSizes, 0);
    assert.equal(evolution.removedSizes, 0);
    assert.equal(evolution.changedLabels, 1);
    assert.equal(evolution.addedVariants, 0);
    assert.equal(evolution.removedVariants, 0);
  });

  it("keeps M11.2 persistence rules and names sizes only from current retained labels", () => {
    const unlabeled = (acquiredAt: string, prior: WeeklyProductRecord | null) =>
      observed({
        acquiredAt,
        colorIds: ["c1"],
        variants: variants([{ colorId: "c1", optionId: "36", state: "UNAVAILABLE" }]),
        prior,
      });
    const earlier = unlabeled(EARLIER, null);
    const prior = unlabeled(PRIOR, earlier);
    const currentUnlabeled = unlabeled(CURRENT, prior);
    assert.deepEqual(persistentVariantUnavailability(earlier, prior, currentUnlabeled), {
      unavailableCount: 1,
      observationCount: 3,
    });

    const labeled = (acquiredAt: string, priorRecord: WeeklyProductRecord | null, state: WeeklyVariantFact["state"]) =>
      observed({
        acquiredAt,
        colorIds: ["c1"],
        variants: variants([{ colorId: "c1", optionId: "36", state, size: "36" }]),
        prior: priorRecord,
      });
    const labeledEarlier = labeled(EARLIER, null, "AVAILABLE");
    const labeledPrior = labeled(PRIOR, labeledEarlier, "UNAVAILABLE");
    const labeledCurrent = labeled(CURRENT, labeledPrior, "AVAILABLE");
    assert.equal(repeatedAvailabilityCycles(labeledEarlier, labeledPrior, labeledCurrent)?.variantCount, 1);
    assert.deepEqual(repeatedAvailabilityCycles(labeledEarlier, labeledPrior, labeledCurrent)?.labels, ["36"]);
    const e = labeled(EARLIER, null, "UNAVAILABLE");
    const p = labeled(PRIOR, e, "UNAVAILABLE");
    const c = labeled(CURRENT, p, "UNAVAILABLE");
    assert.deepEqual(persistentVariantUnavailability(e, p, c), {
      unavailableCount: 1,
      observationCount: 3,
      labels: ["36"],
    });
    assert.equal(persistentVariantUnavailability(e, p, labeled(CURRENT, p, "UNKNOWN")), null);
  });

  it("groups Shopify named sizes by source size label without using variant ids as labels", () => {
    const record = observed({
      acquiredAt: CURRENT,
      sourceId: "pamela-scott",
      colorIds: ["Wine", "Black"],
      variants: variants([
        { colorId: "Wine", optionId: "1001", state: "AVAILABLE", size: "8" },
        { colorId: "Black", optionId: "1003", state: "UNAVAILABLE", size: "8" },
        { colorId: "Wine", optionId: "1002", state: "UNAVAILABLE", size: "10" },
      ]),
    });
    const readings = sizeAvailabilityOf(record);
    assert.equal(readings.find((reading) => reading.label === "8")?.availableOfTotal?.available, 1);
    assert.equal(readings.find((reading) => reading.label === "8")?.availableOfTotal?.total, 2);
    assert.equal(readings.some((reading) => reading.label === "1001"), false);
  });
});

describe("M11.3 isolation, presentation, and compatibility", () => {
  it("keeps named size readings inside the selected organization", async () => {
    const store = createMemoryMonitorStore();
    const current = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1", "c2", "c3", "c4"],
      variants: variants([
        { colorId: "c1", optionId: "M", state: "AVAILABLE", size: "M" },
        { colorId: "c2", optionId: "M", state: "UNAVAILABLE", size: "M" },
        { colorId: "c3", optionId: "M", state: "UNAVAILABLE", size: "M" },
        { colorId: "c4", optionId: "M", state: "UNAVAILABLE", size: "M" },
      ]),
      organizationId: ORG_A,
    });
    await store.saveWeeklyIndicator(current);
    const own = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, ORG_A);
    const foreign = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, ORG_B);
    const publicRows = await store.listWeeklyProductIndicators(SOURCE, current.cycleKey, null);
    assert.equal(own.length, 1);
    assert.equal(own[0]?.recordKind === "product" ? own[0].payload.variants?.[0]?.size : null, "M");
    assert.equal(foreign.length, 0);
    assert.equal(publicRows.length, 0);
    const visible = familyReadingsFromWeeklyCycles([
      group({ current: own.filter((row): row is WeeklyProductRecord => row.recordKind === "product") }),
    ]);
    assert.equal(visible[0]?.reading.sizeAvailability?.[0]?.label, "M");
  });

  it("renders compact named size readings and keeps the three-badge cap", () => {
    const html = renderToStaticMarkup(
      createElement(CommercialIndicators, {
        reading: commercial({
          sizeAvailability: [
            {
              label: "M",
              observed: 4,
              available: 1,
              unavailable: 3,
              unknown: 0,
              conflicting: 0,
              coverage: "established",
              availableOfTotal: { available: 1, total: 4 },
            },
          ],
          sizeEvolution: {
            status: "qualified",
            addedSizes: 1,
            removedSizes: 0,
            addedVariants: 1,
            removedVariants: 0,
            changedAvailability: 0,
            changedLabels: 0,
          },
        }),
        copy: en.monitor.commercial,
        locale: "en",
      }),
    );
    assert.match(html, /M — 1 of 4 options available/);
    assert.match(html, /1 size added/);
    assert.doesNotMatch(html, /optionId|colorId|familyId/);
    const badges = commercialCardFaceBadges({
      commercial: commercial({
        sizeAvailability: [
          {
            label: "M",
            observed: 4,
            available: 1,
            unavailable: 3,
            unknown: 0,
            conflicting: 0,
            coverage: "established",
            availableOfTotal: { available: 1, total: 4 },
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
    assert.doesNotMatch(markup, /1\/4 available/);
  });

  it("does not expand private browser acquisition to accept size labels", () => {
    assert.throws(() =>
      readBrowserFamilyEvidence(
        { variants: [{ colorId: "5260", optionId: "36", state: "AVAILABLE", size: "36" }] },
        "breal",
      ),
    );
    const accepted = readBrowserFamilyEvidence(
      { variants: [{ colorId: "5260", optionId: "36", state: "AVAILABLE" }] },
      "breal",
    );
    assert.equal(accepted?.variants[0]?.size, undefined);
  });

  it("rejects oversized size labels and over-bound weekly payloads", () => {
    const record = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE", size: "36" }]),
    });
    record.payload.variants![0]!.size = "x".repeat(81);
    assert.throws(() => assertWeeklyRecord(record));
    const oversized = observed({
      acquiredAt: CURRENT,
      colorIds: ["c1"],
      variants: variants([{ colorId: "c1", optionId: "36", state: "AVAILABLE" }]),
    });
    oversized.payload.colors = {
      ids: ["x".repeat(WEEKLY_PAYLOAD_MAX_BYTES)],
      count: 1,
      acquiredAt: CURRENT,
      origin: "observed",
    };
    assert.throws(() => assertWeeklyRecord(oversized));
  });

  it("keeps Pamela Scott default catalogue position withheld and rejects JSON order as C01", () => {
    const acquisition = readFileSync("services/monitor/wsi/weeklyAcquisition.ts", "utf8");
    const shopify = readFileSync("services/monitor/shopifyAcquisition.ts", "utf8");
    assert.match(acquisition, /if \(input\.registeredSourceId === "toscane"\)/);
    assert.doesNotMatch(acquisition, /registeredSourceId === "pamela-scott"[\s\S]{0,200}defaultWalk/);
    assert.match(shopify, /const defaultOrder = uniqueCardOrder\(readShopifyProductCards\(document\.bodyText\)\)/);
    assert.match(shopify, /sort_by", BEST_SELLING/);
    const record = observed({
      acquiredAt: CURRENT,
      sourceId: "pamela-scott",
      colorIds: ["Wine"],
      variants: variants([{ colorId: "Wine", optionId: "1001", state: "AVAILABLE", size: "8" }]),
    });
    assert.equal(record.payload.defaultPosition, undefined);
  });
});
