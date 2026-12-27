/**
 * One compact category diagnostic. No HTML and no raw listing logs.
 * Optional on older companion finish reports.
 */

export const COVERAGE_REASON_TOKENS = [
  "natural_end",
  "load_more",
  "declared_mismatch",
  "declared_conflict",
  "pagination_safety_bound",
  "request_safety_bound",
  "extraction_failure",
  "request_timeout",
  "access_denied",
  "unconfirmed_natural_end",
  /** The finish named a category and did not supply a known reason. Counts stay null when absent. */
  "unconfirmed",
] as const;

export type CoverageReasonToken = (typeof COVERAGE_REASON_TOKENS)[number];

/**
 * The clause that closed or rejected the last listing page.
 * Unique product URLs are a different quantity and stay on enumeratedProductLinks.
 */
export const COMPLETION_CLAUSES = [
  "declared_count",
  "offset_unknown",
  "offset_gap",
  "missing_card_identity",
  "rendered_count_disagrees",
  "page_bound",
  "card_total_disagrees",
  "link_total_disagrees",
  "declared_conflict",
  /** The public collection endpoint ended before the admin product count. */
  "endpoint_exhausted",
  "next_page",
  "load_more",
  "earlier_page",
  "disabled_pager",
  "unresolved",
] as const;

export type CompletionClause = (typeof COMPLETION_CLAUSES)[number];

export const LISTING_IDENTITY_KINDS = ["color_card", "product_link"] as const;
export type ListingIdentityKind = (typeof LISTING_IDENTITY_KINDS)[number];

/** Terminal page facts. No HTML, no card ids, no product URLs. */
export type ListingCompletionDiagnostic = {
  clause: CompletionClause;
  /** Cards or links the declared total still required on the terminal page. */
  expectedFinalCount: number | null;
  /** Cards or links actually read on the terminal page. */
  actualFinalCount: number | null;
  declaredTotal: number | null;
  /** Unique color cards when SFRA paging is present, otherwise unique product links. */
  uniqueIdentities: number | null;
  identity: ListingIdentityKind;
  termination: ListingEvidenceName;
  /**
   * Secondary retailer display counter. It does not decide completion.
   * Absent on a 0.4.0 finish and on an earlier 0.4.1 finish.
   */
  renderedCount?: number | null;
  /** True when that counter disagrees with the unique color-card count. Absent when the finish omitted it. */
  renderedCountDisagrees?: boolean;
  /** JSON page that held the last products. Absent on an SFRA finish. */
  terminalPage?: number | null;
  /** Products read on that JSON page. Absent on an SFRA finish. */
  observedPageSize?: number | null;
};

export const POPULARITY_TERMINAL_REASONS = [
  "not_provided",
  "sort_absent",
  "sort_unconfirmed",
  "access_denied",
  "request_failed",
  "repeated_page",
  "page_bound",
  "denominator_conflict",
  "declared_mismatch",
  "declared_conflict",
  "incomplete",
  "declared_count",
] as const;

export type PopularityTerminalReason = (typeof POPULARITY_TERMINAL_REASONS)[number];

/** Listing-only popularity walk. Positions are not stored here. */
export type PopularityCoverageDiagnostic = {
  sortDiscovered: boolean;
  sortConfirmed: boolean;
  attempted: boolean;
  pagesRead: number | null;
  declaredDenominator: number | null;
  enumeratedDenominator: number | null;
  terminalReason: PopularityTerminalReason;
  ranking: "accepted" | "rejected";
};

const LISTING_EVIDENCE_NAMES = [
  "next_page",
  "load_more",
  "declared_count",
  /** Public collection JSON ended. Distinct from declared-count completion. */
  "endpoint_exhausted",
  "earlier_page",
  "disabled_pager",
  "declared_mismatch",
  "declared_conflict",
  "unresolved",
] as const;

export type ListingEvidenceName = (typeof LISTING_EVIDENCE_NAMES)[number];

export type CategoryCoverageDiagnostic = {
  categoryUrl: string;
  reason: CoverageReasonToken;
  /** Null when the finish did not supply a count. Zero is not invented. */
  pagesRead: number | null;
  declaredListingCount: number | null;
  enumeratedProductLinks: number | null;
  /** Absent on a 0.4.0 finish. */
  completion?: ListingCompletionDiagnostic;
  /** Absent on a 0.4.0 finish. */
  popularity?: PopularityCoverageDiagnostic;
  /** Shopify JSON and storefront universes. Absent on an SFRA finish. */
  reconciliation?: {
    matchedProductCount: number;
    jsonOnlyCount: number;
    storefrontOnlyCount: number;
  };
};

const NATURAL = new Set(["declared_count", "earlier_page", "disabled_pager", "natural_end"]);

export function coverageReason(input: {
  accessDenied: boolean;
  requestTimeouts: number;
  extractionFailures: number;
  paginationSafetyBound: boolean;
  requestSafetyBound: boolean;
  evidence: string | null;
  naturalEnd: boolean;
}): CoverageReasonToken {
  if (input.accessDenied) return "access_denied";
  if (input.requestTimeouts > 0) return "request_timeout";
  if (input.extractionFailures > 0) return "extraction_failure";
  if (input.paginationSafetyBound) return "pagination_safety_bound";
  if (input.requestSafetyBound) return "request_safety_bound";
  if (input.evidence === "load_more") return "load_more";
  if (input.evidence === "declared_mismatch") return "declared_mismatch";
  if (input.evidence === "declared_conflict") return "declared_conflict";
  if (input.naturalEnd && input.evidence != null && NATURAL.has(input.evidence)) return "natural_end";
  return "unconfirmed_natural_end";
}

export function isCoverageReason(value: unknown): value is CoverageReasonToken {
  return typeof value === "string" && (COVERAGE_REASON_TOKENS as readonly string[]).includes(value);
}

function boundedCount(value: unknown, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) return null;
  return value;
}

function optionalCount(value: unknown, max: number): number | null | undefined {
  if (value == null) return null;
  return boundedCount(value, max);
}

function isCompletionClause(value: unknown): value is CompletionClause {
  return typeof value === "string" && (COMPLETION_CLAUSES as readonly string[]).includes(value);
}

function isListingEvidenceName(value: unknown): value is ListingEvidenceName {
  return typeof value === "string" && (LISTING_EVIDENCE_NAMES as readonly string[]).includes(value);
}

function isPopularityTerminal(value: unknown): value is PopularityTerminalReason {
  return typeof value === "string" && (POPULARITY_TERMINAL_REASONS as readonly string[]).includes(value);
}

function parseCompletion(value: unknown): ListingCompletionDiagnostic | undefined {
  if (value == null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (!isCompletionClause(record.clause) || !isListingEvidenceName(record.termination)) return undefined;
  if (record.identity !== "color_card" && record.identity !== "product_link") return undefined;
  const expectedFinalCount = optionalCount(record.expectedFinalCount, 100000);
  const actualFinalCount = optionalCount(record.actualFinalCount, 100000);
  const declaredTotal = optionalCount(record.declaredTotal, 100000);
  const uniqueIdentities = optionalCount(record.uniqueIdentities, 100000);
  if (record.expectedFinalCount != null && expectedFinalCount == null) return undefined;
  if (record.actualFinalCount != null && actualFinalCount == null) return undefined;
  if (record.declaredTotal != null && declaredTotal == null) return undefined;
  if (record.uniqueIdentities != null && uniqueIdentities == null) return undefined;
  const rendered = secondaryRenderedEvidence(record);
  return {
    clause: record.clause,
    expectedFinalCount: expectedFinalCount ?? null,
    actualFinalCount: actualFinalCount ?? null,
    declaredTotal: declaredTotal ?? null,
    uniqueIdentities: uniqueIdentities ?? null,
    identity: record.identity,
    termination: record.termination,
    ...rendered,
  };
}

/**
 * A missing or unbounded secondary counter is omitted.
 * It does not discard an otherwise valid completion record.
 */
function secondaryRenderedEvidence(
  record: Record<string, unknown>,
): Pick<ListingCompletionDiagnostic, "renderedCount" | "renderedCountDisagrees" | "terminalPage" | "observedPageSize"> {
  const evidence: Pick<ListingCompletionDiagnostic, "renderedCount" | "renderedCountDisagrees" | "terminalPage" | "observedPageSize"> = {};
  if ("renderedCount" in record) {
    const renderedCount = optionalCount(record.renderedCount, 100000);
    if (record.renderedCount == null || renderedCount != null) evidence.renderedCount = renderedCount ?? null;
  }
  if ("renderedCountDisagrees" in record && typeof record.renderedCountDisagrees === "boolean") {
    evidence.renderedCountDisagrees = record.renderedCountDisagrees;
  }
  if ("terminalPage" in record) {
    const terminalPage = optionalCount(record.terminalPage, 100000);
    if (record.terminalPage == null || terminalPage != null) evidence.terminalPage = terminalPage ?? null;
  }
  if ("observedPageSize" in record) {
    const observedPageSize = optionalCount(record.observedPageSize, 100000);
    if (record.observedPageSize == null || observedPageSize != null) evidence.observedPageSize = observedPageSize ?? null;
  }
  return evidence;
}

function parsePopularity(value: unknown): PopularityCoverageDiagnostic | undefined {
  if (value == null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (!isPopularityTerminal(record.terminalReason)) return undefined;
  if (record.ranking !== "accepted" && record.ranking !== "rejected") return undefined;
  if (typeof record.sortDiscovered !== "boolean" || typeof record.sortConfirmed !== "boolean" || typeof record.attempted !== "boolean") {
    return undefined;
  }
  const pagesRead = optionalCount(record.pagesRead, 25);
  const declaredDenominator = optionalCount(record.declaredDenominator, 100000);
  const enumeratedDenominator = optionalCount(record.enumeratedDenominator, 100000);
  if (record.pagesRead != null && pagesRead == null) return undefined;
  if (record.declaredDenominator != null && declaredDenominator == null) return undefined;
  if (record.enumeratedDenominator != null && enumeratedDenominator == null) return undefined;
  return {
    sortDiscovered: record.sortDiscovered,
    sortConfirmed: record.sortConfirmed,
    attempted: record.attempted,
    pagesRead: pagesRead ?? null,
    declaredDenominator: declaredDenominator ?? null,
    enumeratedDenominator: enumeratedDenominator ?? null,
    terminalReason: record.terminalReason,
    ranking: record.ranking,
  };
}

function parseReconciliation(value: unknown): CategoryCoverageDiagnostic["reconciliation"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const matchedProductCount = boundedCount(record.matchedProductCount, 100000);
  const jsonOnlyCount = boundedCount(record.jsonOnlyCount, 100000);
  const storefrontOnlyCount = boundedCount(record.storefrontOnlyCount, 100000);
  if (matchedProductCount == null || jsonOnlyCount == null || storefrontOnlyCount == null) return undefined;
  return { matchedProductCount, jsonOnlyCount, storefrontOnlyCount };
}

function withBoundedFacts(diagnostic: CategoryCoverageDiagnostic, report: object): CategoryCoverageDiagnostic {
  const record = report as { completion?: unknown; popularity?: unknown; reconciliation?: unknown };
  const completion = parseCompletion(record.completion);
  const popularity = parsePopularity(record.popularity);
  const reconciliation = parseReconciliation(record.reconciliation);
  return {
    ...diagnostic,
    ...(completion ? { completion } : {}),
    ...(popularity ? { popularity } : {}),
    ...(reconciliation ? { reconciliation } : {}),
  };
}

function categoryUrlOf(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("https://")) return null;
  if (value.includes("<") || value.length > 300) return null;
  return value;
}

/** One diagnostic per category, matching the companion evidence cap. No HTML. */
export const COVERAGE_DIAGNOSTIC_LIMIT = 8;

export function parseCategoryCoverageDiagnostic(report: {
  categoryUrl?: unknown;
  reason?: unknown;
  pagesRead?: unknown;
  declaredListingCount?: unknown;
  enumeratedProductLinks?: unknown;
  completion?: unknown;
  popularity?: unknown;
}): CategoryCoverageDiagnostic | null {
  if (!isCoverageReason(report.reason)) return null;
  const categoryUrl = categoryUrlOf(report.categoryUrl);
  const pagesRead = boundedCount(report.pagesRead, 25);
  const enumeratedProductLinks = boundedCount(report.enumeratedProductLinks, 100000);
  if (!categoryUrl || pagesRead == null || enumeratedProductLinks == null) return null;
  const declaredListingCount = boundedCount(report.declaredListingCount, 100000);
  if (report.declaredListingCount != null && declaredListingCount == null) return null;
  return withBoundedFacts(
    {
      categoryUrl,
      reason: report.reason,
      pagesRead,
      declaredListingCount,
      enumeratedProductLinks,
    },
    report,
  );
}

/**
 * A finish that names a category is retained.
 * A legacy or incomplete payload uses `unconfirmed` and does not receive invented counts.
 */
export function retainFinishCoverageDiagnostic(report: {
  categoryUrl?: unknown;
  reason?: unknown;
  pagesRead?: unknown;
  declaredListingCount?: unknown;
  enumeratedProductLinks?: unknown;
  completion?: unknown;
  popularity?: unknown;
}): CategoryCoverageDiagnostic | null {
  const categoryUrl = categoryUrlOf(report.categoryUrl);
  if (!categoryUrl) return null;
  return withBoundedFacts(
    {
      categoryUrl,
      reason: isCoverageReason(report.reason) ? report.reason : "unconfirmed",
      pagesRead: boundedCount(report.pagesRead, 25),
      declaredListingCount: boundedCount(report.declaredListingCount, 100000),
      enumeratedProductLinks: boundedCount(report.enumeratedProductLinks, 100000),
    },
    report,
  );
}

function preferDiagnostic(
  current: CategoryCoverageDiagnostic | undefined,
  incoming: CategoryCoverageDiagnostic,
): CategoryCoverageDiagnostic {
  if (!current) return incoming;
  const completion = incoming.completion ?? current.completion;
  const popularity = incoming.popularity ?? current.popularity;
  const reconciliation = incoming.reconciliation ?? current.reconciliation;
  const facts = {
    ...(completion ? { completion } : {}),
    ...(popularity ? { popularity } : {}),
    ...(reconciliation ? { reconciliation } : {}),
  };
  if (incoming.reason === "unconfirmed" && current.reason !== "unconfirmed") {
    return {
      ...current,
      pagesRead: incoming.pagesRead ?? current.pagesRead,
      declaredListingCount: incoming.declaredListingCount ?? current.declaredListingCount,
      enumeratedProductLinks: incoming.enumeratedProductLinks ?? current.enumeratedProductLinks,
      ...facts,
    };
  }
  return {
    categoryUrl: incoming.categoryUrl,
    reason: incoming.reason,
    pagesRead: incoming.pagesRead ?? current.pagesRead,
    declaredListingCount: incoming.declaredListingCount ?? current.declaredListingCount,
    enumeratedProductLinks: incoming.enumeratedProductLinks ?? current.enumeratedProductLinks,
    ...facts,
  };
}

/** Later evidence for the same category URL replaces the earlier compact diagnostic. */
export function mergeCategoryCoverageDiagnostics(
  existing: readonly CategoryCoverageDiagnostic[] | undefined,
  incoming: readonly {
    categoryUrl?: unknown;
    reason?: unknown;
    pagesRead?: unknown;
    declaredListingCount?: unknown;
    enumeratedProductLinks?: unknown;
    completion?: unknown;
    popularity?: unknown;
  }[],
): CategoryCoverageDiagnostic[] {
  const byUrl = new Map<string, CategoryCoverageDiagnostic>();
  for (const item of existing ?? []) {
    const parsed = retainFinishCoverageDiagnostic(item);
    if (parsed) byUrl.set(parsed.categoryUrl, parsed);
  }
  for (const item of incoming) {
    const parsed = retainFinishCoverageDiagnostic(item);
    if (!parsed) continue;
    byUrl.set(parsed.categoryUrl, preferDiagnostic(byUrl.get(parsed.categoryUrl), parsed));
  }
  return [...byUrl.values()]
    .sort((left, right) => left.categoryUrl.localeCompare(right.categoryUrl))
    .slice(0, COVERAGE_DIAGNOSTIC_LIMIT);
}
