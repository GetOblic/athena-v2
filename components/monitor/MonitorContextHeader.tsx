"use client";

import type { MonitorWorkspaceSection } from "@/lib/monitor/monitorNavigation";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { AnalysisStartingNotice } from "@/components/monitor/MonitorPendingNotice";
import {
  monitorNavActiveClass,
  monitorNavIdleClass,
  monitorPrimaryClass as primaryClass,
  monitorSecondaryClass as secondaryClass,
} from "@/components/monitor/monitorInteraction";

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
  launching = false,
  starting = false,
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
  launching?: boolean;
  starting?: boolean;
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
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-stretch">
            {starting ? <AnalysisStartingNotice copy={copy} /> : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className={analysisActive || launching ? secondaryClass : primaryClass}
                data-run-state={starting ? "starting" : analysisActive || launching ? "active" : "ready"}
                disabled={analysisActive || launching || starting}
                aria-busy={launching || starting}
                onClick={onRun}
              >
                {starting ? copy.tasks.startingAnalysis : analysisActive || launching ? copy.tasks.alreadyRunning : copy.intelligence.run}
              </button>
              <button type="button" className={secondaryClass} onClick={onEdit}>
                {copy.intelligence.edit}
              </button>
            </div>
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
            className={`shrink-0 ${section === key ? monitorNavActiveClass : monitorNavIdleClass}`}
            onClick={() => onSection(key)}
          >
            {label}
          </button>
        ))}
      </div>
    </header>
  );
}
