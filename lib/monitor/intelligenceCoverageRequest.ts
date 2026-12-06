/**
 * Customer intelligence coverage request contract.
 * Industry values are request categories. They are not Athena intelligence verticals.
 * This module does not read a session, a database, or a website.
 */

export const COVERAGE_INDUSTRY_IDS = [
  "fashion-apparel",
  "furniture-interior",
  "beauty-cosmetics",
  "automotive",
  "hospitality",
  "other",
] as const;

export type CoverageIndustryId = (typeof COVERAGE_INDUSTRY_IDS)[number];

export const COVERAGE_COMPANY_MAX = 160;
export const COVERAGE_DETAIL_MAX = 160;
export const COVERAGE_REQUIREMENTS_MAX = 2000;
export const COVERAGE_WEBSITE_INPUT_MAX = 500;
export const COVERAGE_WEBSITE_NORMALIZED_MAX = 300;
export const COVERAGE_ORGANIZATION_NAME_MAX = 200;
export const COVERAGE_REQUEST_LIMIT = 10;
export const COVERAGE_REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000;

const ALLOWED_FIELDS = new Set([
  "companyOrBrand",
  "websiteUrl",
  "industry",
  "industryDetail",
  "requirements",
]);

const INDUSTRY_SET = new Set<string>(COVERAGE_INDUSTRY_IDS);
const LINE_CONTROL = /[\u0000-\u001F\u007F]/;
const TEXT_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export type CoverageRequestField =
  | "companyOrBrand"
  | "websiteUrl"
  | "industry"
  | "industryDetail"
  | "requirements"
  | "request";

export type CoverageFieldCode = "required" | "invalid" | "tooLong" | "untrusted";

export type CoverageFieldError = {
  field: CoverageRequestField;
  code: CoverageFieldCode;
};

export type ParsedCoverageRequest = {
  companyOrBrand: string;
  websiteInput: string;
  websiteNormalized: string;
  industry: CoverageIndustryId;
  industryDetail: string | null;
  requirements: string;
};

function tidyLine(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ");
}

function tidyRequirements(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/[^\S\n]+/gu, " ");
}

export function normalizeCoverageComparisonText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function normalizeCoverageWebsite(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const input = raw.normalize("NFKC").trim();
  if (input.length < 8 || input.length > COVERAGE_WEBSITE_INPUT_MAX || /\s/u.test(input)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  let host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host || !host.includes(".") || host.includes("..") || host.startsWith(".") || host.endsWith(".")) {
    return null;
  }
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  const port = parsed.port && parsed.port !== defaultPort ? `:${parsed.port}` : "";
  if (parsed.port && !/^\d{1,5}$/.test(parsed.port)) return null;
  let path = parsed.pathname || "/";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const normalized = `${parsed.protocol}//${host}${port}${path}`;
  if (normalized.length > COVERAGE_WEBSITE_NORMALIZED_MAX) return null;
  return normalized;
}

export function parseCoverageRequest(
  input: unknown,
): { ok: true; value: ParsedCoverageRequest } | { ok: false; errors: CoverageFieldError[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: [{ field: "request", code: "invalid" }] };
  }
  const record = input as Record<string, unknown>;
  const errors: CoverageFieldError[] = [];
  for (const key of Object.keys(record)) {
    if (!ALLOWED_FIELDS.has(key)) {
      errors.push({ field: "request", code: "untrusted" });
      break;
    }
  }

  const company = typeof record.companyOrBrand === "string" ? tidyLine(record.companyOrBrand) : "";
  if (!company) errors.push({ field: "companyOrBrand", code: "required" });
  else if (company.length > COVERAGE_COMPANY_MAX) errors.push({ field: "companyOrBrand", code: "tooLong" });
  else if (LINE_CONTROL.test(company)) errors.push({ field: "companyOrBrand", code: "invalid" });

  const websiteInput = typeof record.websiteUrl === "string" ? record.websiteUrl.normalize("NFKC").trim() : "";
  const websiteNormalized = websiteInput ? normalizeCoverageWebsite(websiteInput) : null;
  if (!websiteInput) errors.push({ field: "websiteUrl", code: "required" });
  else if (websiteInput.length > COVERAGE_WEBSITE_INPUT_MAX) errors.push({ field: "websiteUrl", code: "tooLong" });
  else if (!websiteNormalized) errors.push({ field: "websiteUrl", code: "invalid" });

  const industry = typeof record.industry === "string" ? record.industry.trim() : "";
  if (!industry) errors.push({ field: "industry", code: "required" });
  else if (!INDUSTRY_SET.has(industry)) errors.push({ field: "industry", code: "invalid" });

  const detailRaw = record.industryDetail;
  const detail = typeof detailRaw === "string" ? tidyLine(detailRaw) : "";
  if (detailRaw != null && typeof detailRaw !== "string") {
    errors.push({ field: "industryDetail", code: "invalid" });
  } else if (industry === "other") {
    if (!detail) errors.push({ field: "industryDetail", code: "required" });
    else if (detail.length > COVERAGE_DETAIL_MAX) errors.push({ field: "industryDetail", code: "tooLong" });
    else if (LINE_CONTROL.test(detail)) errors.push({ field: "industryDetail", code: "invalid" });
  } else if (detail) {
    errors.push({ field: "industryDetail", code: "invalid" });
  }

  const requirements = typeof record.requirements === "string" ? tidyRequirements(record.requirements) : "";
  if (!requirements) errors.push({ field: "requirements", code: "required" });
  else if (requirements.length > COVERAGE_REQUIREMENTS_MAX) errors.push({ field: "requirements", code: "tooLong" });
  else if (TEXT_CONTROL.test(requirements)) errors.push({ field: "requirements", code: "invalid" });

  if (errors.length > 0 || !websiteNormalized || !INDUSTRY_SET.has(industry)) {
    return { ok: false, errors: errors.length > 0 ? errors : [{ field: "request", code: "invalid" }] };
  }

  return {
    ok: true,
    value: {
      companyOrBrand: company,
      websiteInput,
      websiteNormalized,
      industry: industry as CoverageIndustryId,
      industryDetail: industry === "other" ? detail : null,
      requirements,
    },
  };
}
