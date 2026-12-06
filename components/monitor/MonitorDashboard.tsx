"use client";

import type { DashboardMetrics } from "@/lib/monitor/monitorDashboard";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const primaryClass =
  "inline-flex h-11 items-center justify-center rounded-full bg-[#ff6600] px-5 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";
const secondaryClass =
  "inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";

export type MonitorCardView = {
  id: string;
  name: string;
  capability: string;
  retailers: string;
  scope: string;
  executionScope?: string | null;
  status: string | null;
  statusCode?: string | null;
  lastAnalysis: string | null;
  modelsAnalyzed: number | null;
  detectedOpportunities?: number | null;
};

export function MonitorDashboard({
  copy,
  loaded,
  metrics,
  cards,
  onCreate,
  onOpenNetwork,
  onRequestSource,
  onView,
  onRun,
  onEdit,
}: {
  copy: TenantMessages["monitor"];
  loaded: boolean;
  metrics: DashboardMetrics | null;
  cards: MonitorCardView[];
  onCreate: () => void;
  onOpenNetwork: () => void;
  onRequestSource: () => void;
  onView: (monitorId: string) => void;
  onRun: (monitorId: string) => void;
  onEdit: (monitorId: string) => void;
}) {
  const intelligence = copy.intelligence;
  const metricValue = (value: number | null) => (value == null ? "—" : String(value));
  return (
    <div data-monitor-dashboard className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" className={secondaryClass} onClick={onOpenNetwork}>
          {intelligence.discoverNetwork}
        </button>
        <button type="button" className={secondaryClass} onClick={onRequestSource}>
          {intelligence.requestAction}
        </button>
        <button type="button" className={primaryClass} onClick={onCreate}>
          {intelligence.newMonitor}
        </button>
      </div>
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3 xl:grid-cols-3">
        {(
          [
            ["monitors", intelligence.metrics.monitors, metrics?.configuredMonitors ?? null],
            ["models", intelligence.metrics.models, metrics?.modelsAnalyzed ?? null],
            ["sources", intelligence.metrics.sources, metrics?.distinctSources ?? null],
          ] as const
        ).map(([key, label, value]) => (
          <article key={key} data-metric={key} className="rounded-[24px] border border-white/10 bg-[var(--athena-card)] px-5 py-4">
            <p className="text-sm text-white/55">{label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-white">{metricValue(loaded ? value : null)}</p>
          </article>
        ))}
      </section>
      {!loaded ? <p className="text-sm text-white/55">{intelligence.loading}</p> : null}
      {loaded && cards.length === 0 ? (
        <section data-monitor-empty className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] px-6 py-12 text-center sm:px-10">
          <h2 className="text-2xl font-semibold text-white">{intelligence.emptyTitle}</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-white/65">{intelligence.emptyBody}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" className={primaryClass} onClick={onCreate}>
              {intelligence.newMonitor}
            </button>
            <button type="button" className={secondaryClass} onClick={onOpenNetwork}>
              {intelligence.discoverNetwork}
            </button>
          </div>
        </section>
      ) : null}
      {loaded && cards.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {cards.map((card) => {
            const executionDiffers = Boolean(card.executionScope && card.executionScope !== card.scope);
            const tone =
              card.statusCode === "completed"
                ? "bg-emerald-400"
                : card.statusCode === "partial"
                  ? "bg-amber-300"
                  : card.statusCode === "failed" || card.statusCode === "blocked"
                    ? "bg-rose-400"
                    : card.statusCode === "queued" || card.statusCode === "processing"
                      ? "bg-[#ff6600]"
                      : "bg-white/40";
            return (
              <li key={card.id}>
                <article data-monitor-card={card.id} className="flex h-full flex-col gap-3 rounded-[24px] border border-white/10 bg-[var(--athena-card)] p-4">
                  <header className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#ff6600]">{card.capability}</p>
                      <h2 className="mt-1 truncate text-xl font-semibold tracking-tight text-white">{card.retailers}</h2>
                      <p className="truncate text-base font-medium text-white/85">{card.name}</p>
                    </div>
                    <p className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs text-white/80">
                      <span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />
                      <span>{card.status ?? intelligence.notAnalyzed}</span>
                    </p>
                  </header>
                  <p className="text-sm leading-5 text-white/80" data-configured-scope={card.scope}>
                    <span className="text-white/45">{intelligence.configuredScope} </span>
                    {card.scope || "—"}
                  </p>
                  {executionDiffers ? (
                    <p className="text-sm leading-5 text-white/70" data-execution-scope={card.executionScope}>
                      <span className="text-white/45">{intelligence.lastExecutionScope} </span>
                      {card.executionScope}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <p className="text-2xl font-semibold tracking-tight text-white">{card.modelsAnalyzed == null ? "—" : String(card.modelsAnalyzed)}</p>
                      <p className="text-xs text-white/45">{intelligence.modelsAnalyzed}</p>
                    </div>
                    <div>
                      <p className="text-2xl font-semibold tracking-tight text-white" data-detected-opportunities={card.detectedOpportunities ?? ""}>
                        {card.detectedOpportunities == null ? "—" : String(card.detectedOpportunities)}
                      </p>
                      <p className="text-xs text-white/45">{intelligence.detectedOpportunities}</p>
                    </div>
                  </div>
                  <p className="text-xs text-white/45">
                    {intelligence.lastAnalysis}: {card.lastAnalysis ?? intelligence.notAnalyzed}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={secondaryClass} onClick={() => onView(card.id)}>
                      {intelligence.view}
                    </button>
                    <button type="button" className={primaryClass} onClick={() => onRun(card.id)}>
                      {intelligence.run}
                    </button>
                    <button type="button" className={secondaryClass} onClick={() => onEdit(card.id)}>
                      {intelligence.edit}
                    </button>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
