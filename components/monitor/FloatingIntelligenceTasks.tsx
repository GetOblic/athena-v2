"use client";

import { useEffect, useRef, useState } from "react";

import {
  monitorDestructiveClass,
  monitorPrimaryClass,
  monitorSecondaryClass,
  monitorTertiaryClass,
} from "@/components/monitor/monitorInteraction";
import { cancellationPendingVisible } from "@/lib/monitor/monitorPendingUx";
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
  terminalTaskDismissal,
  type FloatingTaskPhase,
  type RetailerChecklistState,
} from "@/lib/monitor/monitorNavigation";
import { presentElapsed } from "@/lib/monitor/monitorWorkspaceModel";
import type { MonitorProgressView } from "@/lib/monitor/monitorWorkspaceModel";
import {
  resolveCompanionLink,
  workflowJourney,
  workflowPresentation,
  type CompanionLinkState,
  type JourneyStatus,
  type JourneyStep,
  type WorkflowCue,
  type WorkflowPrimary,
} from "@/lib/monitor/monitorWorkflowGuide";
import type { AssistedAnalysisState } from "@/lib/monitor/companionCollection";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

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
  analysisState?: AssistedAnalysisState | null;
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
  active: boolean,
): string {
  const tasks = copy.tasks;
  if (state === "awaiting") return tasks.retailerAwaiting;
  if (state === "interaction_required") return tasks.retailerInteraction;
  if (state === "collecting") return tasks.retailerCurrentlyCollecting;
  if (state === "completed") return tasks.retailerCompleteCoverage;
  if (state === "limited") return tasks.retailerLimited;
  if (state === "interrupted") return familiesAnalyzed > 0 ? tasks.retailerInterruptedLimited : tasks.retailerInterrupted;
  if (state === "cancelled") return tasks.retailerCancelled;
  if (state === "access_unavailable") return active ? tasks.retailerAttention : tasks.retailerAccessUnavailable;
  if (state === "not_reached") return tasks.retailerNotReached;
  if (state === "unknown") return tasks.retailerUnknown;
  return tasks.retailerFailed;
}

function retailerMarker(state: RetailerChecklistState): string {
  if (state === "completed") return "✓";
  if (state === "limited" || state === "interrupted" || state === "cancelled" || state === "failed" || state === "access_unavailable") return "!";
  if (state === "collecting") return "…";
  if (state === "not_reached") return "–";
  if (state === "interaction_required") return "→";
  return "○";
}

function retailerRowClass(state: RetailerChecklistState, current: boolean): string {
  if (state === "completed") return "border border-emerald-400/40 bg-emerald-400/10 text-white";
  if (state === "limited" || state === "interrupted" || state === "cancelled" || state === "access_unavailable") {
    return "border border-amber-300/40 bg-amber-300/10 text-white";
  }
  if (state === "failed") return "border border-rose-400/30 bg-rose-400/10 text-white";
  if (state === "collecting" || (current && state === "interaction_required")) {
    return "border border-[#ff6600] bg-[#ff6600]/15 text-white";
  }
  if (state === "not_reached") return "border border-white/10 text-white/40";
  return current ? "border border-[#ff6600]/70 bg-white/10 text-white" : "border border-white/10 text-white/55";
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

function guidance(input: {
  copy: TenantMessages["monitor"];
  phase: FloatingTaskPhase;
  cue: WorkflowCue;
  retailer: string;
  previous: { retailer: string; state: "completed" | "limited" | "failed" } | null;
}): string {
  const tasks = input.copy.tasks;
  if (input.cue === "unavailable") return tasks.guideUnavailable;
  if (input.cue === "disconnected" || input.cue === "connecting") return tasks.guideConnect;
  if (input.cue === "opening_requested") {
    return interpolateTenantMessage(tasks.guideOpeningRequested, { retailer: input.retailer });
  }
  if (input.cue === "retailer_open") return tasks.guideRetailerOpen;
  if (input.cue === "collecting") return tasks.guideCollecting;
  if (input.cue === "finalizing") return tasks.guideFinalizing;
  if (input.cue === "handoff_limited" && input.previous) {
    return interpolateTenantMessage(tasks.guideNextLimited, { previous: input.previous.retailer, retailer: input.retailer });
  }
  if (input.cue === "handoff_complete" && input.previous) {
    return interpolateTenantMessage(tasks.guideNextComplete, { previous: input.previous.retailer, retailer: input.retailer });
  }
  if (input.cue === "handoff_failed" && input.previous) {
    return interpolateTenantMessage(tasks.guideNextFailed, { previous: input.previous.retailer, retailer: input.retailer });
  }
  if (input.cue === "awaiting_open") return interpolateTenantMessage(tasks.guideOpenRetailer, { retailer: input.retailer });
  return nextAction(input.copy, input.phase);
}

function journeyText(copy: TenantMessages["monitor"], step: JourneyStep): string {
  const tasks = copy.tasks;
  if (step.kind === "connect") return tasks.journeyConnect;
  if (step.kind === "prepare") return tasks.journeyPrepare;
  if (step.kind === "explore") return tasks.journeyExplore;
  if (step.kind === "collect") {
    return step.retailer ? interpolateTenantMessage(tasks.journeyCollect, { retailer: step.retailer }) : tasks.journeyCollectGeneric;
  }
  return step.retailer ? interpolateTenantMessage(tasks.journeyAnalyze, { retailer: step.retailer }) : tasks.journeyAnalyzeGeneric;
}

function journeyStatusText(copy: TenantMessages["monitor"], status: JourneyStatus): string {
  const tasks = copy.tasks;
  if (status === "complete") return tasks.journeyStatusComplete;
  if (status === "current") return tasks.journeyStatusCurrent;
  if (status === "attention") return tasks.journeyStatusAttention;
  return tasks.journeyStatusUpcoming;
}

function analysisCopy(copy: TenantMessages["monitor"], state: AssistedAnalysisState, retailer: string): string {
  const tasks = copy.tasks;
  if (state === "preparing") return tasks.preparingAnalysis;
  if (state === "opening") return interpolateTenantMessage(tasks.openingRetailer, { retailer });
  if (state === "analyzing") return interpolateTenantMessage(tasks.analyzingRetailer, { retailer });
  if (state === "preparing_next") return tasks.preparingNextRetailer;
  if (state === "complete") return tasks.analysisComplete;
  if (state === "partial") return tasks.analysisPartial;
  if (state === "interrupted") return tasks.analysisInterrupted;
  if (state === "attention") return tasks.retailerNeedsAttention;
  if (state === "reconnect") return tasks.reconnectRequired;
  if (state === "resume") return tasks.resumeAnalysis;
  return tasks.cancellationRequested;
}

function openLabel(copy: TenantMessages["monitor"], retailer: string, handoff: boolean): string {
  const template = handoff ? copy.tasks.continueNamedRetailer : copy.tasks.openNamedRetailer;
  return interpolateTenantMessage(template, { retailer });
}

export function FloatingIntelligenceTasks({
  copy,
  tasks,
  companionConnected,
  companionLink,
  retailerPageOpen = false,
  retailerOpeningRequested = false,
  onCancel,
  onConnect,
  onView,
  onDismiss,
  onResume,
  onFocusRetailer,
  cancellationPendingIds = [],
}: {
  copy: TenantMessages["monitor"];
  tasks: readonly FloatingIntelligenceTask[];
  companionConnected: boolean;
  companionLink?: CompanionLinkState;
  retailerPageOpen?: boolean;
  /** Preview and tests can show a requested opening without a click. Production leaves this false. */
  retailerOpeningRequested?: boolean;
  /** Local click feedback. It does not change execution or retailer outcomes. */
  cancellationPendingIds?: readonly string[];
  onCancel: (jobId: string) => void;
  onConnect: () => void;
  onView: (monitorId: string, jobId: string | null) => boolean | void;
  onDismiss: (jobId: string) => void;
  onResume?: (jobId: string) => void;
  onFocusRetailer?: (jobId: string) => void;
}) {
  const link = resolveCompanionLink({ companionConnected, companionLink });
  const [openingRequested, setOpeningRequested] = useState<Record<string, boolean>>({});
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
          const cancelPending = cancellationPendingVisible({
            pending: cancellationPendingIds.includes(task.id),
            phase,
          });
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
          const pageConfirmed = retailerPageOpen && phase === "companion_required";
          const openingRequest = (retailerOpeningRequested || openingRequested[task.id] === true) && !pageConfirmed;
          const workflow = workflowPresentation({
            phase,
            companion: link,
            retailerPageOpen: pageConfirmed,
            retailerOpeningRequested: openingRequest,
            previous,
          });
          const journeyRetailers =
            checklist.length > 0
              ? checklist.map((item) => ({
                  id: item.sourceId,
                  retailer: item.retailer,
                  state: item.state,
                  current: item.current,
                }))
              : task.progress.sources.map((source) => ({
                  id: source.sourceId,
                  retailer: source.retailer,
                  state: source.status,
                  current: !taskTerminal && source.sourceId === task.progress.currentSourceId,
                }));
          const journey = workflowJourney({
            phase,
            acquisitionMode: task.progress.acquisitionMode,
            companion: link,
            retailers: journeyRetailers,
          });
          const assisted = task.analysisState ?? null;
          const assistedRetailer = retailerName || copy.tasks.retailer;
          const browserActive =
            task.progress.acquisitionMode === "BROWSER_COMPANION" && !taskTerminal && phase !== "automatic";
          const hideManualRetailer =
            assisted === "preparing" ||
            assisted === "opening" ||
            assisted === "analyzing" ||
            assisted === "preparing_next" ||
            assisted === "resume" ||
            assisted === "attention" ||
            assisted === "reconnect" ||
            assisted === "cancellation_requested";
          const handoff = workflow.cue === "handoff_complete" || workflow.cue === "handoff_limited" || workflow.cue === "handoff_failed";
          const presentationPrimary =
            assisted === "reconnect"
              ? "connect"
              : (browserActive || hideManualRetailer) && workflow.primary === "open_retailer"
                ? "none"
                : workflow.primary;
          const connectionFirst = presentationPrimary === "connect";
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
          const showRetailerLinks = phase === "companion_required" && workflow.cue !== "retailer_open" && !hideManualRetailer;
          return (
            <article
              key={task.id}
              data-floating-task={task.id}
              data-task-phase={phase}
              data-cancellation-pending={cancelPending ? "true" : "false"}
              data-task-expanded={expanded ? "true" : "false"}
              data-workflow-cue={workflow.cue}
              data-workflow-primary={presentationPrimary}
              data-companion-link-state={link}
              className={`flex max-h-[min(70dvh,34rem)] flex-col overflow-hidden rounded-[20px] border bg-[#10131a]/95 shadow-2xl shadow-black/40 backdrop-blur ${tone}`}
            >
              <header data-task-header className="flex shrink-0 items-start gap-3 p-4 pb-3">
                {cancelPending ? (
                  <span
                    className="mt-1 inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600] motion-reduce:animate-none"
                    data-task-progress="indeterminate"
                    data-cancellation-indicator
                    aria-hidden="true"
                  />
                ) : determinate ? (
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
                ) : taskTerminal ? (
                  <span className="mt-0.5 text-sm text-white/70" data-task-progress="terminal" aria-hidden="true">
                    –
                  </span>
                ) : (
                  <span
                    className="mt-1 inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600] motion-reduce:animate-none"
                    data-task-progress="indeterminate"
                    aria-hidden="true"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white" data-task-monitor>
                    {task.monitorName}
                  </p>
                  <p
                    className={`mt-0.5 text-sm ${cancelPending ? "font-semibold text-white" : "text-white/70"}`}
                    data-task-state
                    data-analysis-state={assisted ?? "server"}
                  >
                    {cancelPending
                      ? copy.tasks.cancellingAnalysis
                      : assisted
                        ? analysisCopy(copy, assisted, assistedRetailer)
                        : phaseCopy(copy, phase)}
                  </p>
                  {cancelPending ? (
                    <p
                      data-cancellation-guidance
                      className="mt-2 rounded-2xl border border-[#ff6600]/50 bg-[#ff6600]/10 px-3 py-2 text-sm leading-6 text-white"
                      role="status"
                      aria-live="polite"
                    >
                      {copy.tasks.cancellingAnalysisSupport}
                    </p>
                  ) : null}
                  {browserActive ? (
                    <div data-analysis-guidance className="mt-2 space-y-1 text-sm leading-6 text-white/80">
                      <p>{copy.tasks.keepChromeOpen}</p>
                      <p>{copy.tasks.analysisManaged}</p>
                    </div>
                  ) : null}
                  {!expanded && (workflow.cue === "disconnected" || workflow.cue === "connecting" || workflow.cue === "unavailable") ? (
                    <p className="mt-1 text-sm leading-6 text-white/75" data-task-next>
                      {guidance({ copy, phase, cue: workflow.cue, retailer: retailerName || copy.tasks.retailer, previous })}
                    </p>
                  ) : null}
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
                  className={monitorTertiaryClass}
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  onClick={() => setExpandedId(expanded ? null : task.id)}
                >
                  {expanded ? copy.tasks.collapse : copy.tasks.expand}
                </button>
              </header>
              {expanded ? (
                <div id={bodyId} data-task-body className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
                  <ol data-workflow-journey aria-label={copy.tasks.journeyLabel} className="space-y-1.5">
                    {journey.map((step, index) => (
                      <li
                        key={step.id}
                        data-journey-step={step.id}
                        data-journey-kind={step.kind}
                        data-journey-status={step.status}
                        className={`flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm ${
                          step.status === "current"
                            ? "border border-[#ff6600] bg-[#ff6600]/15 text-white"
                            : step.status === "complete"
                              ? "border border-emerald-300/40 bg-emerald-400/10 text-white"
                              : step.status === "attention"
                                ? "border border-amber-200/40 bg-amber-300/10 text-white"
                                : "border border-white/10 text-white/55"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          data-journey-marker={step.status}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current text-[11px] font-semibold"
                        >
                          {step.status === "complete" ? "✓" : step.status === "attention" ? "!" : index + 1}
                        </span>
                        <span className="sr-only">{journeyStatusText(copy, step.status)}. </span>
                        <span className="min-w-0">{journeyText(copy, step)}</span>
                      </li>
                    ))}
                  </ol>
                  <section
                    data-next-action
                    data-workflow-cue={workflow.cue}
                    data-retailer-page={workflow.cue === "retailer_open" ? "confirmed" : workflow.cue === "opening_requested" ? "unconfirmed" : "unknown"}
                    data-opening-feedback={workflow.cue === "opening_requested" ? "visible" : "idle"}
                    className={`rounded-2xl border p-3 ${
                      workflow.primary === "none" && phase !== "companion_required"
                        ? "border-white/10 bg-white/[0.03]"
                        : "border-[#ff6600]/45 bg-[#ff6600]/10"
                    }`}
                    aria-live="polite"
                  >
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#ff6600]">{copy.tasks.nextActionLabel}</p>
                    <p className="mt-1 text-sm leading-6 text-white" data-task-next data-companion-guidance>
                      {assisted
                        ? analysisCopy(copy, assisted, assistedRetailer)
                        : guidance({ copy, phase, cue: workflow.cue, retailer: retailerName || copy.tasks.retailer, previous })}
                    </p>
                    {link === "connected" && phase === "companion_required" ? (
                      <p className="mt-1 text-sm text-emerald-200" data-companion-connected>
                        {copy.tasks.connectedConfirmed}
                      </p>
                    ) : null}
                  </section>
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
                      <p className="sr-only">{copy.tasks.checklistLabel}</p>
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
                            data-retailer-current={!connectionFirst && item.current ? "true" : "false"}
                            className={`flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm ${retailerRowClass(connectionFirst && item.current ? "awaiting" : item.state, !connectionFirst && item.current)}`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span aria-hidden="true" data-retailer-marker={connectionFirst && item.current ? "awaiting" : item.state}>
                                {retailerMarker(connectionFirst && item.current ? "awaiting" : item.state)}
                              </span>
                              <span className="min-w-0 truncate">
                                {item.retailer}
                                {!connectionFirst && item.current ? ` · ${copy.tasks.currentRetailer}` : ""}
                              </span>
                            </span>
                            <span className="shrink-0 text-white/70">
                              {connectionFirst && item.current
                                ? copy.tasks.journeyStatusUpcoming
                                : retailerStateCopy(copy, item.state, item.familiesAnalyzed, !taskTerminal)}
                            </span>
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
                  ) : taskTerminal ? null : (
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
                </div>
              ) : null}
              {expanded ? (
                <footer data-task-footer className="shrink-0 space-y-2 border-t border-white/10 p-4 pt-3">
                  {assisted === "resume" && onResume ? (
                    <button type="button" className={`${monitorPrimaryClass} w-full`} data-analysis-action="resume" onClick={() => onResume(task.id)}>
                      {copy.tasks.resumeAnalysis}
                    </button>
                  ) : null}
                  {assisted === "attention" && onFocusRetailer ? (
                    <>
                      <button type="button" className={`${monitorPrimaryClass} w-full`} data-analysis-action="focus" onClick={() => onFocusRetailer(task.id)}>
                        {copy.tasks.showRetailer}
                      </button>
                      <p className="text-sm text-white/70" data-analysis-follow-up="resume">
                        {copy.tasks.attentionResume}
                      </p>
                    </>
                  ) : null}
                  <WorkflowActions
                    copy={copy}
                    taskId={task.id}
                    primary={presentationPrimary}
                    connecting={workflow.cue === "connecting"}
                    openingRequested={workflow.cue === "opening_requested"}
                    handoff={handoff}
                    retailerName={retailerName}
                    actions={actions}
                    showRetailerLinks={showRetailerLinks}
                    onConnect={onConnect}
                    onOpenRetailer={() => setOpeningRequested((current) => ({ ...current, [task.id]: true }))}
                    onView={() => {
                      const started = onView(task.monitorId, floatingTaskResultJobId({ phase, jobId: task.id })) === true;
                      const dismissId = terminalTaskDismissal({ phase, taskId: task.id, navigationStarted: started });
                      if (dismissId) onDismiss(dismissId);
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    {taskTerminal ? (
                      <button type="button" className={monitorSecondaryClass} onClick={() => onDismiss(task.id)}>
                        {copy.tasks.dismiss}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={monitorDestructiveClass}
                        data-cancel-state={cancelPending ? "pending" : phase === "cancellation_requested" ? "requested" : "ready"}
                        disabled={phase === "cancellation_requested" || cancelPending}
                        aria-busy={cancelPending}
                        onClick={() => {
                          if (phase === "cancellation_requested" || cancelPending) return;
                          onCancel(task.id);
                        }}
                      >
                        {cancelPending ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#ff6600]/30 border-t-[#ff6600] motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                            {copy.tasks.cancellingAnalysis}
                          </span>
                        ) : (
                          copy.actions.cancel
                        )}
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

function WorkflowActions({
  copy,
  taskId,
  primary,
  connecting,
  openingRequested,
  handoff,
  retailerName,
  actions,
  showRetailerLinks,
  onConnect,
  onOpenRetailer,
  onView,
}: {
  copy: TenantMessages["monitor"];
  taskId: string;
  primary: WorkflowPrimary;
  connecting: boolean;
  openingRequested: boolean;
  handoff: boolean;
  retailerName: string;
  actions: ReturnType<typeof companionRetailerActions>;
  showRetailerLinks: boolean;
  onConnect: () => void;
  onOpenRetailer: () => void;
  onView: () => void;
}) {
  const named = retailerName || copy.tasks.retailer;
  const connectionFirst = primary === "connect";
  const reasonId = `retailer-prerequisite-${taskId}`;
  const retailerLinks = showRetailerLinks && !connectionFirst;
  return (
    <div className="flex flex-col gap-2">
      {connectionFirst ? (
        <button
          type="button"
          className={`${monitorPrimaryClass} w-full`}
          data-primary-action="connect"
          disabled={connecting}
          aria-busy={connecting}
          onClick={() => {
            if (connecting) return;
            onConnect();
          }}
        >
          {connecting ? copy.tasks.connecting : copy.intelligence.connectCompanion}
        </button>
      ) : null}
      {connectionFirst && actions.primary ? (
        <>
          <button
            type="button"
            className={`${monitorSecondaryClass} w-full`}
            data-retailer-action="unavailable"
            disabled
            aria-describedby={reasonId}
          >
            {openLabel(copy, named, handoff)}
          </button>
          <p id={reasonId} data-retailer-prerequisite className="text-sm leading-6 text-white/75">
            {interpolateTenantMessage(copy.tasks.retailerAfterConnection, { retailer: named })}
          </p>
        </>
      ) : null}
      {primary === "open_retailer" && actions.primary ? (
        <a
          href={actions.primary.href}
          target="_blank"
          rel="noreferrer"
          className={`${monitorPrimaryClass} w-full`}
          data-companion-link={actions.primary.kind}
          data-primary-retailer-action="true"
          data-retailer-opening={openingRequested ? "requested" : "available"}
          onClick={onOpenRetailer}
        >
          {openLabel(copy, named, handoff)}
        </a>
      ) : null}
      {openingRequested ? (
        <p data-opening-requested className="text-sm text-white/75">
          {copy.tasks.openingRequested}
        </p>
      ) : null}
      {primary === "view_intelligence" || primary === "view_available" ? (
        <button type="button" className={`${monitorPrimaryClass} w-full`} data-primary-action="view" onClick={onView}>
          {primary === "view_available" ? copy.tasks.viewAvailableIntelligence : copy.tasks.viewIntelligence}
        </button>
      ) : null}
      {retailerLinks
        ? actions.secondary.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className={monitorSecondaryClass}
              data-companion-link={link.kind}
              data-secondary-category={link.label}
              onClick={onOpenRetailer}
            >
              {link.label}
            </a>
          ))
        : null}
    </div>
  );
}
