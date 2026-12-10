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

export type CategoryCoverageDiagnostic = {
  categoryUrl: string;
  reason: CoverageReasonToken;
  /** Null when the finish did not supply a count. Zero is not invented. */
  pagesRead: number | null;
  declaredListingCount: number | null;
  enumeratedProductLinks: number | null;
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
}): CategoryCoverageDiagnostic | null {
  if (!isCoverageReason(report.reason)) return null;
  const categoryUrl = categoryUrlOf(report.categoryUrl);
  const pagesRead = boundedCount(report.pagesRead, 25);
  const enumeratedProductLinks = boundedCount(report.enumeratedProductLinks, 100000);
  if (!categoryUrl || pagesRead == null || enumeratedProductLinks == null) return null;
  const declaredListingCount = boundedCount(report.declaredListingCount, 100000);
  if (report.declaredListingCount != null && declaredListingCount == null) return null;
  return {
    categoryUrl,
    reason: report.reason,
    pagesRead,
    declaredListingCount,
    enumeratedProductLinks,
  };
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
}): CategoryCoverageDiagnostic | null {
  const categoryUrl = categoryUrlOf(report.categoryUrl);
  if (!categoryUrl) return null;
  return {
    categoryUrl,
    reason: isCoverageReason(report.reason) ? report.reason : "unconfirmed",
    pagesRead: boundedCount(report.pagesRead, 25),
    declaredListingCount: boundedCount(report.declaredListingCount, 100000),
    enumeratedProductLinks: boundedCount(report.enumeratedProductLinks, 100000),
  };
}

function preferDiagnostic(
  current: CategoryCoverageDiagnostic | undefined,
  incoming: CategoryCoverageDiagnostic,
): CategoryCoverageDiagnostic {
  if (!current) return incoming;
  if (incoming.reason === "unconfirmed" && current.reason !== "unconfirmed") {
    return {
      ...current,
      pagesRead: incoming.pagesRead ?? current.pagesRead,
      declaredListingCount: incoming.declaredListingCount ?? current.declaredListingCount,
      enumeratedProductLinks: incoming.enumeratedProductLinks ?? current.enumeratedProductLinks,
    };
  }
  return {
    categoryUrl: incoming.categoryUrl,
    reason: incoming.reason,
    pagesRead: incoming.pagesRead ?? current.pagesRead,
    declaredListingCount: incoming.declaredListingCount ?? current.declaredListingCount,
    enumeratedProductLinks: incoming.enumeratedProductLinks ?? current.enumeratedProductLinks,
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
