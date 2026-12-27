/**
 * Compact acquisition economics for one Monitor execution.
 * Counts live on the job progress document, which already survives a batch yield.
 * Absent economics mean the execution was not instrumented. Zero is a recorded count.
 * A server record does not observe browser traffic. A 0.4.2 browser record counts
 * collector-controlled page opens and, when the transport reports them, fetch attempts.
 * Total network traffic is not observed and is never stored as zero.
 * No request log, response body, HTML, or per-request row is stored.
 */

import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";

export const ACQUISITION_ECONOMICS_VERSION = 1 as const;

export type AcquisitionRequestPurpose =
  | "listing"
  | "popularity"
  | "product_detail"
  | "additional_color"
  | "collection_metadata"
  | "other";

export type ServerAcquisitionEconomics = {
  version: typeof ACQUISITION_ECONOMICS_VERSION;
  channel: "server";
  httpAttempts: number;
  httpSuccesses: number;
  httpFailures: number;
  retries: number;
  listingRequests: number;
  popularityRequests: number;
  productDetailRequests: number;
  additionalColorRequests: number;
  collectionMetadataRequests: number;
  otherRequests: number;
  reusedAcquisitionEvidence: number;
  freshPublicObservations: number;
  reusedPublicObservations: number;
  aiCalls: number;
  acquisitionDurationMs: number;
  executionDurationMs: number;
  /** Server execution does not observe browser HTTP. */
  browserHttp: "NOT_APPLICABLE";
};

export type TelemetryToken = "ZERO" | "NOT_RECORDED" | "NOT_APPLICABLE";

export type MeasuredCount = number | "NOT_RECORDED";

/**
 * Collector-controlled browser acquisition for one companion finish.
 * `browserNavigation` is the number of page opens the collector decided to make.
 * `collectorFetches` counts transport attempts only when every open reported them.
 * `networkTraffic` stays NOT_RECORDED: images, scripts, and other browser requests are not observed.
 */
export type BrowserAcquisitionEconomics = {
  version: typeof ACQUISITION_ECONOMICS_VERSION;
  channel: "browser";
  listingAttempts: number;
  popularityAttempts: number;
  productPageAttempts: number;
  additionalColorAttempts: number;
  browserNavigation: number;
  collectorFetches: MeasuredCount;
  retries: MeasuredCount;
  confirmedReuse: number;
  acquisitionDurationMs: number;
  networkTraffic: "NOT_RECORDED";
};

export type BrowserNavigationPurpose = "listing" | "popularity" | "product_page" | "additional_color";

export type AcquisitionTelemetryReading = {
  serverHttp: "RECORDED" | TelemetryToken;
  browserHttp: TelemetryToken;
  browserChannel: "RECORDED" | TelemetryToken;
  httpAttempts: number | TelemetryToken;
  httpSuccesses: number | TelemetryToken;
  httpFailures: number | TelemetryToken;
  retries: number | TelemetryToken;
  listingRequests: number | TelemetryToken;
  popularityRequests: number | TelemetryToken;
  productDetailRequests: number | TelemetryToken;
  additionalColorRequests: number | TelemetryToken;
  collectionMetadataRequests: number | TelemetryToken;
  otherRequests: number | TelemetryToken;
  reusedAcquisitionEvidence: number | TelemetryToken;
  freshPublicObservations: number | TelemetryToken;
  reusedPublicObservations: number | TelemetryToken;
  aiCalls: number | TelemetryToken;
  acquisitionDurationMs: number | TelemetryToken;
  executionDurationMs: number | TelemetryToken;
  browserNavigation: number | TelemetryToken;
  collectorFetches: number | TelemetryToken;
  networkTraffic: TelemetryToken;
};

const PURPOSES: readonly AcquisitionRequestPurpose[] = [
  "listing",
  "popularity",
  "product_detail",
  "additional_color",
  "collection_metadata",
  "other",
];

function counted(value: number): number | "ZERO" {
  return value === 0 ? "ZERO" : value;
}

function blankReading(token: TelemetryToken): AcquisitionTelemetryReading {
  return {
    serverHttp: token,
    browserHttp: token,
    browserChannel: token,
    httpAttempts: token,
    httpSuccesses: token,
    httpFailures: token,
    retries: token,
    listingRequests: token,
    popularityRequests: token,
    productDetailRequests: token,
    additionalColorRequests: token,
    collectionMetadataRequests: token,
    otherRequests: token,
    reusedAcquisitionEvidence: token,
    freshPublicObservations: token,
    reusedPublicObservations: token,
    aiCalls: token,
    acquisitionDurationMs: token,
    executionDurationMs: token,
    browserNavigation: token,
    collectorFetches: token,
    networkTraffic: token,
  };
}

function whole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000;
}

export function readServerAcquisitionEconomics(value: unknown): ServerAcquisitionEconomics | null {
  if (!value || typeof value !== "object") return null;
  const record = value as ServerAcquisitionEconomics;
  if (record.version !== ACQUISITION_ECONOMICS_VERSION || record.channel !== "server") return null;
  if (record.browserHttp !== "NOT_APPLICABLE") return null;
  const counts = [
    record.httpAttempts,
    record.httpSuccesses,
    record.httpFailures,
    record.retries,
    record.listingRequests,
    record.popularityRequests,
    record.productDetailRequests,
    record.additionalColorRequests,
    record.collectionMetadataRequests,
    record.otherRequests,
    record.reusedAcquisitionEvidence,
    record.freshPublicObservations,
    record.reusedPublicObservations,
    record.aiCalls,
    record.acquisitionDurationMs,
    record.executionDurationMs,
  ];
  if (!counts.every(whole)) return null;
  if (record.httpSuccesses + record.httpFailures !== record.httpAttempts) return null;
  const purposes =
    record.listingRequests +
    record.popularityRequests +
    record.productDetailRequests +
    record.additionalColorRequests +
    record.collectionMetadataRequests +
    record.otherRequests;
  if (purposes > record.httpAttempts) return null;
  if (record.retries > purposes) return null;
  return record;
}

const BROWSER_KEYS = new Set([
  "version",
  "channel",
  "listingAttempts",
  "popularityAttempts",
  "productPageAttempts",
  "additionalColorAttempts",
  "browserNavigation",
  "collectorFetches",
  "retries",
  "confirmedReuse",
  "acquisitionDurationMs",
  "networkTraffic",
]);

function measuredCount(value: unknown): MeasuredCount | null {
  if (value === "NOT_RECORDED") return "NOT_RECORDED";
  if (whole(value)) return value;
  return null;
}

export function readBrowserAcquisitionEconomics(value: unknown): BrowserAcquisitionEconomics | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as BrowserAcquisitionEconomics;
  if (record.version !== ACQUISITION_ECONOMICS_VERSION || record.channel !== "browser") return null;
  if (record.networkTraffic !== "NOT_RECORDED") return null;
  if (Object.keys(record).some((key) => !BROWSER_KEYS.has(key))) return null;
  const listingAttempts = record.listingAttempts;
  const popularityAttempts = record.popularityAttempts;
  const productPageAttempts = record.productPageAttempts;
  const additionalColorAttempts = record.additionalColorAttempts;
  const confirmedReuse = record.confirmedReuse;
  const acquisitionDurationMs = record.acquisitionDurationMs;
  const browserNavigation = record.browserNavigation;
  if (
    !whole(listingAttempts) ||
    !whole(popularityAttempts) ||
    !whole(productPageAttempts) ||
    !whole(additionalColorAttempts) ||
    !whole(confirmedReuse) ||
    !whole(acquisitionDurationMs) ||
    !whole(browserNavigation)
  ) {
    return null;
  }
  if (listingAttempts + popularityAttempts + productPageAttempts + additionalColorAttempts !== browserNavigation) return null;
  const collectorFetches = measuredCount(record.collectorFetches);
  const retries = measuredCount(record.retries);
  if (collectorFetches == null || retries == null) return null;
  if (collectorFetches === "NOT_RECORDED" || retries === "NOT_RECORDED") {
    if (collectorFetches !== "NOT_RECORDED" || retries !== "NOT_RECORDED") return null;
  } else if (collectorFetches !== browserNavigation + retries) {
    return null;
  }
  return {
    version: ACQUISITION_ECONOMICS_VERSION,
    channel: "browser",
    listingAttempts,
    popularityAttempts,
    productPageAttempts,
    additionalColorAttempts,
    browserNavigation,
    collectorFetches,
    retries,
    confirmedReuse,
    acquisitionDurationMs,
    networkTraffic: "NOT_RECORDED",
  };
}

function addWhole(left: number, right: number): number | null {
  const sum = left + right;
  return whole(sum) ? sum : null;
}

/** Adds one companion finish to the counts already stored on the job. An unmeasured transport stays unmeasured. */
export function mergeBrowserAcquisition(
  existing: BrowserAcquisitionEconomics | null,
  incoming: BrowserAcquisitionEconomics,
): BrowserAcquisitionEconomics | null {
  if (!existing) return incoming;
  const listingAttempts = addWhole(existing.listingAttempts, incoming.listingAttempts);
  const popularityAttempts = addWhole(existing.popularityAttempts, incoming.popularityAttempts);
  const productPageAttempts = addWhole(existing.productPageAttempts, incoming.productPageAttempts);
  const additionalColorAttempts = addWhole(existing.additionalColorAttempts, incoming.additionalColorAttempts);
  const confirmedReuse = addWhole(existing.confirmedReuse, incoming.confirmedReuse);
  const acquisitionDurationMs = addWhole(existing.acquisitionDurationMs, incoming.acquisitionDurationMs);
  if (
    listingAttempts == null ||
    popularityAttempts == null ||
    productPageAttempts == null ||
    additionalColorAttempts == null ||
    confirmedReuse == null ||
    acquisitionDurationMs == null
  ) {
    return null;
  }
  const browserNavigation = listingAttempts + popularityAttempts + productPageAttempts + additionalColorAttempts;
  if (!whole(browserNavigation)) return null;
  let collectorFetches: MeasuredCount = "NOT_RECORDED";
  let retries: MeasuredCount = "NOT_RECORDED";
  if (
    existing.collectorFetches !== "NOT_RECORDED" &&
    incoming.collectorFetches !== "NOT_RECORDED" &&
    existing.retries !== "NOT_RECORDED" &&
    incoming.retries !== "NOT_RECORDED"
  ) {
    const fetches = addWhole(existing.collectorFetches, incoming.collectorFetches);
    const retryCount = addWhole(existing.retries, incoming.retries);
    if (fetches == null || retryCount == null || fetches !== browserNavigation + retryCount) return null;
    collectorFetches = fetches;
    retries = retryCount;
  }
  return {
    version: ACQUISITION_ECONOMICS_VERSION,
    channel: "browser",
    listingAttempts,
    popularityAttempts,
    productPageAttempts,
    additionalColorAttempts,
    browserNavigation,
    collectorFetches,
    retries,
    confirmedReuse,
    acquisitionDurationMs,
    networkTraffic: "NOT_RECORDED",
  };
}

export function createBrowserAcquisitionCounter(): {
  recordNavigation(purpose: BrowserNavigationPurpose, durationMs: number, fetchAttempts: number | null): void;
  recordConfirmedReuse(count: number): void;
  snapshot(): BrowserAcquisitionEconomics;
} {
  const state = {
    listingAttempts: 0,
    popularityAttempts: 0,
    productPageAttempts: 0,
    additionalColorAttempts: 0,
    confirmedReuse: 0,
    acquisitionDurationMs: 0,
    fetches: 0,
    transportKnown: true,
  };
  return {
    recordNavigation(purpose, durationMs, fetchAttempts) {
      if (purpose === "listing") state.listingAttempts += 1;
      else if (purpose === "popularity") state.popularityAttempts += 1;
      else if (purpose === "product_page") state.productPageAttempts += 1;
      else state.additionalColorAttempts += 1;
      state.acquisitionDurationMs += guardCount(durationMs);
      if (!state.transportKnown) return;
      if (typeof fetchAttempts !== "number" || !Number.isInteger(fetchAttempts) || fetchAttempts < 1) {
        state.transportKnown = false;
        return;
      }
      const next = state.fetches + fetchAttempts;
      if (!whole(next)) {
        state.transportKnown = false;
        return;
      }
      state.fetches = next;
    },
    recordConfirmedReuse(count) {
      state.confirmedReuse += guardCount(count);
    },
    snapshot() {
      const browserNavigation =
        state.listingAttempts + state.popularityAttempts + state.productPageAttempts + state.additionalColorAttempts;
      const transportKnown = state.transportKnown && whole(state.fetches) && state.fetches >= browserNavigation;
      return {
        version: ACQUISITION_ECONOMICS_VERSION,
        channel: "browser",
        listingAttempts: state.listingAttempts,
        popularityAttempts: state.popularityAttempts,
        productPageAttempts: state.productPageAttempts,
        additionalColorAttempts: state.additionalColorAttempts,
        browserNavigation,
        collectorFetches: transportKnown ? state.fetches : "NOT_RECORDED",
        retries: transportKnown ? state.fetches - browserNavigation : "NOT_RECORDED",
        confirmedReuse: state.confirmedReuse,
        acquisitionDurationMs: state.acquisitionDurationMs,
        networkTraffic: "NOT_RECORDED",
      };
    },
  };
}

function countedMeasured(value: MeasuredCount): number | TelemetryToken {
  return value === "NOT_RECORDED" ? "NOT_RECORDED" : counted(value);
}

function browserReading(record: BrowserAcquisitionEconomics): AcquisitionTelemetryReading {
  return {
    serverHttp: "NOT_APPLICABLE",
    browserHttp: "NOT_RECORDED",
    browserChannel: "RECORDED",
    httpAttempts: "NOT_APPLICABLE",
    httpSuccesses: "NOT_APPLICABLE",
    httpFailures: "NOT_APPLICABLE",
    retries: countedMeasured(record.retries),
    listingRequests: counted(record.listingAttempts),
    popularityRequests: counted(record.popularityAttempts),
    productDetailRequests: counted(record.productPageAttempts),
    additionalColorRequests: counted(record.additionalColorAttempts),
    collectionMetadataRequests: "NOT_RECORDED",
    otherRequests: "NOT_RECORDED",
    reusedAcquisitionEvidence: counted(record.confirmedReuse),
    freshPublicObservations: "NOT_RECORDED",
    reusedPublicObservations: "NOT_RECORDED",
    aiCalls: "NOT_RECORDED",
    acquisitionDurationMs: counted(record.acquisitionDurationMs),
    executionDurationMs: "NOT_RECORDED",
    browserNavigation: counted(record.browserNavigation),
    collectorFetches: countedMeasured(record.collectorFetches),
    networkTraffic: "NOT_RECORDED",
  };
}

/** Historical and uninstrumented executions stay NOT_RECORDED. A stored 0 is ZERO. */
export function readAcquisitionTelemetry(value: unknown): AcquisitionTelemetryReading {
  const server = readServerAcquisitionEconomics(value);
  if (server) {
    return {
      serverHttp: "RECORDED",
      browserHttp: "NOT_APPLICABLE",
      browserChannel: "NOT_APPLICABLE",
      httpAttempts: counted(server.httpAttempts),
      httpSuccesses: counted(server.httpSuccesses),
      httpFailures: counted(server.httpFailures),
      retries: counted(server.retries),
      listingRequests: counted(server.listingRequests),
      popularityRequests: counted(server.popularityRequests),
      productDetailRequests: counted(server.productDetailRequests),
      additionalColorRequests: counted(server.additionalColorRequests),
      collectionMetadataRequests: counted(server.collectionMetadataRequests),
      otherRequests: counted(server.otherRequests),
      reusedAcquisitionEvidence: counted(server.reusedAcquisitionEvidence),
      freshPublicObservations: counted(server.freshPublicObservations),
      reusedPublicObservations: counted(server.reusedPublicObservations),
      aiCalls: counted(server.aiCalls),
      acquisitionDurationMs: counted(server.acquisitionDurationMs),
      executionDurationMs: counted(server.executionDurationMs),
      browserNavigation: "NOT_APPLICABLE",
      collectorFetches: "NOT_APPLICABLE",
      networkTraffic: "NOT_APPLICABLE",
    };
  }
  const browser = readBrowserAcquisitionEconomics(value);
  if (browser) return browserReading(browser);
  return blankReading("NOT_RECORDED");
}

export function classifyAcquisitionUrl(rawUrl: string): AcquisitionRequestPurpose {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return "other";
  }
  const path = url.pathname;
  if (/\/collections\/[^/]+\/products\.json$/i.test(path)) return "listing";
  if (/\/collections\/[^/]+\.json$/i.test(path)) return "collection_metadata";
  if (/\/api\/catalog_system\/pub\/products\/search(?:\/|$)/i.test(path)) return "listing";
  if (/\/api\/catalog_system\/pub\/facets\/search(?:\/|$)/i.test(path)) return "collection_metadata";
  if (/\/api\/segments$/i.test(path)) return "collection_metadata";
  if (url.searchParams.get("sort_by") === "best-selling" || url.searchParams.get("tri") === "ventes") {
    return "popularity";
  }
  if (url.searchParams.has("section_id") && /\/collections\/[^/]+$/i.test(path)) return "popularity";
  if (/\/collections\/[^/]+$/i.test(path)) return "listing";
  if (/-p-[^/]+-coul-[^/]+/i.test(path)) return "product_detail";
  if (/-c-\d+/i.test(path)) return "listing";
  return "other";
}

export function isAcquisitionRequestPurpose(value: unknown): value is AcquisitionRequestPurpose {
  return typeof value === "string" && (PURPOSES as readonly string[]).includes(value);
}

type EconomicsState = ServerAcquisitionEconomics;

function emptyEconomics(): EconomicsState {
  return {
    version: ACQUISITION_ECONOMICS_VERSION,
    channel: "server",
    httpAttempts: 0,
    httpSuccesses: 0,
    httpFailures: 0,
    retries: 0,
    listingRequests: 0,
    popularityRequests: 0,
    productDetailRequests: 0,
    additionalColorRequests: 0,
    collectionMetadataRequests: 0,
    otherRequests: 0,
    reusedAcquisitionEvidence: 0,
    freshPublicObservations: 0,
    reusedPublicObservations: 0,
    aiCalls: 0,
    acquisitionDurationMs: 0,
    executionDurationMs: 0,
    browserHttp: "NOT_APPLICABLE",
  };
}

function addPurpose(state: EconomicsState, purpose: AcquisitionRequestPurpose, count: number): void {
  if (purpose === "listing") state.listingRequests += count;
  else if (purpose === "popularity") state.popularityRequests += count;
  else if (purpose === "product_detail") state.productDetailRequests += count;
  else if (purpose === "additional_color") state.additionalColorRequests += count;
  else if (purpose === "collection_metadata") state.collectionMetadataRequests += count;
  else state.otherRequests += count;
}

export type AcquisitionEconomicsLedger = {
  snapshot(): ServerAcquisitionEconomics;
  recordHttp(input: {
    purpose: AcquisitionRequestPurpose;
    attempts: number;
    successes: number;
    failures: number;
    retry: boolean;
    durationMs: number;
  }): void;
  recordReusedAcquisition(count: number): void;
  recordFreshPublicObservations(count: number): void;
  recordReusedPublicObservations(count: number): void;
  /** Acquisition paths do not call a model. This remains the only increment. */
  recordAiCall(count?: number): void;
  addExecution(durationMs: number): void;
};

function guardCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function createAcquisitionEconomicsLedger(stored?: ServerAcquisitionEconomics | null): AcquisitionEconomicsLedger {
  const state = stored ? { ...stored } : emptyEconomics();
  return {
    snapshot() {
      return { ...state };
    },
    recordHttp(input) {
      const attempts = guardCount(input.attempts);
      if (attempts === 0) return;
      const successes = Math.min(guardCount(input.successes), attempts);
      state.httpAttempts += attempts;
      state.httpSuccesses += successes;
      state.httpFailures += attempts - successes;
      if (input.retry) state.retries += 1;
      addPurpose(state, input.purpose, 1);
      state.acquisitionDurationMs += guardCount(input.durationMs);
    },
    recordReusedAcquisition(count) {
      state.reusedAcquisitionEvidence += guardCount(count);
    },
    recordFreshPublicObservations(count) {
      state.freshPublicObservations += guardCount(count);
    },
    recordReusedPublicObservations(count) {
      state.reusedPublicObservations += guardCount(count);
    },
    recordAiCall(count = 1) {
      state.aiCalls += guardCount(count);
    },
    addExecution(durationMs) {
      state.executionDurationMs += guardCount(durationMs);
    },
  };
}

let activeLedger: AcquisitionEconomicsLedger | null = null;

export function bindAcquisitionEconomics(ledger: AcquisitionEconomicsLedger | null): void {
  activeLedger = ledger;
}

export function activeAcquisitionEconomics(): AcquisitionEconomicsLedger | null {
  return activeLedger;
}

export function noteReusedAcquisitionEvidence(count: number): void {
  activeLedger?.recordReusedAcquisition(count);
}

/**
 * Counts one logical acquisition call.
 * `networkAttempts` is the transport's fetch count, including redirects.
 * A mock transport that omits it counts as one attempt.
 * A retry flag counts one reissue and does not add that attempt twice.
 */
export function instrumentAcquisitionFetch(
  fetchPage: MonitorPageFetch,
  ledger: AcquisitionEconomicsLedger,
  now: () => number = Date.now,
): MonitorPageFetch {
  return async (input) => {
    const started = now();
    const result = await fetchPage(input);
    const attempts = result.networkAttempts ?? 1;
    if (attempts <= 0) return result;
    const successes = result.networkSuccesses ?? (result.ok ? 1 : 0);
    const failures = result.networkFailures ?? Math.max(0, attempts - successes);
    const purpose = isAcquisitionRequestPurpose(input.purpose) ? input.purpose : classifyAcquisitionUrl(input.url);
    ledger.recordHttp({
      purpose,
      attempts,
      successes,
      failures,
      retry: input.retry === true,
      durationMs: Math.max(0, now() - started),
    });
    return result;
  };
}

export function jobCanBeginAcquisitionEconomics(input: {
  familiesDiscovered?: number;
  familiesAnalyzed?: number;
  familiesPersisted?: number;
  sources: readonly { phase: string; nextIndex: number; familyUrls?: Readonly<Record<string, string>> }[];
}): boolean {
  if ((input.familiesDiscovered ?? 0) > 0) return false;
  if ((input.familiesAnalyzed ?? 0) > 0) return false;
  if ((input.familiesPersisted ?? 0) > 0) return false;
  return input.sources.every(
    (source) => source.phase === "discover" && source.nextIndex === 0 && Object.keys(source.familyUrls ?? {}).length === 0,
  );
}
