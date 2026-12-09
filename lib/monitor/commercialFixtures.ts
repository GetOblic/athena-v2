/**
 * Local weekly readings for visual QA.
 * These fixtures are not live retailer pages.
 * WSI-4B stored one initial Pantalons cycle in memory only.
 * It did not store a prior week, so any compared reading is synthetic.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import { humanCategoryLabel } from "@/lib/monitor/monitorDashboard";

/** Synthetic URLs. They must not match a live catalog product, or the card inherits that product's V1 score. */
const PANTS_INITIAL = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-initial";
const PANTS_COMPARED = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-compared";
const DRESS = "https://www.toscane-boutique.fr/fr/robes/qa-fixture-missing";
const SKIRT = "https://www.toscane-boutique.fr/fr/jupes/qa-fixture-unconfirmed";
const PANTS_HISTORY = "https://www.toscane-boutique.fr/fr/pantalons/qa-fixture-comparison";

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

export const COMMERCIAL_VISUAL_FIXTURES: readonly CommercialReading[] = [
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
export function localCommercialQaReadings(requested: boolean): readonly CommercialReading[] {
  if (!commercialFixturesEnabled(requested)) return [];
  return [...COMMERCIAL_VISUAL_FIXTURES, COMMERCIAL_QA_HISTORICAL_COMPARISON];
}
