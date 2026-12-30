/**
 * Local weekly readings for visual QA.
 * These fixtures are not live retailer pages.
 * WSI-4B stored one initial Pantalons cycle in memory only.
 * It did not store a prior week, so any compared reading is synthetic.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";
import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";

/** Synthetic URLs. They must not match a live catalog product, or the card inherits that product's V1 score. */
const PANTS_INITIAL = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-initial";
const PANTS_COMPARED = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-compared";
const DRESS = "https://www.toscane-boutique.fr/fr/robes/qa-fixture-missing";
const SKIRT = "https://www.toscane-boutique.fr/fr/jupes/qa-fixture-unconfirmed";
const PANTS_HISTORY = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-comparison";
const PANTS_COLOUR_ADD = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-colour-add";
const PANTS_COLOUR_CONTRACT = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-colour-contract";
const PANTS_COLOUR_SWAP = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-colour-swap";
const PANTS_NAMED = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-named";
const PANTS_PRICE_RANK = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-price-rank";
const PANTS_PERSISTENCE = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-persistence";
const ROBES_REAPPEAR = "https://www.toscane-boutique.fr/fr/robes/qa-fixture-reappearance";
const JUPES_WITHHELD = "https://www.toscane-boutique.fr/fr/jupes/qa-fixture-withheld";
const PANTS_BADGES = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-badges";

export type CommercialQaReading = CommercialReading & {
  lifecycle?: CustomerProductLifecycleReading;
};

function qaPopularity(input: {
  category: string;
  position: number;
  denominator: number;
  priorPosition?: number | null;
  comparable?: boolean;
  uniqueFamilyRank?: boolean;
  granularity?: "color_card" | "product_card";
}): CommercialReading["popularity"][number] {
  return {
    category: input.category,
    position: input.position,
    denominator: input.denominator,
    priorPosition: input.priorPosition ?? null,
    comparable: input.comparable ?? false,
    verifiedSales: false,
    uniqueFamilyRank: input.uniqueFamilyRank ?? false,
    granularity: input.granularity ?? "color_card",
    state: "reported",
  };
}

export function commercialReadingCategory(reading: CommercialReading): string | null {
  const named = reading.popularity.find((item) => item.category.trim())?.category ?? null;
  if (named) return named;
  if (reading.qaFixture !== true) return null;
  try {
    const parts = new URL(reading.productUrl).pathname.split("/").filter(Boolean);
    const leaf = decodeURIComponent(parts.at(-1) ?? "");
    const parent = parts.at(-2);
    if (!parent || !/^qa-fixture(?:-|$)/i.test(leaf)) return null;
    return humanCategoryLabel(parent);
  } catch {
    return null;
  }
}

/** Presentation-only name for a synthetic QA card. Genuine catalog names stay unchanged. */
export function commercialQaFixtureProductName(reading: CommercialReading): string | null {
  if (reading.qaFixture !== true) return null;
  try {
    const leaf = decodeURIComponent(new URL(reading.productUrl).pathname.split("/").filter(Boolean).at(-1) ?? "");
    if (!/^qa-fixture(?:-|$)/i.test(leaf)) return "QA fixture";
    return `QA fixture ${leaf.replace(/^qa-fixture-?/i, "") || "card"}`;
  } catch {
    return "QA fixture";
  }
}

export const COMMERCIAL_FIXTURE_INITIAL: CommercialReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_INITIAL,
  observedAt: "2026-12-09T06:12:04.000Z",
  cycle: "initial",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 4 },
  assortment: { status: "initial", added: null, removed: null },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 2,
    unavailable: 1,
    unknown: 1,
    conflicting: 1,
  },
  popularity: [
    {
      category: "Pantalons",
      position: 3,
      denominator: 20,
      priorPosition: null,
      comparable: false,
      verifiedSales: false,
      uniqueFamilyRank: false,
      granularity: "color_card",
      state: "reported",
    },
  ],
  price: {
    status: "initial",
    amount: "89.00",
    currency: "EUR",
    priorAmount: null,
    direction: null,
    origin: "observed",
  },
};

export const COMMERCIAL_FIXTURE_COMPARED: CommercialReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_COMPARED,
  observedAt: "2026-12-09T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  breadth: { state: "observed", colorCount: 4 },
  assortment: { status: "changed", added: 1, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 3,
    unavailable: 0,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [
    {
      category: "Pantalons",
      position: 3,
      denominator: 20,
      priorPosition: 5,
      comparable: true,
      verifiedSales: false,
      uniqueFamilyRank: false,
      granularity: "color_card",
      state: "reported",
    },
  ],
  price: {
    status: "comparable",
    amount: "79.00",
    currency: "EUR",
    priorAmount: "89.00",
    direction: "reduced",
    origin: "observed",
  },
};

export const COMMERCIAL_FIXTURE_MISSING: CommercialReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: DRESS,
  observedAt: null,
  cycle: "initial",
  evidence: "missing",
  qaFixture: true,
  breadth: { state: "missing", colorCount: null },
  assortment: { status: "missing", added: null, removed: null },
  availability: {
    confirmedInventory: false,
    state: "missing",
    available: null,
    unavailable: null,
    unknown: null,
    conflicting: null,
  },
  popularity: [],
  price: {
    status: "missing",
    amount: null,
    currency: null,
    priorAmount: null,
    direction: null,
    origin: null,
  },
};

export const COMMERCIAL_FIXTURE_UNCONFIRMED: CommercialReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: SKIRT,
  observedAt: "2026-12-02T06:00:00.000Z",
  cycle: "initial",
  evidence: "cached",
  qaFixture: true,
  breadth: { state: "cached", colorCount: 2 },
  assortment: { status: "initial", added: null, removed: null },
  availability: {
    confirmedInventory: false,
    state: "not_confirmed",
    available: null,
    unavailable: null,
    unknown: null,
    conflicting: null,
  },
  popularity: [
    {
      category: "Jupes",
      position: null,
      denominator: null,
      priorPosition: null,
      comparable: false,
      verifiedSales: false,
      uniqueFamilyRank: false,
      granularity: "color_card",
      state: "incomplete",
    },
  ],
  price: {
    status: "initial",
    amount: "49.00",
    currency: "EUR",
    priorAmount: null,
    direction: null,
    origin: "cached",
  },
};

/** One new colour with multiple new variants. Synthetic QA evidence only. */
export const COMMERCIAL_FIXTURE_COLOUR_ADD: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_COLOUR_ADD,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 5 },
  assortment: { status: "changed", added: 3, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 5,
    unavailable: 1,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [qaPopularity({ category: "Pantalons", position: 4, denominator: 20 })],
  price: {
    status: "comparable",
    amount: "89.00",
    currency: "EUR",
    priorAmount: "89.00",
    direction: "unchanged",
    origin: "observed",
  },
  colourEvolution: { status: "qualified", added: 1, removed: 0, addedLabels: ["BLANC"] },
  variantBreadth: { established: true, count: 8 },
};

export const COMMERCIAL_FIXTURE_COLOUR_CONTRACT: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_COLOUR_CONTRACT,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 3 },
  assortment: { status: "changed", added: 0, removed: 2 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 3,
    unavailable: 1,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [qaPopularity({ category: "Pantalons", position: 6, denominator: 20 })],
  price: {
    status: "comparable",
    amount: "79.00",
    currency: "EUR",
    priorAmount: "79.00",
    direction: "unchanged",
    origin: "observed",
  },
  colourEvolution: { status: "qualified", added: 0, removed: 1, removedLabels: ["MARINE"] },
};

export const COMMERCIAL_FIXTURE_COLOUR_SWAP: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_COLOUR_SWAP,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 4 },
  assortment: { status: "changed", added: 2, removed: 2 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 4,
    unavailable: 2,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [qaPopularity({ category: "Pantalons", position: 7, denominator: 20 })],
  price: {
    status: "comparable",
    amount: "69.00",
    currency: "EUR",
    priorAmount: "69.00",
    direction: "unchanged",
    origin: "observed",
  },
  colourEvolution: {
    status: "qualified",
    added: 1,
    removed: 1,
    addedLabels: ["BLANC"],
    removedLabels: ["MARINE"],
  },
};

export const COMMERCIAL_FIXTURE_NAMED: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_NAMED,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 2 },
  assortment: { status: "changed", added: 1, removed: 1 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 3,
    unavailable: 1,
    unknown: 0,
    conflicting: 0,
    observedColors: 2,
    knownColors: 2,
  },
  popularity: [qaPopularity({ category: "Pantalons", position: 8, denominator: 20 })],
  price: {
    status: "comparable",
    amount: "69.00",
    currency: "EUR",
    priorAmount: "69.00",
    direction: "unchanged",
    origin: "observed",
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
  sizeAvailability: [
    {
      label: "38",
      observed: 2,
      available: 2,
      unavailable: 0,
      unknown: 0,
      conflicting: 0,
      coverage: "established",
      availableOfTotal: { available: 2, total: 2 },
    },
  ],
  sizeEvolution: {
    status: "qualified",
    addedSizes: 1,
    removedSizes: 1,
    addedVariants: 1,
    removedVariants: 1,
    changedAvailability: 1,
    changedLabels: 0,
  },
};

export const COMMERCIAL_FIXTURE_PRICE_RANK: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_PRICE_RANK,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 4 },
  assortment: { status: "unchanged", added: 0, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 4,
    unavailable: 0,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [
    qaPopularity({
      category: "Pantalons",
      position: 9,
      denominator: 20,
      priorPosition: 4,
      comparable: true,
      uniqueFamilyRank: true,
      granularity: "product_card",
    }),
  ],
  price: {
    status: "comparable",
    amount: "99.00",
    currency: "EUR",
    priorAmount: "89.00",
    direction: "increased",
    origin: "observed",
  },
  prominentRankingPersistence: { observationCount: 3, topQuartile: true },
};

export const COMMERCIAL_FIXTURE_PERSISTENCE: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_PERSISTENCE,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 2 },
  assortment: { status: "unchanged", added: 0, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 2,
    unavailable: 2,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [qaPopularity({ category: "Pantalons", position: 11, denominator: 20 })],
  price: {
    status: "comparable",
    amount: "69.00",
    currency: "EUR",
    priorAmount: "69.00",
    direction: "unchanged",
    origin: "observed",
  },
  variantPersistence: {
    unavailableCount: 1,
    observationCount: 3,
    labels: ["ANTHRACITE / 38"],
  },
  repeatedAvailabilityCycles: {
    variantCount: 1,
    observationCount: 3,
    reversalCount: 2,
    labels: ["MARINE / 40"],
  },
};

export const COMMERCIAL_FIXTURE_REAPPEARANCE: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: ROBES_REAPPEAR,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 2 },
  assortment: { status: "unchanged", added: 0, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 2,
    unavailable: 0,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [qaPopularity({ category: "Robes", position: 5, denominator: 16 })],
  price: {
    status: "initial",
    amount: "59.00",
    currency: "EUR",
    priorAmount: null,
    direction: null,
    origin: "observed",
  },
  lifecycle: {
    firstObservedAt: "2026-11-18T06:12:04.000Z",
    latestObservedAt: "2026-12-16T06:12:04.000Z",
    observedSpanDays: 28,
    reappearance: { missingAt: "2026-12-09T06:12:04.000Z", observedAt: "2026-12-16T06:12:04.000Z" },
  },
};

export const COMMERCIAL_FIXTURE_WITHHELD: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: JUPES_WITHHELD,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 3 },
  assortment: { status: "incomparable", added: null, removed: null },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 1,
    unavailable: 0,
    unknown: 1,
    conflicting: 0,
    observedColors: 1,
    knownColors: 3,
  },
  popularity: [
    {
      category: "Jupes",
      position: null,
      denominator: null,
      priorPosition: null,
      comparable: false,
      verifiedSales: false,
      uniqueFamilyRank: false,
      granularity: "color_card",
      state: "incomplete",
    },
  ],
  price: {
    status: "incomparable",
    amount: "49.00",
    currency: "EUR",
    priorAmount: null,
    direction: null,
    origin: "observed",
  },
  colourEvolution: { status: "withheld", added: null, removed: null },
  variantBreadth: { established: false, count: null },
  sizeEvolution: {
    status: "withheld",
    addedSizes: null,
    removedSizes: null,
    addedVariants: null,
    removedVariants: null,
    changedAvailability: null,
    changedLabels: null,
  },
};

export const COMMERCIAL_FIXTURE_BADGES: CommercialQaReading = {
  sourceId: "toscane",
  retailer: "Toscane",
  productUrl: PANTS_BADGES,
  observedAt: "2026-12-16T06:12:04.000Z",
  cycle: "compared",
  evidence: "observed",
  qaFixture: true,
  breadth: { state: "observed", colorCount: 5 },
  assortment: { status: "changed", added: 3, removed: 0 },
  availability: {
    confirmedInventory: false,
    state: "observed",
    available: 6,
    unavailable: 1,
    unknown: 0,
    conflicting: 0,
  },
  popularity: [
    qaPopularity({
      category: "Pantalons",
      position: 3,
      denominator: 20,
      priorPosition: 3,
      comparable: true,
    }),
  ],
  price: {
    status: "comparable",
    amount: "99.00",
    currency: "EUR",
    priorAmount: "89.00",
    direction: "increased",
    origin: "observed",
  },
  colourEvolution: { status: "qualified", added: 1, removed: 0, addedLabels: ["BLANC"] },
};

export const COMMERCIAL_VISUAL_FIXTURES: readonly CommercialQaReading[] = [
  COMMERCIAL_FIXTURE_COLOUR_ADD,
  COMMERCIAL_FIXTURE_COLOUR_CONTRACT,
  COMMERCIAL_FIXTURE_COLOUR_SWAP,
  COMMERCIAL_FIXTURE_NAMED,
  COMMERCIAL_FIXTURE_PRICE_RANK,
  COMMERCIAL_FIXTURE_PERSISTENCE,
  COMMERCIAL_FIXTURE_REAPPEARANCE,
  COMMERCIAL_FIXTURE_WITHHELD,
  COMMERCIAL_FIXTURE_BADGES,
  COMMERCIAL_FIXTURE_INITIAL,
  COMMERCIAL_FIXTURE_MISSING,
  COMMERCIAL_FIXTURE_UNCONFIRMED,
];

/** Synthetic prior-week deltas. Not a WSI-4B observation. */
export const COMMERCIAL_QA_HISTORICAL_COMPARISON: CommercialReading = {
  ...COMMERCIAL_FIXTURE_COMPARED,
  productUrl: PANTS_HISTORY,
  qaFixture: true,
};

export function commercialFixturesEnabled(requested: boolean): boolean {
  return requested && process.env.NODE_ENV !== "production";
}

/** Empty in production, even if a caller asks for fixtures. */
export function localCommercialQaReadings(requested: boolean): readonly CommercialQaReading[] {
  if (!commercialFixturesEnabled(requested)) return [];
  return [...COMMERCIAL_VISUAL_FIXTURES, COMMERCIAL_QA_HISTORICAL_COMPARISON];
}
