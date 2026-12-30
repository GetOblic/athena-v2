"use client";

import type { CustomerIntelligenceCatalog } from "@/lib/monitor/monitorDashboard";
import { networkCoverageProjection } from "@/lib/monitor/monitorDashboard";
import type { TenantMessages } from "@/lib/tenantI18n/types";

import { IntelligenceCoverageRequest } from "@/components/monitor/IntelligenceCoverageRequest";
import { monitorPrimaryClass as primaryClass, monitorSecondaryClass as secondaryClass } from "@/components/monitor/monitorInteraction";

const SCORE_CLASS = [
  { key: "exceptional", color: "#FF6600" },
  { key: "strong", color: "#EAB308" },
  { key: "emerging", color: "#94A3B8" },
] as const;

function monogram(name: string): string {
  const parts = name.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toLocaleUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toLocaleUpperCase())
    .join("");
}

function IndustryMark({ industryId }: { industryId: string }) {
  if (industryId === "fashion-apparel") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" data-industry-icon={industryId}>
        <path d="M12 3.4a1.8 1.8 0 0 1 1.8 1.8c0 .7-.4 1.3-1 1.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M12.8 6.8 19.5 12H4.5L11.2 6.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M7.2 12 8.6 19.2h6.8L16.8 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" data-industry-icon="general">
      <rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 15.5 10.5 12l2 2.2L16 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NetworkVisualization({
  sources,
  label,
}: {
  sources: Array<{ id: string; displayName: string }>;
  label: string;
}) {
  const width = 520;
  const height = 360;
  const cx = 260;
  const cy = 168;
  const rx = 176;
  const ry = 108;
  const count = Math.max(sources.length, 1);
  const nodes = sources.map((source, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
    return {
      id: source.id,
      displayName: source.displayName,
      monogram: monogram(source.displayName),
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    };
  });
  return (
    <figure className="mx-auto w-full max-w-[520px]" data-network-visualization>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" aria-hidden="true">
        <circle cx={cx} cy={cy} r="92" fill="none" stroke="rgba(255,102,0,0.18)" strokeWidth="1" />
        {nodes.map((node) => (
          <line
            key={`link-${node.id}`}
            x1={cx}
            y1={cy}
            x2={node.x}
            y2={node.y}
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="1.5"
            data-network-link={node.id}
          />
        ))}
        <circle cx={cx} cy={cy} r="48" fill="rgba(255,102,0,0.16)" stroke="#FF6600" strokeWidth="1.5" data-network-hub="athena" />
        <text x={cx} y={cy + 5} textAnchor="middle" fill="#ffffff" fontSize="14" fontWeight="650">
          Athena
        </text>
        {nodes.map((node) => (
          <g key={node.id} data-network-node={node.id}>
            <circle cx={node.x} cy={node.y} r="30" fill="#14141c" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
            <text x={node.x} y={node.y + 4} textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="650">
              {node.monogram}
            </text>
            <text x={node.x} y={node.y + 48} textAnchor="middle" fill="rgba(255,255,255,0.78)" fontSize="12">
              {node.displayName}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-center text-xs leading-5 text-white/50">{label}</figcaption>
    </figure>
  );
}

export function IntelligenceNetworkPanel({
  copy,
  catalog,
  showRequest,
  onRequestSource,
  onClose,
  onBackToNetwork,
  onCreateCapability,
  onCreateSource,
  presentation = "destination",
}: {
  copy: TenantMessages["monitor"];
  catalog: CustomerIntelligenceCatalog;
  showRequest: boolean;
  onRequestSource: () => void;
  onClose: () => void;
  onBackToNetwork?: () => void;
  onCreateCapability: (capabilityId: string) => void;
  onCreateSource: (sourceId: string) => void;
  presentation?: "destination" | "panel";
}) {
  const intelligence = copy.intelligence;
  const showcase = intelligence.showcase;
  const view = intelligence.resultsView;
  const coverage = networkCoverageProjection(catalog);
  const industryName = (industryId: string, fallback: string) =>
    intelligence.industries[industryId as keyof typeof intelligence.industries] ?? fallback;
  const industryDescription = (industryId: string) =>
    intelligence.industryDescriptions[industryId as keyof typeof intelligence.industryDescriptions] ?? "";
  const capabilityCopy = (capabilityId: string) =>
    intelligence.capabilities[capabilityId as keyof typeof intelligence.capabilities] ?? null;
  const capabilityName = (capabilityId: string, fallback: string) => capabilityCopy(capabilityId)?.name ?? fallback;
  const scoreLabel = {
    exceptional: view.classExceptional,
    strong: view.classStrong,
    emerging: view.classEmerging,
  };

  return (
    <div data-intelligence-network className="space-y-8">
      <section
        data-network-hero
        className="overflow-hidden rounded-[28px] border border-[#ff6600]/30 bg-[radial-gradient(90%_80%_at_0%_0%,rgba(255,102,0,0.18),transparent_58%),linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-6 sm:p-8"
      >
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(260px,0.95fr)]">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#ff6600]">{intelligence.networkTitle}</p>
              {presentation === "panel" ? (
                <button type="button" className={secondaryClass} data-network-close onClick={onClose}>
                  {intelligence.close}
                </button>
              ) : null}
            </div>
            <h2 className="mt-4 max-w-xl text-3xl font-semibold tracking-tight text-white sm:text-4xl sm:leading-[1.12]">
              {showcase.heroTitle}
            </h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-white/70">{showcase.heroBody}</p>
          </div>
          <NetworkVisualization sources={coverage.sources} label={showcase.visualizationLabel} />
        </div>
      </section>

      <section aria-label={showcase.metricsLabel} data-network-metrics className="grid grid-cols-1 gap-3 min-[720px]:grid-cols-3">
        {(
          [
            ["industries", coverage.metrics.industries, showcase.industriesCovered],
            ["sources", coverage.metrics.sources, showcase.availableSources],
            ["capabilities", coverage.metrics.capabilities, showcase.availableCapabilities],
          ] as const
        ).map(([metric, value, label]) => (
          <article
            key={metric}
            data-network-metric={metric}
            className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] px-5 py-6"
          >
            <p className="text-4xl font-semibold tracking-tight text-white tabular-nums">{value}</p>
            <p className="mt-2 text-sm font-medium text-white/70">{label}</p>
          </article>
        ))}
      </section>

      <section data-industry-coverage className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-white">{showcase.industryCoverage}</h2>
        <ul
          className="grid items-stretch gap-4"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 18rem), 1fr))" }}
        >
          {coverage.industries.map((industry) => {
            const sourceCount = coverage.sources.filter((source) => source.industryId === industry.id).length;
            const capabilityCount = coverage.capabilities.filter((capability) =>
              capability.industryIds.includes(industry.id),
            ).length;
            return (
              <li key={industry.id} className="h-full">
                <article
                  data-industry-card={industry.id}
                  className="flex h-full flex-col rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#ff6600]/25 bg-[#ff6600]/10 text-[#ff6600]">
                      <IndustryMark industryId={industry.id} />
                    </span>
                    <span className="rounded-full border border-white/10 px-3 py-1 text-xs font-medium text-white/75">
                      {copy.states.available}
                    </span>
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-white">{industryName(industry.id, industry.displayName)}</h3>
                  <p className="mt-2 text-sm leading-6 text-white/65">{industryDescription(industry.id)}</p>
                  <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-sm">
                    <div>
                      <dt className="text-white/50">{showcase.supportedSources}</dt>
                      <dd className="mt-1 text-lg font-semibold text-white tabular-nums" data-industry-sources={sourceCount}>
                        {sourceCount}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-white/50">{showcase.supportedCapabilities}</dt>
                      <dd className="mt-1 text-lg font-semibold text-white tabular-nums" data-industry-capabilities={capabilityCount}>
                        {capabilityCount}
                      </dd>
                    </div>
                  </dl>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <section data-capability-showcase className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-white">{showcase.capabilitiesTitle}</h2>
        <ul className="space-y-4">
          {coverage.capabilities.map((capability) => {
            const known = capabilityCopy(capability.id);
            const name = known?.name ?? capability.displayName;
            const description = known?.description ?? capability.description;
            const createLabel = known?.create ?? showcase.createMonitor;
            return (
              <li key={capability.id}>
                <article
                  data-capability-card={capability.id}
                  className="rounded-[28px] border border-white/10 border-l-[#ff6600] bg-[var(--athena-card)] p-5 transition duration-150 ease-out hover:border-white/25 motion-reduce:transition-none sm:p-6"
                  style={{ borderLeftWidth: 3 }}
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="max-w-3xl">
                      <h3 className="text-2xl font-semibold tracking-tight text-white">{name}</h3>
                      <p className="mt-3 text-sm leading-6 text-white/70">{description}</p>
                      {capability.id === "BESTSELLER_INTELLIGENCE" ? (
                        <div className="mt-5" data-bestseller-score>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">{view.bestsellerScore}</p>
                          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {SCORE_CLASS.map((item) => (
                              <li
                                key={item.key}
                                data-score-class={item.key}
                                className="flex items-center gap-2 rounded-2xl border border-white/10 px-3 py-3 text-sm font-medium text-white"
                              >
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
                                {scoreLabel[item.key]}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className={`${primaryClass} shrink-0`}
                      data-create-capability={capability.id}
                      onClick={() => onCreateCapability(capability.id)}
                    >
                      {createLabel}
                    </button>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <section data-network-sources className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-white">{showcase.sourcesTitle}</h2>
        <ul className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2">
          {coverage.sources.map((source) => {
            const automatic = source.requiredCustomerAcquisitionInteraction.id === "autonomous";
            const capabilities = coverage.capabilities.filter(
              (capability) =>
                capability.industryIds.includes(source.industryId) &&
                source.supportedCapabilityIds.includes(capability.id) &&
                capability.compatibleSourceIds.includes(source.id),
            );
            return (
              <li key={source.id} className="h-full">
                <article
                  data-network-source={source.id}
                  className="flex h-full flex-col rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-5 transition duration-150 ease-out hover:border-white/25 motion-reduce:transition-none"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-sm font-semibold text-white" aria-hidden="true">
                      {monogram(source.displayName)}
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold text-white">{source.displayName}</h3>
                      <p className="text-sm text-white/55">{industryName(source.industryId, source.industryName)}</p>
                    </div>
                  </div>
                  <dl className="mt-4 space-y-3 text-sm">
                    <div>
                      <dt className="text-white/45">{showcase.website}</dt>
                      <dd className="mt-1 break-all text-white/80">{source.canonicalWebsite}</dd>
                    </div>
                    <div>
                      <dt className="text-white/45">{showcase.availableCapabilities}</dt>
                      <dd className="mt-1 text-white/80">
                        {capabilities.map((capability) => capabilityName(capability.id, capability.displayName)).join(", ")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-white/45">{showcase.analysis}</dt>
                      <dd className="mt-1 text-white/80">{automatic ? intelligence.automatic : intelligence.companionAnalysis}</dd>
                      {automatic ? (
                        <p className="mt-1 text-xs leading-5 text-white/55" data-automatic-method-note>
                          {intelligence.automaticMethodNote}
                        </p>
                      ) : null}
                    </div>
                  </dl>
                  <button
                    type="button"
                    className={`${primaryClass} mt-5 w-full`}
                    data-create-source={source.id}
                    onClick={() => onCreateSource(source.id)}
                  >
                    {showcase.createMonitor}
                  </button>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        data-coverage-expansion
        className="rounded-[28px] border border-[#ff6600]/35 bg-[linear-gradient(180deg,rgba(255,102,0,0.16),rgba(19,19,26,0.35))] p-6 sm:p-8"
      >
        <div className="max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{showcase.expansionTitle}</h2>
          <p className="mt-3 text-sm leading-6 text-white/75">{showcase.expansionBody}</p>
          <p className="mt-2 text-sm leading-6 text-white/55">{showcase.expansionNote}</p>
        </div>
        {showRequest ? (
          <div className="mt-6">
            <IntelligenceCoverageRequest copy={copy} onBackToMonitors={onClose} onBackToNetwork={onBackToNetwork} />
          </div>
        ) : (
          <button type="button" className={`${primaryClass} mt-6`} onClick={onRequestSource}>
            {intelligence.requestAction}
          </button>
        )}
      </section>
    </div>
  );
}
