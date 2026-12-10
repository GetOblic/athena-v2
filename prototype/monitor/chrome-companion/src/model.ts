import { MONITOR_LIMITS } from "../../limits";
import type { ExtractedFamily } from "../../types";

export const STORAGE_KEY = "monitorCompanion";
export const PROGRESS_KEY = "athenaCompanionLive";
export const LANGUAGE_KEY = "athenaCompanionLanguage";
export const SAMPLE_FAMILY_TARGET = MONITOR_LIMITS.maxFamilies;
export const STORE_PROTOTYPE = "athena-monitor-chrome-companion-store" as const;

export type PageKind = "product" | "category" | "home";
export type ScopeKind = "category" | "product";
export type CoverageClassification = "partial-sample" | "single-product" | "interrupted" | "completed-category";

export type FamilyObservation = {
  retailer: string;
  familyId: string | null;
  productName: string | null;
  canonicalProductUrl: string;
  category: string | null;
  price: number | null;
  currency: string | null;
  imageUrl: string | null;
  colorIdentifiers: Array<string | null>;
  colorNames: string[];
  patternLabels: string[];
  distinctColorOrPatternCount: number;
  sizeOptions: string[];
  lengthOptions: string[] | null;
  observedAt: string;
  brand: string | null;
  /** Optional 0.4.1 evidence. A 0.4.0 client omits both. */
  variants?: Array<{
    colorId: string | null;
    optionId: string;
    lengthId: string | null;
    state: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "CONFLICTING";
    observedAt?: string;
  }>;
  popularity?: {
    ruleId: string;
    sortConfirmed: boolean;
    denominator: number | null;
    enumeratedCards: number;
    position: number | null;
    complete: boolean;
  } | null;
};

export type SampleCounters = {
  distinctFamilies: number;
  unidentified: number;
  errors: number;
  sampleFamilyTarget: number;
};

export type CollectionScope = {
  retailer: string;
  scopeId: string;
  scopeKind: ScopeKind;
  sourceCategoryUrl: string | null;
  collectedAt: string | null;
  coverage: CoverageClassification;
};

export type CompanionExport = {
  prototype: "athena-monitor-chrome-companion";
  retailer: string;
  scopeId: string;
  scopeKind: ScopeKind;
  sourceCategoryUrl: string | null;
  collectedAt: string | null;
  coverage: CoverageClassification;
  completeCategoryCoverage: boolean;
  sampleFamilyTarget: number;
  counters: SampleCounters;
  exportedAt: string;
  stoppedReason: string | null;
  errors: Array<{ url: string; message: string }>;
  families: FamilyObservation[];
  withoutFamilyIdentity: FamilyObservation[];
  duplicatesRemoved: number;
};

export type CompanionLiveProgress = {
  phase: "idle" | "collecting" | "finalizing" | "settled";
  collected: number;
  serverStatus: string | null;
  nextUrl?: string | null;
  nextRetailer?: string | null;
};

export type CompanionStore = {
  prototype: typeof STORE_PROTOTYPE;
  collections: Record<string, CompanionExport>;
};

export type InspectResult = {
  ok: true;
  retailer: string;
  retailerId: string;
  exportFilename: string;
  scopeId: string | null;
  sourceCategoryUrl: string | null;
  pageKind: PageKind;
  url: string;
  unavailableReason: string | null;
};

export type CompanionResult =
  | { ok: true; export: CompanionExport; message: string; serverStatus?: string | null; collected?: number }
  | { ok: false; error: string };

export type CompanionRequest =
  | { type: "inspect" }
  | { type: "extract-current" }
  | { type: "collect-sample" }
  | { type: "discover-categories"; requestId?: string }
  | { type: "collect-assigned" };

export function categoryScopeId(retailerId: string, categoryUrl: string): string {
  return `category:${retailerId}:${categoryUrl}`;
}

export function productScopeId(retailerId: string, productUrl: string): string {
  return `product:${retailerId}:${productUrl}`;
}

export function toObservation(family: ExtractedFamily, patternLabels: readonly string[]): FamilyObservation {
  return {
    retailer: family.sourceWebsite,
    familyId: family.productFamilyId,
    productName: family.productName,
    canonicalProductUrl: family.productUrl,
    category: family.category,
    price: family.price,
    currency: family.currency,
    imageUrl: family.imageUrl,
    colorIdentifiers: family.colorPatternIds,
    colorNames: family.colorPatternNames,
    patternLabels: [...patternLabels],
    distinctColorOrPatternCount: family.distinctVariationCount,
    sizeOptions: family.sizeOptions,
    lengthOptions: family.lengthOptions,
    observedAt: family.observedAt,
    brand: family.brand,
  };
}

export function hasExtractableProduct(family: ExtractedFamily): boolean {
  return Boolean(family.productName) || family.colorPatternNames.length > 0 || family.price != null;
}

function factualObservation(observation: FamilyObservation): FamilyObservation {
  return {
    retailer: observation.retailer,
    familyId: observation.familyId,
    productName: observation.productName,
    canonicalProductUrl: observation.canonicalProductUrl,
    category: observation.category,
    price: observation.price,
    currency: observation.currency,
    imageUrl: observation.imageUrl,
    colorIdentifiers: observation.colorIdentifiers,
    colorNames: observation.colorNames,
    patternLabels: observation.patternLabels,
    distinctColorOrPatternCount: observation.distinctColorOrPatternCount,
    sizeOptions: observation.sizeOptions,
    lengthOptions: observation.lengthOptions,
    observedAt: observation.observedAt,
    brand: observation.brand,
  };
}

export function dedupeObservations(observations: readonly FamilyObservation[]): {
  families: FamilyObservation[];
  unidentified: FamilyObservation[];
  duplicatesRemoved: number;
} {
  const keyed: FamilyObservation[] = [];
  const unkeyed: FamilyObservation[] = [];
  for (const observation of observations) {
    const factual = factualObservation(observation);
    if (factual.familyId) keyed.push(factual);
    else unkeyed.push(factual);
  }
  const firstById = new Map<string, FamilyObservation>();
  let idDupes = 0;
  for (const observation of keyed) {
    if (!observation.familyId) continue;
    if (firstById.has(observation.familyId)) {
      idDupes += 1;
      continue;
    }
    firstById.set(observation.familyId, observation);
  }
  const families = [...firstById.values()];
  const seenUrls = new Set<string>();
  const unidentified: FamilyObservation[] = [];
  let urlDupes = 0;
  for (const observation of unkeyed) {
    if (seenUrls.has(observation.canonicalProductUrl)) {
      urlDupes += 1;
      continue;
    }
    seenUrls.add(observation.canonicalProductUrl);
    unidentified.push(observation);
  }
  return {
    families,
    unidentified,
    duplicatesRemoved: idDupes + urlDupes,
  };
}

function sampleCounters(families: readonly FamilyObservation[], unidentified: readonly FamilyObservation[], errors: readonly unknown[]): SampleCounters {
  return {
    distinctFamilies: families.length,
    unidentified: unidentified.length,
    errors: errors.length,
    sampleFamilyTarget: SAMPLE_FAMILY_TARGET,
  };
}

export function buildCompanionExport(input: {
  families: readonly FamilyObservation[];
  unidentified: readonly FamilyObservation[];
  duplicatesRemoved: number;
  errors: Array<{ url: string; message: string }>;
  stoppedReason: string | null;
  exportedAt: string;
  retailer?: string;
  scopeId?: string;
  scopeKind?: ScopeKind;
  sourceCategoryUrl?: string | null;
  collectedAt?: string | null;
  coverage?: CoverageClassification;
}): CompanionExport {
  const families = [...input.families];
  const unidentified = [...input.unidentified];
  const retailer = input.retailer ?? "bonoboplanet.com";
  return {
    prototype: "athena-monitor-chrome-companion",
    retailer,
    scopeId: input.scopeId || `legacy:${retailer}`,
    scopeKind: input.scopeKind ?? "category",
    sourceCategoryUrl: input.sourceCategoryUrl ?? null,
    collectedAt: input.collectedAt === undefined ? input.exportedAt : input.collectedAt,
    coverage: input.coverage ?? "partial-sample",
    completeCategoryCoverage: input.coverage === "completed-category",
    sampleFamilyTarget: SAMPLE_FAMILY_TARGET,
    counters: sampleCounters(families, unidentified, input.errors),
    exportedAt: input.exportedAt,
    stoppedReason: input.stoppedReason,
    errors: input.errors,
    families: families.map(factualObservation),
    withoutFamilyIdentity: unidentified.map(factualObservation),
    duplicatesRemoved: input.duplicatesRemoved,
  };
}

export function emptyCollection(scope: CollectionScope, exportedAt: string): CompanionExport {
  return buildCompanionExport({
    families: [],
    unidentified: [],
    duplicatesRemoved: 0,
    errors: [],
    stoppedReason: null,
    exportedAt,
    retailer: scope.retailer,
    scopeId: scope.scopeId,
    scopeKind: scope.scopeKind,
    sourceCategoryUrl: scope.sourceCategoryUrl,
    collectedAt: scope.collectedAt,
    coverage: scope.coverage,
  });
}

export function emptyCompanionExport(exportedAt: string): CompanionExport {
  return emptyCollection(
    {
      retailer: "bonoboplanet.com",
      scopeId: "legacy:bonoboplanet.com",
      scopeKind: "category",
      sourceCategoryUrl: null,
      collectedAt: null,
      coverage: "partial-sample",
    },
    exportedAt,
  );
}

export function isCompanionExport(value: unknown): value is CompanionExport {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<CompanionExport>;
  return record.prototype === "athena-monitor-chrome-companion" && Array.isArray(record.families);
}

export function emptyStore(): CompanionStore {
  return { prototype: STORE_PROTOTYPE, collections: {} };
}

export function isCompanionStore(value: unknown): value is CompanionStore {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<CompanionStore>;
  return record.prototype === STORE_PROTOTYPE && !!record.collections && typeof record.collections === "object" && !Array.isArray(record.collections);
}

function coerceExport(value: CompanionExport, now: string): CompanionExport {
  const retailer = typeof value.retailer === "string" && value.retailer ? value.retailer : "bonoboplanet.com";
  return buildCompanionExport({
    families: Array.isArray(value.families) ? value.families : [],
    unidentified: Array.isArray(value.withoutFamilyIdentity) ? value.withoutFamilyIdentity : [],
    duplicatesRemoved: typeof value.duplicatesRemoved === "number" ? value.duplicatesRemoved : 0,
    errors: Array.isArray(value.errors) ? value.errors : [],
    stoppedReason: value.stoppedReason ?? null,
    exportedAt: value.exportedAt ?? now,
    retailer,
    scopeId: value.scopeId || `legacy:${retailer}`,
    scopeKind: value.scopeKind ?? "category",
    sourceCategoryUrl: value.sourceCategoryUrl ?? null,
    collectedAt: value.collectedAt ?? value.exportedAt ?? now,
    coverage: value.coverage ?? "partial-sample",
  });
}

export function normalizeStore(value: unknown, now: string): CompanionStore {
  if (isCompanionStore(value)) {
    const collections: Record<string, CompanionExport> = {};
    for (const [key, entry] of Object.entries(value.collections)) {
      if (!isCompanionExport(entry)) continue;
      const coerced = coerceExport(entry, now);
      collections[coerced.scopeId || key] = coerced;
    }
    return { prototype: STORE_PROTOTYPE, collections };
  }
  if (isCompanionExport(value)) {
    const coerced = coerceExport(value, now);
    return { prototype: STORE_PROTOTYPE, collections: { [coerced.scopeId]: coerced } };
  }
  return emptyStore();
}

export function saveCollection(store: CompanionStore, collection: CompanionExport): CompanionStore {
  return {
    prototype: STORE_PROTOTYPE,
    collections: { ...store.collections, [collection.scopeId]: collection },
  };
}

export function clearCollection(store: CompanionStore, scopeId: string): CompanionStore {
  const collections = { ...store.collections };
  delete collections[scopeId];
  return { prototype: STORE_PROTOTYPE, collections };
}

export function addObservation(current: CompanionExport, observation: FamilyObservation, exportedAt: string): CompanionExport {
  if (observation.retailer !== current.retailer) return current;
  const deduped = dedupeObservations([...current.families, ...current.withoutFamilyIdentity, observation]);
  return buildCompanionExport({
    families: deduped.families,
    unidentified: deduped.unidentified,
    duplicatesRemoved: current.duplicatesRemoved + deduped.duplicatesRemoved,
    errors: current.errors,
    stoppedReason: current.stoppedReason,
    exportedAt,
    retailer: current.retailer,
    scopeId: current.scopeId,
    scopeKind: current.scopeKind,
    sourceCategoryUrl: current.sourceCategoryUrl,
    collectedAt: current.collectedAt ?? exportedAt,
    coverage: current.coverage,
  });
}

export function finishCollection(
  current: CompanionExport,
  update: { stoppedReason: string | null; collectedAt: string; exportedAt: string },
): CompanionExport {
  return buildCompanionExport({
    families: current.families,
    unidentified: current.withoutFamilyIdentity,
    duplicatesRemoved: current.duplicatesRemoved,
    errors: current.errors,
    stoppedReason: update.stoppedReason,
    exportedAt: update.exportedAt,
    retailer: current.retailer,
    scopeId: current.scopeId,
    scopeKind: current.scopeKind,
    sourceCategoryUrl: current.sourceCategoryUrl,
    collectedAt: update.collectedAt,
    coverage: current.coverage,
  });
}

export function boundedSampleStop(input: {
  distinctFamilies: number;
  reads: number;
  pendingRemaining: boolean;
  blockedMessage: string | null;
}): { stopped: boolean; reason: string | null } {
  if (input.blockedMessage) return { stopped: true, reason: input.blockedMessage };
  const partial = "Coverage is partial.";
  if (input.distinctFamilies >= SAMPLE_FAMILY_TARGET) {
    return {
      stopped: true,
      reason: `Partial category sample: ${input.distinctFamilies} distinct families (limit ${SAMPLE_FAMILY_TARGET}). ${partial}`,
    };
  }
  if (input.reads >= MONITOR_LIMITS.maxRequests) {
    return {
      stopped: true,
      reason: `Partial category sample: ${input.distinctFamilies} distinct families after ${MONITOR_LIMITS.maxRequests} page reads. ${partial}`,
    };
  }
  if (!input.pendingRemaining) {
    return {
      stopped: true,
      reason: `Partial category sample: ${input.distinctFamilies} distinct families from this page's product grid. ${partial}`,
    };
  }
  return { stopped: false, reason: null };
}
