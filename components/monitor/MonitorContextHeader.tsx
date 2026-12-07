"use client";

import type { MonitorWorkspaceSection } from "@/lib/monitor/monitorNavigation";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const primaryClass =
  "inline-flex h-11 items-center justify-center rounded-full bg-[#ff6600] px-5 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";
const secondaryClass =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-white/15 px-4 py-2 text-center text-sm font-semibold leading-snug text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";

export function MonitorContextHeader({
  copy,
  section,
  name,
  retailers,
  capability,
  configuredScope,
  analyzedScope,
  lastAnalysis,
  status,
  analysisActive = false,
  onBack,
  onSection,
  onRun,
  onEdit,
}: {
  copy: TenantMessages["monitor"];
  section: MonitorWorkspaceSection;
  name: string;
  retailers: string;
  capability: string;
  configuredScope: string;
  analyzedScope: string | null;
  lastAnalysis: string | null;
  status: string;
  analysisActive?: boolean;
  onBack: () => void;
  onSection: (section: MonitorWorkspaceSection) => void;
  onRun: () => void;
  onEdit: () => void;
}) {
  const nav = copy.navigation;
  const destinations: Array<[MonitorWorkspaceSection, string]> = [
    ["latest", nav.latest],
    ["evolution", nav.evolution],
    ["history", nav.history],
  ];
  return (
    <header data-monitor-context-header className="mb-6 space-y-4">
      <button type="button" className={secondaryClass} onClick={onBack}>
        {nav.backToOverview}
      </button>
      <div className="rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{name}</h2>
            <p className="mt-2 text-sm text-white/70" data-monitor-retailers>
              {nav.retailers}: {retailers || "—"}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              className={analysisActive ? secondaryClass : primaryClass}
              data-run-state={analysisActive ? "active" : "ready"}
              onClick={onRun}
            >
              {analysisActive ? copy.tasks.alreadyRunning : copy.intelligence.run}
            </button>
            <button type="button" className={secondaryClass} onClick={onEdit}>
              {copy.intelligence.edit}
            </button>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="text-white/45">{nav.capability}</dt>
            <dd className="mt-1 text-white">{capability}</dd>
          </div>
          <div>
            <dt className="text-white/45">{nav.configuredScope}</dt>
            <dd className="mt-1 text-white">{configuredScope || "—"}</dd>
          </div>
          <div>
            <dt className="text-white/45">{nav.lastAnalysis}</dt>
            <dd className="mt-1 text-white">{lastAnalysis ?? copy.intelligence.notAnalyzed}</dd>
          </div>
          <div>
            <dt className="text-white/45">{nav.status}</dt>
            <dd className="mt-1 text-white" data-monitor-execution-status>
              {status}
            </dd>
          </div>
        </dl>
        {analyzedScope ? (
          <p className="mt-4 text-sm text-amber-100" data-analyzed-scope>
            {nav.analyzedScope}: {analyzedScope}
          </p>
        ) : null}
      </div>
      <div role="tablist" aria-label={nav.workspaceLabel} data-context-nav className="flex gap-2 overflow-x-auto pb-1">
        {destinations.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            data-context-section={key}
            className={`shrink-0 ${section === key ? primaryClass : secondaryClass}`}
            onClick={() => onSection(key)}
          >
            {label}
          </button>
        ))}
      </div>
    </header>
  );
}
