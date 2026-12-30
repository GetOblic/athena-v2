"use client";

import { commercialModelsAnalyzed } from "@/lib/monitor/familyCounts";
import { formatMonitorDateTime } from "@/lib/monitor/monitorDate";
import { formatOpportunityCount } from "@/lib/monitor/intelligenceResult";
import { retailerChecklist, type RetailerChecklistState } from "@/lib/monitor/monitorNavigation";
import type { MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import type { TenantMessages } from "@/lib/tenantI18n/types";
import { monitorFocus, monitorMotion, monitorTertiaryClass } from "@/components/monitor/monitorInteraction";

export type HistoryAnalysisJob = {
  id: string;
  monitorId: string;
  configurationSnapshot: { name: string };
  intelligence?: { capabilityId: string | null; compatible: boolean } | null;
  progress: Pick<
    MonitorProgressView,
    | "status"
    | "terminal"
    | "catalogComplete"
    | "categories"
    | "wholeCatalog"
    | "familiesAnalyzed"
    | "coverageClass"
    | "sources"
  > & {
    currentSourceId?: string | null;
    acquisitionMode?: MonitorProgressView["acquisitionMode"];
    familiesSuccessful?: number | null;
  };
  createdAt: string;
  completedAt: string | null;
  detectedOpportunities?: number | null;
};

export function HistoryAnalysisCard({
  copy,
  locale,
  job,
  latest,
  selected,
  designation,
  comparable = true,
  onOpen,
  onSelect,
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  job: HistoryAnalysisJob;
  latest: boolean;
  selected: boolean;
  designation: string | null;
  comparable?: boolean;
  onOpen: () => void;
  onSelect: () => void;
}) {
  const capability =
    job.intelligence?.capabilityId === "BESTSELLER_INTELLIGENCE"
      ? copy.intelligence.capabilities.BESTSELLER_INTELLIGENCE.name
      : copy.intelligence.unclassified;
  const retailers = job.progress.sources.map((source) => source.retailer).filter(Boolean);
  const scope = job.progress.wholeCatalog
    ? copy.progress.wholeCatalog
    : job.progress.categories.join(", ");
  const when = job.completedAt ?? job.createdAt;
  const status = copy.jobStatus[job.progress.status as keyof typeof copy.jobStatus] ?? job.progress.status;
  const analyzedModels = commercialModelsAnalyzed({
    status: job.progress.status,
    processed: job.progress.familiesAnalyzed,
    familiesSuccessful: job.progress.familiesSuccessful,
    successfulCounted: Object.prototype.hasOwnProperty.call(job.progress, "familiesSuccessful"),
  });
  const historyState = (state: RetailerChecklistState, familiesAnalyzed: number): string => {
    const tasks = copy.tasks;
    if (state === "completed") return tasks.retailerCompleteCoverage;
    if (state === "limited") return tasks.retailerLimited;
    if (state === "interrupted") return familiesAnalyzed > 0 ? tasks.retailerInterruptedLimited : tasks.retailerInterrupted;
    if (state === "cancelled") return tasks.retailerCancelled;
    if (state === "failed") return tasks.retailerFailed;
    if (state === "not_reached") return tasks.retailerNotReached;
    if (state === "collecting") return tasks.retailerCurrentlyCollecting;
    if (state === "awaiting") return tasks.retailerAwaiting;
    if (state === "unknown") return tasks.retailerUnknown;
    return tasks.retailerInteraction;
  };
  const retailersOnExecution = retailerChecklist({
    status: job.progress.status,
    terminal: job.progress.terminal,
    acquisitionMode: job.progress.acquisitionMode ?? "SERVER",
    companionPhase: null,
    currentSourceId: job.progress.currentSourceId ?? null,
    sources: job.progress.sources,
  });
  const failure =
    job.progress.status === "failed"
      ? copy.errors.generic
      : job.progress.status === "blocked" || job.progress.sources.some((source) => source.status === "blocked" || source.status === "failed")
        ? copy.states.blockedBanner
        : job.progress.terminal && !job.progress.catalogComplete
          ? job.progress.coverageClass === "interrupted"
            ? copy.states.interruptedCollection
            : job.progress.coverageClass === "partial_sample"
              ? copy.states.partialSample
              : copy.states.notCompleteCatalog
          : null;
  return (
    <li
      data-history-card={job.id}
      data-history-kind={latest ? "latest" : "historical"}
      data-history-selected={selected ? "true" : "false"}
      className={`rounded-[24px] border p-5 ${selected ? "border-[#ff6600] bg-[#ff6600]/10" : "border-white/10"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-[#ff6600]">{latest ? copy.intelligence.resultsView.scopeLatest : copy.intelligence.resultsView.scopeHistorical}</p>
          {latest ? (
            <p className="mt-1 text-xs font-medium uppercase tracking-[0.14em] text-white/55" data-history-baseline>
              {copy.history.baseline}
            </p>
          ) : null}
          <h3 className="mt-1 text-xl font-semibold text-white">{job.configurationSnapshot.name}</h3>
          <p className="mt-1 text-sm text-white/70">{[retailers.join(", "), scope].filter(Boolean).join(" · ") || "—"}</p>
        </div>
        <p className="text-sm font-medium text-white" data-history-status={job.progress.status}>{status}</p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-white/45">{copy.intelligence.capability}</dt>
          <dd className="mt-1 text-white">{capability}</dd>
        </div>
        <div>
          <dt className="text-white/45">{copy.history.executedAt}</dt>
          <dd className="mt-1 text-white">{formatMonitorDateTime(when, locale)}</dd>
        </div>
        <div>
          <dt className="text-white/45">{copy.intelligence.modelsAnalyzed}</dt>
          <dd className="mt-1 text-white" data-history-models={analyzedModels ?? ""}>
            {analyzedModels == null ? copy.intelligence.modelsAnalyzedUnavailable : analyzedModels}
          </dd>
        </div>
        <div>
          <dt className="text-white/45">{copy.intelligence.detectedOpportunities}</dt>
          <dd className="mt-1 text-white" data-history-opportunities={job.detectedOpportunities ?? ""}>
            {job.detectedOpportunities == null
              ? "—"
              : formatOpportunityCount(
                  job.detectedOpportunities,
                  copy.intelligence.resultsView.opportunityCountOne,
                  copy.intelligence.resultsView.opportunityCount,
                )}
          </dd>
        </div>
      </dl>
      {retailersOnExecution.length > 0 ? (
        <ul className="mt-4 space-y-1" data-history-retailers>
          {retailersOnExecution.map((item) => (
            <li
              key={item.sourceId}
              data-retailer-id={item.sourceId}
              data-retailer-state={item.state}
              data-retailer-current="false"
              className="flex items-center justify-between gap-3 text-sm text-white/75"
            >
              <span>{item.retailer}</span>
              <span>{historyState(item.state, item.familiesAnalyzed)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {designation ? <p className="mt-3 text-sm text-white/80" data-history-designation>{designation}</p> : null}
      {failure ? <p className="mt-3 text-sm text-amber-100">{failure}</p> : null}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {comparable ? (
          <label
            data-comparison-control
            data-comparison-eligible="true"
            data-comparison-selected={selected ? "true" : "false"}
            className={
              selected
                ? `inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full border border-[#ff6600] bg-[#ff6600]/20 px-4 text-sm font-semibold text-white shadow-[0_8px_20px_-12px_#ff6600] ${monitorMotion} ${monitorFocus}`
                : `inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-full border border-white/55 bg-white/[0.08] px-4 text-sm font-semibold text-white hover:border-[#ff6600] hover:bg-[#ff6600]/10 ${monitorMotion} ${monitorFocus}`
            }
          >
            <input
              type="checkbox"
              className={`h-5 w-5 shrink-0 accent-[#ff6600] ${monitorFocus}`}
              checked={selected}
              data-comparison-checkbox
              onChange={onSelect}
            />
            <span>{selected ? copy.history.selectedComparison : copy.history.selectComparison}</span>
          </label>
        ) : (
          <>
            <p data-comparison-control data-comparison-eligible="false" className="text-sm text-white/45">
              {copy.history.comparisonIneligible}
            </p>
            <button type="button" className={monitorTertiaryClass} data-history-view-execution onClick={onOpen}>
              {copy.history.viewExecutionDetails}
            </button>
          </>
        )}
      </div>
    </li>
  );
}
