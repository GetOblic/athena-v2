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
] as const;

export type CoverageReasonToken = (typeof COVERAGE_REASON_TOKENS)[number];

export type CategoryCoverageDiagnostic = {
  categoryUrl: string;
  reason: CoverageReasonToken;
  pagesRead: number;
  declaredListingCount: number | null;
  enumeratedProductLinks: number;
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
  if (typeof report.categoryUrl !== "string" || !report.categoryUrl.startsWith("https://")) return null;
  if (report.categoryUrl.includes("<") || report.categoryUrl.length > 300) return null;
  if (typeof report.pagesRead !== "number" || !Number.isInteger(report.pagesRead) || report.pagesRead < 0 || report.pagesRead > 25) {
    return null;
  }
  const declared = report.declaredListingCount;
  const enumerated = report.enumeratedProductLinks;
  if (declared != null && (typeof declared !== "number" || !Number.isInteger(declared) || declared < 0 || declared > 100000)) {
    return null;
  }
  if (typeof enumerated !== "number" || !Number.isInteger(enumerated) || enumerated < 0 || enumerated > 100000) {
    return null;
  }
  return {
    categoryUrl: report.categoryUrl,
    reason: report.reason,
    pagesRead: report.pagesRead,
    declaredListingCount: typeof declared === "number" ? declared : null,
    enumeratedProductLinks: enumerated,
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
    const parsed = parseCategoryCoverageDiagnostic(item);
    if (parsed) byUrl.set(parsed.categoryUrl, parsed);
  }
  for (const item of incoming) {
    const parsed = parseCategoryCoverageDiagnostic(item);
    if (!parsed) continue;
    byUrl.set(parsed.categoryUrl, parsed);
  }
  return [...byUrl.values()]
    .sort((left, right) => left.categoryUrl.localeCompare(right.categoryUrl))
    .slice(0, COVERAGE_DIAGNOSTIC_LIMIT);
}
