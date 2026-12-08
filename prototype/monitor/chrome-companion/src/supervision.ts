/**
 * Assignment-scoped lifecycle for a retailer collection.
 * The retailer content script cannot run its own finally handler after the document is destroyed.
 * Durable storage is the record. An in-memory timer is not.
 */

export const SUPERVISION_STORAGE_KEY = "athenaCompanionSupervision";
export const TERMINAL_WATCH_KEY = "athenaCompanionTerminalWatch";
export const SUPERVISION_ALARM = "athena-companion-supervision";

export type SupervisionPhase = "collecting" | "finalizing" | "settled" | "interrupted";

export type SupervisionRecord = {
  jobId: string;
  sourceId: string;
  monitorId: string | null;
  monitorName: string | null;
  tabId: number;
  generation: number;
  contract: string | null;
  startedAt: string;
  absoluteCapAt: string | null;
  lastProgressAt: string;
  phase: SupervisionPhase;
  finishAttempts: number;
};

export type TerminalWatch = {
  jobId: string;
  monitorId: string | null;
  sourceId: string;
};

export type CategoryFinishEvidence = {
  categoryUrl: string;
  categoryId: string | null;
  pagesRead: number;
  declaredListingCount: number | null;
  enumeratedProductLinks: number;
  uniqueFamilies: number;
  naturalEnd: boolean;
  naturalEndEvidence: string | null;
  paginationTermination: string | null;
  safetyBound: boolean;
  accessDenied: boolean;
  extractionFailures: number;
  requestTimeouts: number;
  collectorStopReason: string | null;
  submittedFinishOutcome: string | null;
  serverConfirmedOutcome: string | null;
};

export type CollectionDiagnostic = {
  jobId: string;
  sourceId: string;
  generation: number;
  startedAt: string | null;
  categoryUrl: string | null;
  listingPage: number;
  lastProductUrl: string | null;
  lastAcceptedBatchId: string | null;
  requestTimeout: string | null;
  extractionFailure: string | null;
  contextLost: boolean;
  stopReason: string | null;
  finalizationAttempted: boolean;
  finalizationStatus: string | null;
  retailerTransition: string | null;
  categories: CategoryFinishEvidence[];
};

/** A later write may supply only the category fields it actually observed. */
export type CategoryEvidencePatch = Partial<Omit<CategoryFinishEvidence, "categoryUrl">> & {
  categoryUrl: string;
};

export type DiagnosticPatch = Omit<Partial<CollectionDiagnostic>, "categories"> & {
  jobId: string;
  sourceId: string;
  categories?: readonly CategoryEvidencePatch[];
};

export type SupervisionEvent = "tab-removed" | "document-changed" | "wake" | "popup-closed" | "progress";

export type ActiveSession = { jobId: string; sourceId: string };

export type SupervisionPlan =
  | { action: "ignore" }
  | { action: "retain"; reason: "athena-unavailable" | "attempt-limit" | "finish-in-flight" }
  | { action: "finalize"; jobId: string; sourceId: string; outcome: "interrupted" }
  | { action: "settle-terminal"; jobId: string; sourceId: string; generation: number };

const DIAGNOSTIC_TEXT = 300;
const CATEGORY_EVIDENCE_LIMIT = 8;

export function diagnosticStorageKey(jobId: string, sourceId: string): string {
  return `athenaCompanionDiagnostic:${jobId}:${sourceId}`;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, DIAGNOSTIC_TEXT);
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

export function emptyDiagnostic(jobId: string, sourceId: string, generation = 0): CollectionDiagnostic {
  return {
    jobId,
    sourceId,
    generation,
    startedAt: null,
    categoryUrl: null,
    listingPage: 0,
    lastProductUrl: null,
    lastAcceptedBatchId: null,
    requestTimeout: null,
    extractionFailure: null,
    contextLost: false,
    stopReason: null,
    finalizationAttempted: false,
    finalizationStatus: null,
    retailerTransition: null,
    categories: [],
  };
}

function evidenceToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!trimmed) return null;
  return trimmed.slice(0, 80);
}

function nullableCount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function emptyCategoryEvidence(categoryUrl: string): CategoryFinishEvidence {
  return {
    categoryUrl,
    categoryId: null,
    pagesRead: 0,
    declaredListingCount: null,
    enumeratedProductLinks: 0,
    uniqueFamilies: 0,
    naturalEnd: false,
    naturalEndEvidence: null,
    paginationTermination: null,
    safetyBound: false,
    accessDenied: false,
    extractionFailures: 0,
    requestTimeouts: 0,
    collectorStopReason: null,
    submittedFinishOutcome: null,
    serverConfirmedOutcome: null,
  };
}

function categoryEvidence(value: unknown): CategoryFinishEvidence | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<CategoryFinishEvidence>;
  const categoryUrl = text(record.categoryUrl);
  if (!categoryUrl) return null;
  return {
    categoryUrl,
    categoryId: text(record.categoryId),
    pagesRead: count(record.pagesRead),
    declaredListingCount: nullableCount(record.declaredListingCount),
    enumeratedProductLinks: count(record.enumeratedProductLinks),
    uniqueFamilies: count(record.uniqueFamilies),
    naturalEnd: record.naturalEnd === true,
    naturalEndEvidence: evidenceToken(record.naturalEndEvidence),
    paginationTermination: evidenceToken(record.paginationTermination),
    safetyBound: record.safetyBound === true,
    accessDenied: record.accessDenied === true,
    extractionFailures: count(record.extractionFailures),
    requestTimeouts: count(record.requestTimeouts),
    collectorStopReason: evidenceToken(record.collectorStopReason),
    submittedFinishOutcome: evidenceToken(record.submittedFinishOutcome),
    serverConfirmedOutcome: text(record.serverConfirmedOutcome),
  };
}

function categoryEvidenceList(value: unknown): CategoryFinishEvidence[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const evidence: CategoryFinishEvidence[] = [];
  for (const item of value) {
    const parsed = categoryEvidence(item);
    if (!parsed || seen.has(parsed.categoryUrl)) continue;
    seen.add(parsed.categoryUrl);
    evidence.push(parsed);
    if (evidence.length >= CATEGORY_EVIDENCE_LIMIT) break;
  }
  return evidence;
}

/** Later evidence for the same category fills only the fields that were supplied. */
export function mergeCategoryEvidence(existing: readonly CategoryFinishEvidence[], incoming: unknown): CategoryFinishEvidence[] {
  if (!Array.isArray(incoming)) return categoryEvidenceList(existing);
  const byUrl = new Map(categoryEvidenceList(existing).map((item) => [item.categoryUrl, item]));
  const order = [...byUrl.keys()];
  for (const item of incoming) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const categoryUrl = text(record.categoryUrl);
    if (!categoryUrl) continue;
    const current = byUrl.get(categoryUrl) ?? emptyCategoryEvidence(categoryUrl);
    const next: CategoryFinishEvidence = { ...current, categoryUrl };
    for (const [key, value] of Object.entries(record)) {
      if (key === "categoryUrl" || value === undefined) continue;
      (next as unknown as Record<string, unknown>)[key] = value;
    }
    const parsed = categoryEvidence(next);
    if (!parsed) continue;
    if (!byUrl.has(categoryUrl)) order.push(categoryUrl);
    byUrl.set(categoryUrl, parsed);
  }
  return order.flatMap((url) => {
    const item = byUrl.get(url);
    return item ? [item] : [];
  }).slice(0, CATEGORY_EVIDENCE_LIMIT);
}

export function parseDiagnostic(value: unknown): CollectionDiagnostic | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<CollectionDiagnostic>;
  if (typeof record.jobId !== "string" || !record.jobId) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  return {
    ...emptyDiagnostic(record.jobId, record.sourceId, count(record.generation)),
    startedAt: text(record.startedAt),
    categoryUrl: text(record.categoryUrl),
    listingPage: count(record.listingPage),
    lastProductUrl: text(record.lastProductUrl),
    lastAcceptedBatchId: text(record.lastAcceptedBatchId),
    requestTimeout: text(record.requestTimeout),
    extractionFailure: text(record.extractionFailure),
    contextLost: record.contextLost === true,
    stopReason: text(record.stopReason),
    finalizationAttempted: record.finalizationAttempted === true,
    finalizationStatus: text(record.finalizationStatus),
    retailerTransition: text(record.retailerTransition),
    categories: categoryEvidenceList(record.categories),
  };
}

/** Keep the latest assignment-scoped facts. Credentials and claim tokens are not fields of this record. */
export function mergeDiagnostic(existing: unknown, patch: DiagnosticPatch): CollectionDiagnostic {
  const current = parseDiagnostic(existing) ?? emptyDiagnostic(patch.jobId, patch.sourceId);
  if (current.jobId !== patch.jobId || current.sourceId !== patch.sourceId) {
    return mergeDiagnostic(null, patch);
  }
  const next: Record<string, unknown> = { ...current };
  const generationChanged = typeof patch.generation === "number" && patch.generation !== current.generation;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || key === "categories") continue;
    next[key] = value;
  }
  if (patch.categories !== undefined) {
    next.categories = mergeCategoryEvidence(generationChanged ? [] : current.categories, patch.categories);
  } else if (generationChanged) {
    next.categories = [];
  }
  next.jobId = patch.jobId;
  next.sourceId = patch.sourceId;
  return parseDiagnostic(next) ?? current;
}

export function parseSupervision(value: unknown): SupervisionRecord | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<SupervisionRecord>;
  if (typeof record.jobId !== "string" || !record.jobId) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  if (typeof record.tabId !== "number" || !Number.isInteger(record.tabId)) return null;
  const phase =
    record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" || record.phase === "interrupted"
      ? record.phase
      : null;
  if (!phase) return null;
  return {
    jobId: record.jobId,
    sourceId: record.sourceId,
    monitorId: text(record.monitorId),
    monitorName: text(record.monitorName),
    tabId: record.tabId,
    generation: count(record.generation),
    contract: text(record.contract),
    startedAt: text(record.startedAt) ?? new Date(0).toISOString(),
    absoluteCapAt: text(record.absoluteCapAt),
    lastProgressAt: text(record.lastProgressAt) ?? text(record.startedAt) ?? new Date(0).toISOString(),
    phase,
    finishAttempts: count(record.finishAttempts),
  };
}

export function parseTerminalWatch(value: unknown): TerminalWatch | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<TerminalWatch>;
  if (typeof record.jobId !== "string" || !record.jobId) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  return { jobId: record.jobId, monitorId: text(record.monitorId), sourceId: record.sourceId };
}

/**
 * Decide whether a destroyed collection context may finish this retailer.
 * A live content script, a closed popup, and a different assignment are not interruptions of this retailer.
 */
export function planCollectionSupervision(input: {
  record: SupervisionRecord | null;
  event: SupervisionEvent;
  tabId?: number;
  pingAlive: boolean | null;
  session: ActiveSession | "none" | "unavailable";
  maxFinishAttempts?: number;
}): SupervisionPlan {
  const record = input.record;
  if (!record) return { action: "ignore" };
  if (record.phase === "settled" || record.phase === "interrupted") return { action: "ignore" };
  if (input.event === "popup-closed" || input.event === "progress") return { action: "ignore" };

  const tabEvent = input.event === "tab-removed" || input.event === "document-changed";
  const sameTab = tabEvent && input.tabId === record.tabId;
  const confirmedTerminal = input.session === "none";
  const wakeLost = input.event === "wake" && (input.pingAlive === false || confirmedTerminal);
  if (!sameTab && !wakeLost) return { action: "ignore" };
  if (input.session === "none") {
    return {
      action: "settle-terminal",
      jobId: record.jobId,
      sourceId: record.sourceId,
      generation: record.generation,
    };
  }
  if (input.pingAlive === true) return { action: "ignore" };
  if (input.session === "unavailable") return { action: "retain", reason: "athena-unavailable" };
  if (record.phase === "finalizing") return { action: "retain", reason: "finish-in-flight" };
  if (record.finishAttempts >= (input.maxFinishAttempts ?? 3)) return { action: "retain", reason: "attempt-limit" };
  if (input.session.jobId !== record.jobId || input.session.sourceId !== record.sourceId) return { action: "ignore" };
  return { action: "finalize", jobId: record.jobId, sourceId: record.sourceId, outcome: "interrupted" };
}

/**
 * Local settlement after Athena confirms this assignment is gone.
 * A live collector, a newer generation, or a different job or retailer is left alone.
 * This does not invent a server finish outcome.
 */
export function commitTerminalSettlement(input: {
  latest: SupervisionRecord | null;
  expectedJobId: string;
  expectedSourceId: string;
  expectedGeneration: number;
  collectorAlive: boolean;
}): SupervisionRecord | null {
  const latest = input.latest;
  if (input.collectorAlive || !latest) return null;
  if (latest.jobId !== input.expectedJobId || latest.sourceId !== input.expectedSourceId) return null;
  if (latest.generation !== input.expectedGeneration) return null;
  if (latest.phase !== "collecting" && latest.phase !== "finalizing") return null;
  return { ...latest, phase: "settled" };
}

export function sessionFromResponse(response: unknown): ActiveSession | "none" | "unavailable" {
  if (!response || typeof response !== "object") return "unavailable";
  const record = response as { ok?: unknown; assignment?: { jobId?: unknown; sourceId?: unknown }; error?: { code?: unknown } };
  const assignment = record.assignment;
  if (assignment && typeof assignment.jobId === "string" && typeof assignment.sourceId === "string") {
    return { jobId: assignment.jobId, sourceId: assignment.sourceId };
  }
  const code = record.error && typeof record.error.code === "string" ? record.error.code : "";
  if (record.ok === false && code === "NOT_FOUND") return "none";
  if (record.ok === true && !assignment) return "none";
  return "unavailable";
}
