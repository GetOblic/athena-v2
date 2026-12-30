import { formatMonitorDate } from "@/lib/monitor/monitorDate";
import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { MonitorInfoDisclosure } from "@/components/monitor/MonitorInfoDisclosure";

export type ProductLifecyclePresentationCopy = TenantMessages["monitor"]["intelligence"]["lifecycle"];

function observedDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatMonitorDate(parsed, locale);
}

function spanLabel(
  reading: CustomerProductLifecycleReading,
  copy: ProductLifecyclePresentationCopy,
): string {
  const days = reading.observedSpanDays;
  if (days == null) return copy.unknown;
  // A single retained observation does not establish longevity. Do not present 0 days.
  if (
    days === 0 &&
    reading.firstObservedAt != null &&
    reading.firstObservedAt === reading.latestObservedAt
  ) {
    return copy.unknown;
  }
  if (days === 1) return copy.spanOne;
  return interpolateTenantMessage(copy.spanDays, { count: String(days) });
}

export function ProductLifecycleIndicators({
  reading,
  copy,
  locale,
  infoLabel,
  trackingPeriodExplanation,
}: {
  reading: CustomerProductLifecycleReading;
  copy: ProductLifecyclePresentationCopy;
  locale: string;
  infoLabel?: string;
  trackingPeriodExplanation?: string;
}) {
  const first = observedDate(reading.firstObservedAt, locale) ?? copy.unknown;
  const latest = observedDate(reading.latestObservedAt, locale) ?? copy.unknown;
  const span = spanLabel(reading, copy);
  const duplicateQualification =
    Boolean(trackingPeriodExplanation) && trackingPeriodExplanation === copy.qualification;
  return (
    <details className="rounded-2xl border border-white/10 px-3 py-2 text-xs text-white/60" data-product-lifecycle>
      <summary className="cursor-pointer text-white/70">{copy.details}</summary>
      <ul className="mt-2 space-y-1">
        <li data-lifecycle-first={reading.firstObservedAt ?? "unknown"}>
          {copy.firstObserved}: {first}
        </li>
        <li data-lifecycle-latest={reading.latestObservedAt ?? "unknown"}>
          {copy.latestObserved}: {latest}
        </li>
        <li data-lifecycle-span={reading.observedSpanDays ?? "unknown"}>
          {infoLabel && trackingPeriodExplanation ? (
            <MonitorInfoDisclosure label={infoLabel} heading={`${copy.observedSpan}: ${span}`}>
              {trackingPeriodExplanation}
            </MonitorInfoDisclosure>
          ) : (
            <>
              {copy.observedSpan}: {span}
            </>
          )}
        </li>
        {reading.reappearance ? (
          <li data-lifecycle-reappearance="true">{copy.reappearance}</li>
        ) : null}
        {reading.disappearance ? (
          <li data-lifecycle-disappearance="true">{copy.disappearance}</li>
        ) : null}
      </ul>
      <p
        className={`mt-1.5 text-[11px] leading-4 text-white/45 ${
          duplicateQualification ? "[[data-product-lifecycle]:has([data-monitor-info][open])_&]:hidden" : ""
        }`}
        data-lifecycle-qualification
      >
        {copy.qualification}
      </p>
      {reading.disappearance || reading.reappearance ? (
        <p className="mt-1 text-[11px] leading-4 text-white/45">{copy.scopeQualification}</p>
      ) : null}
    </details>
  );
}
