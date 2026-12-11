/**
 * M6.7C L05. Deterministic W50/W51 fixtures for the five commercial indicators.
 * No live acquisition and no movement of the acquisition clock.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildMissingProductRecord,
  comparePrice,
  isoWeekCycleKey,
  missingFamilyIds,
  weeklyProductFromFailed,
  weeklyProductFromObserved,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";

const W50 = "2026-12-10T08:00:00.000Z";
const W51 = "2026-12-17T08:00:00.000Z";
const SOURCE = "44444444-4444-4444-8444-444444444444";
const CATEGORY = "fr/pantalons-c-6.htm";
const URL = "https://www.toscane-boutique.fr/fr/manteau.htm";

function variant(colorId: string, optionId: string, state: WeeklyVariantFact["state"]): WeeklyVariantFact {
  return { colorId, optionId, ref: null, state };
}

function rank(
  position: number,
  denominator: number,
  acquiredAt: string,
  granularity: WeeklyPopularityFact["granularity"] = "color_card",
): WeeklyPopularityFact {
  return {
    scopeKey: CATEGORY,
    position,
    denominator,
    granularity,
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: granularity === "product_card",
    representsVerifiedSales: false,
  };
}

function observed(input: {
  id: string;
  familyId?: string;
  cycleKey: string;
  acquiredAt: string;
  coverageStatus?: "complete" | "partial";
  colors?: string[];
  variants?: WeeklyVariantFact[];
  price?: string | null;
  currency?: string | null;
  span?: { minAmount: string; maxAmount: string } | null;
  popularity?: WeeklyPopularityFact[] | null;
  prior?: WeeklyProductRecord | null;
  url?: string;
}): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: input.id,
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: input.familyId ?? "family-coat",
    canonicalUrl: input.url ?? URL,
    cycleKey: input.cycleKey,
    acquiredAt: input.acquiredAt,
    categoryKeys: [CATEGORY],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: input.colors ?? ["navy"],
    priceAmount: input.price === undefined ? "80.00" : input.price,
    currency: input.currency === undefined ? "EUR" : input.currency,
    variantRows: [],
    variants: input.variants ?? [variant("navy", "38", "AVAILABLE")],
    popularity: input.popularity === undefined ? [rank(4, 20, input.acquiredAt)] : input.popularity,
    priceSpan: input.span ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

function project(current: WeeklyProductRecord[], previous: WeeklyProductRecord[] = [], earlier: WeeklyProductRecord[] = []) {
  return readingsFromWeeklyCycles([
    {
      registeredSourceId: "toscane",
      retailer: "Toscane",
      allowedCategoryKeys: [CATEGORY],
      current,
      previous,
      earlier,
    },
  ]);
}

describe("consecutive weekly indicator contract", () => {
  const prior = observed({
    id: "50505050-5050-4050-8050-505050505050",
    cycleKey: "2026-W50",
    acquiredAt: W50,
    colors: ["navy"],
    variants: [variant("navy", "38", "AVAILABLE")],
    price: "80.00",
    popularity: [rank(5, 20, W50)],
  });

  it("uses the ISO weeks of the fixtures and does not require a live W51 acquisition", () => {
    assert.equal(isoWeekCycleKey(W50), "2026-W50");
    assert.equal(isoWeekCycleKey(W51), "2026-W51");
  });

  it("compares a complete week with the next complete week", () => {
    const current = observed({
      id: "51515151-5151-4151-8151-515151515151",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      colors: ["navy", "red"],
      variants: [variant("navy", "38", "AVAILABLE"), variant("red", "40", "UNAVAILABLE")],
      price: "70.00",
      popularity: [rank(3, 20, W51)],
      prior,
    });
    const [reading] = project([current], [prior]);
    assert.equal(reading?.cycle, "compared");
    assert.equal(reading?.breadth.colorCount, 2);
    assert.equal(reading?.assortment.status, "changed");
    assert.equal(reading?.assortment.added, 1);
    assert.equal(reading?.assortment.removed, 0);
    assert.equal(reading?.availability.confirmedInventory, false);
    assert.equal(reading?.availability.unavailable, 1);
    assert.equal(reading?.popularity[0]?.comparable, true);
    assert.equal(reading?.popularity[0]?.priorPosition, 5);
    assert.equal(reading?.popularity[0]?.position, 3);
    assert.equal(reading?.popularity[0]?.verifiedSales, false);
    assert.equal(reading?.price.status, "comparable");
    assert.equal(reading?.price.direction, "reduced");
    assert.equal(reading?.price.priorAmount, "80.00");
  });

  it("keeps the first observation initial", () => {
    const [reading] = project([prior]);
    assert.equal(reading?.cycle, "initial");
    assert.equal(reading?.assortment.status, "initial");
    assert.equal(reading?.assortment.added, null);
    assert.equal(reading?.assortment.removed, null);
    assert.equal(reading?.price.status, "initial");
    assert.equal(reading?.price.direction, null);
    assert.equal(reading?.popularity[0]?.comparable, false);
    assert.equal(reading?.popularity[0]?.priorPosition, null);
  });

  it("does not compare a partial week with a complete week in either direction", () => {
    const partialPrior = observed({
      id: "50505050-5050-4050-8050-505050505051",
      cycleKey: "2026-W50",
      acquiredAt: W50,
      coverageStatus: "partial",
    });
    const completeNext = observed({
      id: "51515151-5151-4151-8151-515151515152",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      price: "70.00",
      prior: partialPrior,
    });
    const fromPartial = project([completeNext], [partialPrior])[0];
    assert.equal(fromPartial?.assortment.status, "incomparable");
    assert.equal(fromPartial?.assortment.removed, null);
    assert.equal(fromPartial?.price.direction, null);
    const partialNext = observed({
      id: "51515151-5151-4151-8151-515151515153",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      coverageStatus: "partial",
      price: "70.00",
      prior,
    });
    const toPartial = project([partialNext], [prior])[0];
    assert.equal(toPartial?.assortment.status, "incomparable");
    assert.equal(toPartial?.price.status, "incomparable");
    assert.equal(toPartial?.price.direction, null);
    assert.equal(toPartial?.popularity[0]?.comparable, false);
  });

  it("does not treat a missing or failed cycle as disappearance", () => {
    const carried = project([], [prior]);
    assert.equal(carried[0]?.observedAt, W50);
    assert.equal(carried[0]?.cycle, "initial");
    assert.equal(carried[0]?.assortment.removed, null);
    assert.notEqual(carried[0]?.assortment.status, "changed");
    const failed = weeklyProductFromFailed({
      id: "51515151-5151-4151-8151-515151515154",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "family-coat",
      canonicalUrl: URL,
      cycleKey: "2026-W51",
      categoryKeys: [CATEGORY],
      coverageStatus: "partial",
      createdAt: W51,
      finalizedAt: W51,
    });
    const failedReading = project([failed], [prior])[0];
    assert.equal(failedReading?.evidence, "failed");
    assert.equal(failedReading?.assortment.status, "failed");
    assert.equal(failedReading?.assortment.removed, null);
    assert.equal(failedReading?.availability.state, "failed");
    assert.equal(failedReading?.price.status, "failed");
    assert.equal(failedReading?.price.direction, null);
    const other = observed({
      id: "51515151-5151-4151-8151-515151515155",
      familyId: "other-family",
      url: "https://www.toscane-boutique.fr/fr/autre.htm",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      coverageStatus: "partial",
    });
    const names = project([other], [prior]).map((reading) => reading.productUrl);
    assert.equal(names.includes(URL), false);
    assert.equal(names.includes(other.canonicalUrl), true);
  });

  it("records absence only from a complete universe", () => {
    assert.deepEqual(
      missingFamilyIds({
        coverageStatus: "partial",
        priorFamilyIds: ["family-coat"],
        currentFamilyIds: [],
      }),
      [],
    );
    assert.deepEqual(
      missingFamilyIds({
        coverageStatus: "failed",
        priorFamilyIds: ["family-coat"],
        currentFamilyIds: [],
      }),
      [],
    );
    assert.deepEqual(
      missingFamilyIds({
        coverageStatus: "complete",
        priorFamilyIds: ["family-coat", "kept"],
        currentFamilyIds: ["kept"],
      }),
      ["family-coat"],
    );
    const missing = buildMissingProductRecord({
      id: "51515151-5151-4151-8151-515151515156",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "family-coat",
      canonicalUrl: URL,
      cycleKey: "2026-W51",
      categoryKeys: [CATEGORY],
      coverageStatus: "complete",
      createdAt: W51,
      finalizedAt: W51,
    });
    const [reading] = project([missing], [prior]);
    assert.equal(reading?.evidence, "missing");
    assert.equal(reading?.breadth.colorCount, null);
    assert.equal(reading?.assortment.status, "missing");
    assert.equal(reading?.assortment.removed, null);
    assert.equal(reading?.availability.state, "missing");
    assert.equal(reading?.availability.confirmedInventory, false);
    assert.equal(reading?.popularity.length, 0);
    assert.equal(reading?.price.status, "missing");
    assert.equal(reading?.price.direction, null);
    assert.throws(() =>
      buildMissingProductRecord({
        id: "51515151-5151-4151-8151-515151515157",
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        familyId: "family-coat",
        canonicalUrl: URL,
        cycleKey: "2026-W51",
        categoryKeys: [CATEGORY],
        coverageStatus: "partial",
        createdAt: W51,
      }),
    );
  });

  it("keeps a newly observed family initial", () => {
    const fresh = observed({
      id: "51515151-5151-4151-8151-515151515158",
      familyId: "new-family",
      url: "https://www.toscane-boutique.fr/fr/nouveau.htm",
      cycleKey: "2026-W51",
      acquiredAt: W51,
    });
    const [reading] = project([fresh], [prior]);
    assert.equal(reading?.cycle, "initial");
    assert.equal(reading?.assortment.status, "initial");
    assert.equal(reading?.price.direction, null);
    assert.equal(reading?.popularity[0]?.comparable, false);
  });

  it("reports changed variant identities and does not sell unavailable variants", () => {
    const current = observed({
      id: "51515151-5151-4151-8151-515151515159",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      colors: ["navy", "red"],
      variants: [
        variant("navy", "38", "AVAILABLE"),
        variant("navy", "40", "UNAVAILABLE"),
        variant("red", "38", "UNKNOWN"),
        { ...variant("red", "40", "CONFLICTING"), values: ["AVAILABLE", "UNAVAILABLE"] },
      ],
      popularity: [rank(3, 20, W51)],
      prior,
    });
    const [reading] = project([current], [prior]);
    assert.equal(reading?.breadth.colorCount, 2);
    assert.equal(reading?.assortment.status, "changed");
    assert.equal(reading?.assortment.added, 3);
    assert.equal(reading?.availability.available, 1);
    assert.equal(reading?.availability.unavailable, 1);
    assert.equal(reading?.availability.unknown, 1);
    assert.equal(reading?.availability.conflicting, 1);
    assert.equal(reading?.availability.confirmedInventory, false);
    assert.equal(reading?.popularity.every((item) => item.verifiedSales === false), true);
  });

  it("does not compare a different popularity denominator or granularity", () => {
    const wider = observed({
      id: "51515151-5151-4151-8151-51515151515a",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      popularity: [rank(3, 40, W51)],
      prior,
    });
    const widerReading = project([wider], [prior])[0];
    assert.equal(widerReading?.popularity[0]?.comparable, false);
    assert.equal(widerReading?.popularity[0]?.priorPosition, null);
    assert.equal(widerReading?.popularity[0]?.denominator, 40);
    const cards = observed({
      id: "51515151-5151-4151-8151-51515151515b",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      popularity: [rank(3, 20, W51, "product_card")],
      prior,
    });
    const cardReading = project([cards], [prior])[0];
    assert.equal(cardReading?.popularity[0]?.granularity, "product_card");
    assert.equal(cardReading?.popularity[0]?.comparable, false);
    assert.equal(cardReading?.popularity[0]?.priorPosition, null);
    assert.equal(cardReading?.popularity[0]?.verifiedSales, false);
  });

  it("compares a price range only with a price range whose ends move together", () => {
    const singleToRange = observed({
      id: "51515151-5151-4151-8151-51515151515c",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      price: null,
      span: { minAmount: "49.00", maxAmount: "59.00" },
      prior,
    });
    const mixed = project([singleToRange], [prior])[0];
    assert.equal(mixed?.price.status, "range");
    assert.equal(mixed?.price.amount, null);
    assert.equal(mixed?.price.minAmount, "49.00");
    assert.equal(mixed?.price.maxAmount, "59.00");
    assert.equal(mixed?.price.direction, null);
    assert.equal(mixed?.price.priorAmount, null);
    const priorRange = observed({
      id: "50505050-5050-4050-8050-505050505052",
      cycleKey: "2026-W50",
      acquiredAt: W50,
      price: null,
      span: { minAmount: "59.00", maxAmount: "69.00" },
    });
    const reduced = observed({
      id: "51515151-5151-4151-8151-51515151515d",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      price: null,
      span: { minAmount: "49.00", maxAmount: "59.00" },
      prior: priorRange,
    });
    const reducedReading = project([reduced], [priorRange])[0];
    assert.equal(reducedReading?.price.status, "range");
    assert.equal(reducedReading?.price.direction, "reduced");
    assert.equal(reducedReading?.price.amount, null);
    const opposed = observed({
      id: "51515151-5151-4151-8151-51515151515e",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      price: null,
      span: { minAmount: "49.00", maxAmount: "79.00" },
      prior: priorRange,
    });
    const opposedReading = project([opposed], [priorRange])[0];
    assert.equal(opposedReading?.price.direction, null);
    const stored = comparePrice({
      amount: "70.00",
      currency: "USD",
      acquiredAt: W51,
      origin: "observed",
      currentCategoryKeys: [CATEGORY],
      currentComplete: true,
      prior,
    });
    assert.equal(stored.comparable, false);
    assert.equal(stored.direction, null);
    const currency = observed({
      id: "51515151-5151-4151-8151-51515151515f",
      cycleKey: "2026-W51",
      acquiredAt: W51,
      price: "70.00",
      currency: "USD",
      prior,
    });
    assert.equal(project([currency], [prior])[0]?.price.status, "incomparable");
  });
});
