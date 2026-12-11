/**
 * Compact acquisition economics for one Monitor execution.
 * Counts live on the job progress document, which already survives a batch yield.
 * Absent economics mean the execution was not instrumented. Zero is a recorded count.
 * Browser HTTP stays unrecorded: the commercial extension package is frozen.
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

export type AcquisitionTelemetryReading = {
  serverHttp: "RECORDED" | TelemetryToken;
  browserHttp: TelemetryToken;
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

/** Historical and uninstrumented executions stay NOT_RECORDED. A stored 0 is ZERO. */
export function readAcquisitionTelemetry(value: unknown): AcquisitionTelemetryReading {
  const record = readServerAcquisitionEconomics(value);
  if (!record) return blankReading("NOT_RECORDED");
  return {
    serverHttp: "RECORDED",
    browserHttp: "NOT_APPLICABLE",
    httpAttempts: counted(record.httpAttempts),
    httpSuccesses: counted(record.httpSuccesses),
    httpFailures: counted(record.httpFailures),
    retries: counted(record.retries),
    listingRequests: counted(record.listingRequests),
    popularityRequests: counted(record.popularityRequests),
    productDetailRequests: counted(record.productDetailRequests),
    additionalColorRequests: counted(record.additionalColorRequests),
    collectionMetadataRequests: counted(record.collectionMetadataRequests),
    otherRequests: counted(record.otherRequests),
    reusedAcquisitionEvidence: counted(record.reusedAcquisitionEvidence),
    freshPublicObservations: counted(record.freshPublicObservations),
    reusedPublicObservations: counted(record.reusedPublicObservations),
    aiCalls: counted(record.aiCalls),
    acquisitionDurationMs: counted(record.acquisitionDurationMs),
    executionDurationMs: counted(record.executionDurationMs),
  };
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
