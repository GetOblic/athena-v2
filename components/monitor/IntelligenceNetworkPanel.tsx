"use client";

import type { CustomerIntelligenceCatalog } from "@/lib/monitor/monitorDashboard";
import type { TenantMessages } from "@/lib/tenantI18n/types";

import { IntelligenceCoverageRequest } from "@/components/monitor/IntelligenceCoverageRequest";

const secondaryClass =
  "inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]";

function monogram(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toLocaleUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toLocaleUpperCase())
    .join("");
}

export function IntelligenceNetworkPanel({
  copy,
  catalog,
  showRequest,
  onRequestSource,
  onClose,
  onBackToNetwork,
}: {
  copy: TenantMessages["monitor"];
  catalog: CustomerIntelligenceCatalog;
  showRequest: boolean;
  onRequestSource: () => void;
  onClose: () => void;
  onBackToNetwork?: () => void;
}) {
  const intelligence = copy.intelligence;
  const industryName = (industryId: string, fallback: string) =>
    intelligence.industries[industryId as keyof typeof intelligence.industries] ?? fallback;
  return (
    <section data-intelligence-network className="space-y-5 rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">{intelligence.networkTitle}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-white/65">{intelligence.networkBody}</p>
        </div>
        <button type="button" className={secondaryClass} onClick={onClose}>
          {intelligence.close}
        </button>
      </div>
      <div>
        <h3 className="text-sm font-medium text-white/70">{intelligence.verticalLabel}</h3>
        <ul className="mt-2 flex flex-wrap gap-2">
          {catalog.industries.map((industry) => (
            <li key={industry.id} className="rounded-full border border-white/10 px-3 py-1 text-sm">
              {industryName(industry.id, industry.displayName)}
            </li>
          ))}
        </ul>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {catalog.sources.map((source) => {
          const automatic = source.requiredCustomerAcquisitionInteraction.id === "autonomous";
          return (
            <li key={source.id} data-network-source={source.id} className="rounded-[24px] border border-white/10 p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 text-sm font-semibold text-white" aria-hidden="true">
                  {monogram(source.displayName)}
                </span>
                <div>
                  <p className="font-medium text-white">{source.displayName}</p>
                  <p className="text-sm text-white/55">{source.canonicalWebsite}</p>
                </div>
              </div>
              <p className="mt-3 text-sm text-white/75">
                {automatic ? intelligence.automatic : intelligence.companionAnalysis}
              </p>
            </li>
          );
        })}
      </ul>
      {showRequest ? (
        <IntelligenceCoverageRequest copy={copy} onBackToMonitors={onClose} onBackToNetwork={onBackToNetwork} />
      ) : (
        <div className="space-y-3">
          <p className="max-w-2xl text-sm leading-6 text-white/70">{intelligence.requestBody}</p>
          <button type="button" className={secondaryClass} onClick={onRequestSource}>
            {intelligence.requestAction}
          </button>
        </div>
      )}
    </section>
  );
}
