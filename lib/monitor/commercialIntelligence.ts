/**
 * Customer-facing weekly commercial readings.
 * Five indicators, no composite score, and no raw evidence fields.
 */

const FORBIDDEN_PUBLIC_KEYS = new Set([
  "optionid",
  "variantids",
  "familyid",
  "scopekey",
  "colorid",
  "organizationid",
  "organization_id",
  "html",
  "rawhtml",
  "raw_html",
  "stock",
  "payload",
  "canonicalurl",
  "categorykeys",
  "ref",
  "values",
  "observationoutcome",
  "registeredsourceid",
]);

export type CommercialEvidence = "observed" | "cached" | "missing" | "failed" | "conflict";

export type CommercialCycle = "initial" | "compared";

export type CommercialBreadth = {
  state: "observed" | "cached" | "missing" | "failed";
  colorCount: number | null;
};

export type CommercialAssortmentChange = {
  status: "initial" | "unchanged" | "changed" | "incomparable" | "missing" | "failed";
  added: number | null;
  removed: number | null;
};

export type CommercialAvailability = {
  confirmedInventory: false;
  state: "observed" | "not_confirmed" | "missing" | "failed";
  available: number | null;
  unavailable: number | null;
  unknown: number | null;
  conflicting: number | null;
  /** Colors that contributed size evidence. Absent when availability was not observed. */
  observedColors?: number | null;
  /** Known family colors. Compared with observedColors when both are present. */
  knownColors?: number | null;
};

export type CommercialPopularityPosition = {
  /** Customer-facing category label. It is not the ranking-universe identity. */
  category: string;
  /**
   * Stable category identity for a confirmed ranking rule.
   * Absent when the rank only has a display label.
   */
  rankingCategory?: string;
  /** Confirmed ranking rule. Absent when the sort was not confirmed for this category. */
  rankingRule?: string;
  position: number | null;
  denominator: number | null;
  priorPosition: number | null;
  comparable: boolean;
  verifiedSales: false;
  /** False for a color card. True only for a product card whose completed universe proved one family. */
  uniqueFamilyRank: boolean;
  granularity: "color_card" | "product_card";
  state: "reported" | "incomplete" | "missing" | "unsupported";
  /**
   * Present when ranking is unsupported.
   * not_provided: the retailer does not provide ranking.
   * unsupported: ranking exists and Athena does not yet acquire it.
   */
  rankingPresentation?: "not_provided" | "unsupported";
};

export type CommercialPriceChange = {
  status: "initial" | "comparable" | "incomparable" | "missing" | "failed" | "range";
  amount: string | null;
  /** Confirmed lowest variant price. Present only when status is range. */
  minAmount?: string | null;
  /** Confirmed highest variant price. Present only when status is range. */
  maxAmount?: string | null;
  currency: string | null;
  priorAmount: string | null;
  direction: "reduced" | "increased" | "unchanged" | null;
  origin: "observed" | "cached" | null;
};

export type CommercialColourEvolution = {
  status: "qualified" | "withheld" | "initial";
  added: number | null;
  removed: number | null;
  addedLabels?: string[];
  removedLabels?: string[];
};

export type CommercialVariantBreadth = {
  established: boolean;
  count: number | null;
};

export type CommercialColourAvailability = {
  /** Trustworthy source colour name. Absent when only an opaque identity exists. */
  label: string | null;
  observed: number;
  available: number;
  unavailable: number;
  unknown: number;
  conflicting: number;
  coverage: "established" | "partial";
  availableOfTotal: { available: number; total: number } | null;
};

export type CommercialVariantPersistence = {
  unavailableCount: number;
  observationCount: 3;
  labels?: string[];
};

export type CommercialRepeatedAvailabilityCycles = {
  variantCount: number;
  observationCount: 3;
  reversalCount: number;
  labels?: string[];
};

export type CommercialSizeAvailability = {
  label: string;
  observed: number;
  available: number;
  unavailable: number;
  unknown: number;
  conflicting: number;
  coverage: "established" | "partial";
  availableOfTotal: { available: number; total: number } | null;
};

export type CommercialSizeEvolution = {
  status: "qualified" | "withheld" | "initial";
  addedSizes: number | null;
  removedSizes: number | null;
  addedVariants: number | null;
  removedVariants: number | null;
  changedAvailability: number | null;
  changedLabels: number | null;
};

export type CommercialProminentRankingPersistence = {
  observationCount: 3;
  topQuartile: true;
};

/** Display fields copied from an existing extracted product. Never stored on a weekly row. */
export type CommercialCatalog = {
  productName: string | null;
  imageUrl: string | null;
  category: string | null;
  /**
   * Set only when the stored extraction for this color page lists sizes
   * and does not also list a length axis. Absent means the axis is not confirmed.
   */
  variantDimension?: "size";
};

export type CommercialReading = {
  sourceId: string;
  retailer: string;
  productUrl: string;
  observedAt: string | null;
  cycle: CommercialCycle;
  evidence: CommercialEvidence;
  breadth: CommercialBreadth;
  assortment: CommercialAssortmentChange;
  availability: CommercialAvailability;
  popularity: CommercialPopularityPosition[];
  price: CommercialPriceChange;
  /** Existing Toscane extraction. Absent when no stored title or photograph exists. */
  catalog?: CommercialCatalog;
  /** Qualified colour-set evolution. Absent on historical customer fixtures. */
  colourEvolution?: CommercialColourEvolution;
  /** Established distinct variant identities. Withheld when the universe is incomplete. */
  variantBreadth?: CommercialVariantBreadth;
  /** Colour-grouped storefront availability. Not confirmed inventory. */
  colourAvailability?: CommercialColourAvailability[];
  variantPersistence?: CommercialVariantPersistence | null;
  repeatedAvailabilityCycles?: CommercialRepeatedAvailabilityCycles | null;
  prominentRankingPersistence?: CommercialProminentRankingPersistence | null;
  /** Named size-grouped storefront availability. Not confirmed inventory. */
  sizeAvailability?: CommercialSizeAvailability[];
  /** Qualified named size-range evolution. Absent on historical unlabelled rows. */
  sizeEvolution?: CommercialSizeEvolution;
  /** Development visual QA only. Never set on a stored weekly reading. */
  qaFixture?: true;
};

export function publicHttpsUrl(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return null;
    url.hash = "";
    url.search = "";
    url.hostname = url.hostname.toLowerCase();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/$/, "");
    return url.toString();
  } catch {
    return null;
  }
}

export function commercialJoinKey(sourceId: string, productUrl: string | null | undefined): string | null {
  const url = publicHttpsUrl(productUrl);
  if (!url) return null;
  return `${sourceId}:${url}`;
}

/** Keeps a stored https photograph, including its query string. Does not invent a URL. */
export function httpsCatalogImage(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function assertPublicCommercialReading(value: unknown): void {
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (FORBIDDEN_PUBLIC_KEYS.has(key.toLowerCase())) {
        throw new Error(`Commercial reading exposed ${key}.`);
      }
      walk(child);
    }
  };
  walk(value);
}
