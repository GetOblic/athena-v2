"use client";

import { useState, type FormEvent } from "react";

import {
  COVERAGE_INDUSTRY_IDS,
  parseCoverageRequest,
  type CoverageFieldError,
  type CoverageRequestField,
} from "@/lib/monitor/intelligenceCoverageRequest";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import {
  monitorFieldClass,
  monitorPrimaryClass as primaryClass,
  monitorSecondaryClass as secondaryClass,
} from "@/components/monitor/monitorInteraction";

const fieldClass = `${monitorFieldClass} disabled:opacity-60`;

type Confirmation = { id: string };

function fieldMessage(
  errors: CoverageFieldError[],
  field: CoverageRequestField,
  copy: TenantMessages["monitor"]["intelligence"]["coverageRequest"]["errors"],
): string | null {
  const error = errors.find((item) => item.field === field);
  if (!error) return null;
  if (error.code === "tooLong") return copy.tooLong;
  if (field === "websiteUrl") return copy.website;
  if (field === "industryDetail" && error.code !== "required") return copy.industryDetail;
  if (error.code === "required") return copy.required;
  return copy.invalid;
}

export function IntelligenceCoverageRequest({
  copy,
  onBackToMonitors,
  onBackToNetwork,
}: {
  copy: TenantMessages["monitor"];
  onBackToMonitors?: () => void;
  onBackToNetwork?: () => void;
}) {
  const formCopy = copy.intelligence.coverageRequest;
  const [companyOrBrand, setCompanyOrBrand] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [industry, setIndustry] = useState("");
  const [industryDetail, setIndustryDetail] = useState("");
  const [requirements, setRequirements] = useState("");
  const [fieldErrors, setFieldErrors] = useState<CoverageFieldError[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const parsed = parseCoverageRequest({
      companyOrBrand,
      websiteUrl,
      industry,
      industryDetail: industry === "other" ? industryDetail : "",
      requirements,
    });
    if (!parsed.ok) {
      setFieldErrors(parsed.errors);
      setFormError(null);
      return;
    }
    setFieldErrors([]);
    setFormError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/monitor/coverage-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          companyOrBrand,
          websiteUrl,
          industry,
          industryDetail: industry === "other" ? industryDetail : "",
          requirements,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        coverageRequest?: { id?: string };
        error?: { code?: string };
      } | null;
      const requestId = payload?.coverageRequest?.id;
      if (!response.ok || payload?.ok !== true || typeof requestId !== "string" || !requestId) {
        const code = payload?.error?.code;
        setFormError(
          code === "RATE_LIMITED"
            ? formCopy.errors.rateLimit
            : code === "ENTITLEMENT_REQUIRED"
              ? formCopy.errors.entitlement
              : code === "IDENTITY_UNAVAILABLE"
                ? formCopy.errors.identity
                : code === "UNAUTHORIZED"
                  ? formCopy.errors.unauthorized
                  : code === "INVALID_REQUEST"
                    ? formCopy.errors.invalid
                    : formCopy.errors.failed,
        );
        return;
      }
      setConfirmation({ id: requestId });
    } catch {
      setFormError(formCopy.errors.failed);
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmation) {
    return (
      <div data-coverage-confirmation className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-5">
        <h3 className="text-lg font-semibold text-white">{formCopy.successTitle}</h3>
        <p className="mt-3 text-sm leading-6 text-white/75">{formCopy.successBody}</p>
        <p className="mt-4 text-sm text-white/80">
          <span className="text-white/45">{formCopy.referenceLabel} </span>
          <span className="font-medium text-white">{confirmation.id}</span>
        </p>
        {onBackToMonitors || onBackToNetwork ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {onBackToMonitors ? (
              <button type="button" className={secondaryClass} onClick={onBackToMonitors}>
                {formCopy.backToMonitors}
              </button>
            ) : null}
            {onBackToNetwork ? (
              <button type="button" className={secondaryClass} onClick={onBackToNetwork}>
                {formCopy.backToNetwork}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  const readiness = parseCoverageRequest({
    companyOrBrand,
    websiteUrl,
    industry,
    industryDetail: industry === "other" ? industryDetail : "",
    requirements,
  });
  const incomplete = !readiness.ok;
  const companyError = fieldMessage(fieldErrors, "companyOrBrand", formCopy.errors);
  const websiteError = fieldMessage(fieldErrors, "websiteUrl", formCopy.errors);
  const industryError = fieldMessage(fieldErrors, "industry", formCopy.errors);
  const detailError = fieldMessage(fieldErrors, "industryDetail", formCopy.errors);
  const requirementsError = fieldMessage(fieldErrors, "requirements", formCopy.errors);

  return (
    <form data-coverage-request className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-5" onSubmit={onSubmit} noValidate>
      <h3 className="text-lg font-semibold text-white">{formCopy.title}</h3>
      <p className="mt-2 text-sm leading-6 text-white/75">{formCopy.description}</p>
      <p className="mt-2 text-sm leading-6 text-white/55">{formCopy.supporting}</p>
      <div className="mt-5 space-y-4">
        <label className="block text-sm" htmlFor="coverage-company">
          <span className="mb-1 block text-white/70">{formCopy.companyLabel}</span>
          <input
            id="coverage-company"
            className={fieldClass}
            value={companyOrBrand}
            disabled={submitting}
            aria-invalid={companyError ? true : undefined}
            onChange={(event) => setCompanyOrBrand(event.target.value)}
          />
          {companyError ? <span className="mt-1 block text-xs text-rose-200">{companyError}</span> : null}
        </label>
        <label className="block text-sm" htmlFor="coverage-website">
          <span className="mb-1 block text-white/70">{formCopy.websiteLabel}</span>
          <input
            id="coverage-website"
            className={fieldClass}
            value={websiteUrl}
            inputMode="url"
            autoComplete="url"
            disabled={submitting}
            aria-invalid={websiteError ? true : undefined}
            onChange={(event) => setWebsiteUrl(event.target.value)}
          />
          {websiteError ? <span className="mt-1 block text-xs text-rose-200">{websiteError}</span> : null}
        </label>
        <label className="block text-sm" htmlFor="coverage-industry">
          <span className="mb-1 block text-white/70">{formCopy.industryLabel}</span>
          <select
            id="coverage-industry"
            className={fieldClass}
            value={industry}
            disabled={submitting}
            aria-invalid={industryError ? true : undefined}
            onChange={(event) => setIndustry(event.target.value)}
          >
            <option value="">{formCopy.industryLabel}</option>
            {COVERAGE_INDUSTRY_IDS.map((industryId) => (
              <option key={industryId} value={industryId}>
                {formCopy.industries[industryId]}
              </option>
            ))}
          </select>
          {industryError ? <span className="mt-1 block text-xs text-rose-200">{industryError}</span> : null}
        </label>
        {industry === "other" ? (
          <label className="block text-sm" htmlFor="coverage-industry-detail">
            <span className="mb-1 block text-white/70">{formCopy.industryDetailLabel}</span>
            <input
              id="coverage-industry-detail"
              className={fieldClass}
              value={industryDetail}
              disabled={submitting}
              aria-invalid={detailError ? true : undefined}
              onChange={(event) => setIndustryDetail(event.target.value)}
            />
            {detailError ? <span className="mt-1 block text-xs text-rose-200">{detailError}</span> : null}
          </label>
        ) : null}
        <label className="block text-sm" htmlFor="coverage-requirements">
          <span className="mb-1 block text-white/70">{formCopy.requirementsLabel}</span>
          <textarea
            id="coverage-requirements"
            className={`${fieldClass} min-h-28`}
            value={requirements}
            disabled={submitting}
            aria-invalid={requirementsError ? true : undefined}
            onChange={(event) => setRequirements(event.target.value)}
          />
          {requirementsError ? <span className="mt-1 block text-xs text-rose-200">{requirementsError}</span> : null}
        </label>
      </div>
      {formError ? (
        <p className="mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100" role="alert">
          {formError}
        </p>
      ) : null}
      <button
        type="submit"
        className={`${incomplete && !submitting ? secondaryClass : primaryClass} mt-5`}
        disabled={submitting || incomplete}
        aria-busy={submitting}
        aria-describedby={incomplete && !submitting ? "coverage-submit-reason" : undefined}
      >
        {submitting ? formCopy.submitting : formCopy.submit}
      </button>
      {incomplete && !submitting ? (
        <p id="coverage-submit-reason" data-coverage-submit-reason className="mt-2 text-sm leading-6 text-white/75">
          {formCopy.completeFields}
        </p>
      ) : null}
    </form>
  );
}
