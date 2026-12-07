"use client";

import { useEffect, useRef, useState } from "react";

import {
  classifyFloatingTask,
  collectedProductCount,
  companionRetailerActions,
  determinateFamilyProgress,
  floatingTaskResultJobId,
  preferredExpandedTaskId,
  previousRetailerOutcome,
  retailerChecklist,
  retailerProgressSummary,
  type FloatingTaskPhase,
  type RetailerChecklistState,
} from "@/lib/monitor/monitorNavigation";
import { presentElapsed } from "@/lib/monitor/monitorWorkspaceModel";
import type { MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const primaryActionClass =
  "inline-flex h-9 items-center justify-center rounded-full bg-[#ff6600] px-3 text-sm font-semibold text-white";
const secondaryClass =
  "inline-flex h-9 items-center justify-center rounded-full border border-white/15 px-3 text-sm font-semibold text-white/80 disabled:opacity-40";

type TaskSource = {
  sourceId?: string;
  websiteUrl: string;
  selection: { mode: string; categoryUrls?: string[] };
};

export type FloatingIntelligenceTask = {
  id: string;
  monitorId: string;
  monitorName: string;
  capability: string | null;
  retailer: string | null;
  active: boolean;
  cancellationRequested: boolean;
  progress: MonitorProgressView;
  sources: readonly TaskSource[];
};

function phaseCopy(copy: TenantMessages["monitor"], phase: FloatingTaskPhase): string {
  const tasks = copy.tasks;
  if (phase === "queued") return tasks.queued;
  if (phase === "automatic") return tasks.automatic;
  if (phase === "companion_required") return tasks.companionRequired;
  if (phase === "browser_collecting") return tasks.browserCollecting;
  if (phase === "finalizing") return tasks.finalizing;
  if (phase === "cancellation_requested") return tasks.cancellationRequested;
  if (phase === "completed") return tasks.completed;
  if (phase === "partial") return tasks.partial;
  if (phase === "cancelled") return tasks.cancelled;
  return tasks.failed;
}

function retailerStateCopy(
  copy: TenantMessages["monitor"],
  state: RetailerChecklistState,
  familiesAnalyzed: number,
): string {
  const tasks = copy.tasks;
  if (state === "awaiting") return tasks.retailerAwaiting;
  if (state === "interaction_required") return tasks.retailerInteraction;
  if (state === "collecting") return tasks.retailerCurrentlyCollecting;
  if (state === "completed") return tasks.retailerCompleteCoverage;
  if (state === "limited") return tasks.retailerLimited;
  if (state === "interrupted") return familiesAnalyzed > 0 ? tasks.retailerInterruptedLimited : tasks.retailerInterrupted;
  if (state === "not_reached") return tasks.retailerNotReached;
  if (state === "unknown") return tasks.retailerUnknown;
  return tasks.retailerFailed;
}

function nextAction(copy: TenantMessages["monitor"], phase: FloatingTaskPhase): string {
  const tasks = copy.tasks;
  if (phase === "queued") return tasks.nextQueued;
  if (phase === "automatic") return tasks.nextAutomatic;
  if (phase === "companion_required") return tasks.nextCompanion;
  if (phase === "browser_collecting") return tasks.nextCollecting;
  if (phase === "finalizing") return tasks.nextFinalizing;
  if (phase === "cancellation_requested") return tasks.nextCancellation;
  if (phase === "completed") return tasks.nextCompleted;
  if (phase === "partial") return tasks.nextPartial;
  if (phase === "cancelled") return tasks.nextCancelled;
  return tasks.nextFailed;
}

function guidance(
  copy: TenantMessages["monitor"],
  phase: FloatingTaskPhase,
  retailer: string,
  previous: { retailer: string; state: "completed" | "limited" | "failed" } | null,
): string {
  if (phase === "browser_collecting") return copy.tasks.guideCollecting;
  if (phase === "finalizing") return copy.tasks.guideFinalizing;
  if (phase === "companion_required" && previous?.state === "limited") {
    return interpolateTenantMessage(copy.tasks.guideNextLimited, { previous: previous.retailer, retailer });
  }
  if (phase === "companion_required" && previous?.state === "completed") {
    return interpolateTenantMessage(copy.tasks.guideNextComplete, { previous: previous.retailer, retailer });
  }
  if (phase === "companion_required" && previous?.state === "failed") {
    return interpolateTenantMessage(copy.tasks.guideNextFailed, { previous: previous.retailer, retailer });
  }
  if (phase === "companion_required") return interpolateTenantMessage(copy.tasks.guideAwaiting, { retailer });
  return nextAction(copy, phase);
}

export function FloatingIntelligenceTasks({
  copy,
  tasks,
  companionConnected,
  onCancel,
  onConnect,
  onView,
  onDismiss,
}: {
  copy: TenantMessages["monitor"];
  tasks: readonly FloatingIntelligenceTask[];
  companionConnected: boolean;
  onCancel: (jobId: string) => void;
  onConnect: () => void;
  onView: (monitorId: string, jobId: string | null) => void;
  onDismiss: (jobId: string) => void;
}) {
  const classified = tasks.map((task) => ({
    task,
    phase: classifyFloatingTask({
      status: task.progress.status,
      terminal: task.progress.terminal,
      catalogComplete: task.progress.catalogComplete,
      acquisitionMode: task.progress.acquisitionMode,
      companionPhase: task.progress.companionPhase,
      phase: task.progress.phase,
      coverageClass: task.progress.coverageClass,
      cancellationRequested: task.cancellationRequested,
      familiesDiscovered: task.progress.familiesDiscovered,
      familiesAnalyzed: task.progress.familiesAnalyzed,
    }),
  }));
  const interactionId = classified.find((item) => item.phase === "companion_required")?.task.id ?? null;
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    preferredExpandedTaskId(classified.map((item) => ({ id: item.task.id, phase: item.phase }))),
  );
  const seenInteraction = useRef<string | null>(null);
  const taskKey = classified.map((item) => `${item.task.id}:${item.phase}`).join("|");
  useEffect(() => {
    if (interactionId && seenInteraction.current !== interactionId) {
      seenInteraction.current = interactionId;
      setExpandedId(interactionId);
      return;
    }
    setExpandedId((current) => {
      if (current && classified.some((item) => item.task.id === current)) return current;
      return preferredExpandedTaskId(classified.map((item) => ({ id: item.task.id, phase: item.phase })));
    });
  }, [taskKey, interactionId]);
  if (classified.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 flex justify-center px-3 pb-[env(safe-area-inset-bottom)] sm:justify-end sm:px-6"
      data-floating-tasks
    >
      <div
        className="pointer-events-auto flex max-h-[calc(100dvh-max(1rem,env(safe-area-inset-bottom))-1rem)] w-full max-w-md flex-col gap-2 overflow-y-auto"
        role="region"
        aria-label={copy.tasks.title}
      >
        {classified.map(({ task, phase }) => {
          const expanded = expandedId === task.id;
          const progressInput = {
            status: task.progress.status,
            terminal: task.progress.terminal,
            catalogComplete: task.progress.catalogComplete,
            acquisitionMode: task.progress.acquisitionMode,
            companionPhase: task.progress.companionPhase,
            phase: task.progress.phase,
            coverageClass: task.progress.coverageClass,
            cancellationRequested: task.cancellationRequested,
            familiesDiscovered: task.progress.familiesDiscovered,
            familiesAnalyzed: task.progress.familiesAnalyzed,
          };
          const determinate = determinateFamilyProgress(progressInput);
          const collected = collectedProductCount(progressInput);
          const elapsed = presentElapsed(task.progress.elapsedSeconds);
          const taskTerminal = phase === "completed" || phase === "partial" || phase === "failed" || phase === "cancelled";
          const actions = companionRetailerActions(
            task.sources,
            taskTerminal ? null : task.progress.currentSourceId,
          );
          const checklist = retailerChecklist({
            status: task.progress.status,
            terminal: task.progress.terminal || taskTerminal,
            acquisitionMode: task.progress.acquisitionMode,
            companionPhase: task.progress.companionPhase,
            currentSourceId: task.progress.currentSourceId,
            sources:
              task.progress.sources.length > 0
                ? task.progress.sources
                : task.sources.flatMap((source) =>
                    source.sourceId
                      ? [{ sourceId: source.sourceId, retailer: source.sourceId, status: "pending" }]
                      : [],
                  ),
          });
          const coverage = retailerProgressSummary(checklist);
          const previous = previousRetailerOutcome(checklist);
          const currentName = checklist.find((item) => item.current)?.retailer;
          const retailerName = taskTerminal ? "" : task.progress.currentRetailer || currentName || task.retailer || "";
          const continueNext = phase === "companion_required" && coverage.processed > 0;
          const terminal = taskTerminal;
          const tone =
            phase === "completed"
              ? "border-emerald-400/50"
              : phase === "failed"
                ? "border-rose-400/50"
                : phase === "partial"
                  ? "border-amber-300/50"
                  : phase === "cancelled"
                    ? "border-white/20"
                    : "border-[#ff6600]/40";
          const bodyId = `task-body-${task.id}`;
          return (
            <article
              key={task.id}
              data-floating-task={task.id}
              data-task-phase={phase}
              data-task-expanded={expanded ? "true" : "false"}
              className={`flex max-h-[min(70dvh,34rem)] flex-col overflow-hidden rounded-[20px] border bg-[#10131a]/95 shadow-2xl shadow-black/40 backdrop-blur ${tone}`}
            >
              <header data-task-header className="flex shrink-0 items-start gap-3 p-4 pb-3">
                {determinate ? (
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[#ff6600]" data-task-progress="determinate" />
                ) : phase === "completed" ? (
                  <span className="mt-0.5 text-sm font-semibold text-emerald-300" data-task-progress="terminal" aria-hidden="true">
                    ✓
                  </span>
                ) : phase === "partial" ? (
                  <span className="mt-0.5 text-sm font-semibold text-amber-300" data-task-progress="terminal" aria-hidden="true">
                    !
                  </span>
                ) : phase === "failed" ? (
                  <span className="mt-0.5 text-sm font-semibold text-rose-300" data-task-progress="terminal" aria-hidden="true">
                    !
                  </span>
                ) : terminal ? (
                  <span className="mt-0.5 text-sm text-white/70" data-task-progress="terminal" aria-hidden="true">
                    –
                  </span>
                ) : (
                  <span
                    className="mt-1 inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600]"
                    data-task-progress="indeterminate"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{task.monitorName}</p>
                  <p className="mt-0.5 text-sm text-white/70" data-task-state>
                    {phaseCopy(copy, phase)}
                  </p>
                  {determinate ? (
                    <p className="mt-1 text-sm text-white/70">
                      {interpolateTenantMessage(copy.tasks.analyzedOfDiscovered, {
                        analyzed: determinate.analyzed,
                        discovered: determinate.discovered,
                      })}
                    </p>
                  ) : null}
                  {collected != null ? (
                    <p className="mt-1 text-sm text-white/70" data-task-collected>
                      {interpolateTenantMessage(copy.tasks.collectedProducts, { count: collected })}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="text-sm text-white/60"
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  onClick={() => setExpandedId(expanded ? null : task.id)}
                >
                  {expanded ? copy.tasks.collapse : copy.tasks.expand}
                </button>
              </header>
              {expanded ? (
                <div id={bodyId} data-task-body className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
                  {task.capability ? (
                    <p className="text-sm text-white/70" data-task-capability>
                      {copy.navigation.capability}: {task.capability}
                    </p>
                  ) : null}
                  {retailerName ? (
                    <p className="text-sm text-white/70" data-task-retailer>
                      {copy.tasks.retailer}: {retailerName}
                    </p>
                  ) : null}
                  {checklist.length > 0 ? (
                    <div data-retailer-checklist className="space-y-1.5">
                      <p className="text-sm font-semibold text-white" data-retailer-progress>
                        {interpolateTenantMessage(copy.tasks.retailersProcessed, {
                          processed: coverage.processed,
                          required: coverage.required,
                        })}
                      </p>
                      {coverage.required > 1 ? (
                        <p className="text-sm text-white/60" data-coverage-totals>
                          {interpolateTenantMessage(copy.tasks.coverageComplete, { count: coverage.completed })}
                          {" · "}
                          {interpolateTenantMessage(copy.tasks.coverageLimited, { count: coverage.limited })}
                          {coverage.interrupted > 0
                            ? ` · ${interpolateTenantMessage(copy.tasks.coverageInterrupted, { count: coverage.interrupted })}`
                            : ""}
                          {coverage.notReached > 0
                            ? ` · ${interpolateTenantMessage(copy.tasks.coverageNotReached, { count: coverage.notReached })}`
                            : ""}
                        </p>
                      ) : null}
                      <ol className="space-y-1">
                        {checklist.map((item) => (
                          <li
                            key={item.sourceId}
                            data-retailer-id={item.sourceId}
                            data-retailer-state={item.state}
                            data-retailer-current={item.current ? "true" : "false"}
                            className={`flex items-center justify-between gap-3 rounded-xl px-2 py-1 text-sm ${
                              item.current ? "bg-white/10 text-white" : "text-white/70"
                            }`}
                          >
                            <span className="min-w-0 truncate">
                              {item.retailer}
                              {item.current ? ` · ${copy.tasks.currentRetailer}` : ""}
                            </span>
                            <span className="shrink-0 text-white/60">{retailerStateCopy(copy, item.state, item.familiesAnalyzed)}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                  {determinate ? (
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10" data-task-bar="determinate">
                      <span
                        className="block h-full bg-[#ff6600]"
                        style={{ width: `${Math.round((determinate.analyzed / determinate.discovered) * 100)}%` }}
                      />
                    </div>
                  ) : terminal ? null : (
                    <p className="text-sm text-white/55">{copy.tasks.indeterminate}</p>
                  )}
                  {elapsed ? (
                    <p className="text-sm text-white/55">
                      {interpolateTenantMessage(copy.progress.elapsedValue, {
                        minutes: String(elapsed.minutes),
                        seconds: String(elapsed.remainder),
                      })}
                    </p>
                  ) : null}
                  <p className="text-sm leading-6 text-white/75" data-task-next data-companion-guidance>
                    {guidance(copy, phase, retailerName || copy.tasks.retailer, previous)}
                  </p>
                </div>
              ) : null}
              {expanded ? (
                <footer data-task-footer className="shrink-0 space-y-2 border-t border-white/10 p-4 pt-3">
                  {phase === "companion_required" ? (
                    <div className="flex flex-wrap gap-2">
                      {companionConnected ? null : (
                        <button type="button" className={actions.primary ? secondaryClass : primaryActionClass} onClick={onConnect}>
                          {copy.intelligence.connectCompanion}
                        </button>
                      )}
                      {actions.primary ? (
                        <a
                          href={actions.primary.href}
                          target="_blank"
                          rel="noreferrer"
                          className={primaryActionClass}
                          data-companion-link={actions.primary.kind}
                          data-primary-retailer-action="true"
                        >
                          {continueNext ? copy.tasks.continueNextRetailer : copy.tasks.openCurrentRetailer}
                        </a>
                      ) : null}
                      {actions.secondary.map((link) => (
                        <a
                          key={link.href}
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className={secondaryClass}
                          data-companion-link={link.kind}
                          data-secondary-category={link.label}
                        >
                          {link.label}
                        </a>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {terminal ? (
                      <button
                        type="button"
                        className={primaryActionClass}
                        onClick={() => onView(task.monitorId, floatingTaskResultJobId({ phase, jobId: task.id }))}
                      >
                        {copy.tasks.viewIntelligence}
                      </button>
                    ) : null}
                    {terminal ? (
                      <button type="button" className={secondaryClass} onClick={() => onDismiss(task.id)}>
                        {copy.tasks.dismiss}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={secondaryClass}
                        disabled={phase === "cancellation_requested"}
                        onClick={() => onCancel(task.id)}
                      >
                        {copy.actions.cancel}
                      </button>
                    )}
                  </div>
                </footer>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
