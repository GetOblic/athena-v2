"use client";

import {
  monitorPrimaryClass,
  monitorSecondaryClass,
} from "@/components/monitor/monitorInteraction";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

export function historyActionBarVisible(section: string, selectedCount: number): boolean {
  return section === "history" && selectedCount > 0;
}

/** One selected analysis opens that execution. Two open Market Evolution. */
export function historySelectionDestination(selectedCount: number): "historical" | "evolution" | null {
  if (selectedCount === 1) return "historical";
  if (selectedCount === 2) return "evolution";
  return null;
}

export function historySelectionCountLabel(
  history: TenantMessages["monitor"]["history"],
  count: number,
): string {
  if (count <= 0) return history.selectedCountNone;
  if (count === 1) return history.selectedCountOne;
  return interpolateTenantMessage(history.selectedCount, { count });
}

/**
 * Desktop left inset follows the w-64 sidebar plus main padding (lg:p-8, xl:p-10).
 * With a floating task, the right edge stays clear of that panel.
 * Smaller screens keep the bar in the history flow when a floating task is present.
 */
const desktopContentLeft =
  "lg:left-[calc(16rem+2rem)] xl:left-[calc(16rem+2.5rem)]";

export function HistorySelectionBar({
  copy,
  selectedCount,
  canOpen,
  canClear,
  canEvolve,
  reserveFloatingTasks,
  onOpen,
  onClear,
  onEvolve,
}: {
  copy: TenantMessages["monitor"];
  selectedCount: number;
  canOpen: boolean;
  canClear: boolean;
  canEvolve: boolean;
  reserveFloatingTasks: boolean;
  onOpen: () => void;
  onClear: () => void;
  onEvolve: () => void;
}) {
  const destination = historySelectionDestination(selectedCount);
  if (!destination) return null;
  const comparing = destination === "evolution";
  const countLabel = historySelectionCountLabel(copy.history, selectedCount);
  const guidance = comparing ? copy.history.compareGuidance : copy.history.historicalGuidance;
  const primaryLabel = comparing ? copy.history.compareAnalyses : copy.history.viewHistoricalIntelligence;
  const placement = reserveFloatingTasks
    ? `sticky top-3 z-20 lg:fixed lg:top-auto lg:bottom-[max(1rem,env(safe-area-inset-bottom))] ${desktopContentLeft} lg:right-[calc(28rem+3rem)]`
    : `fixed bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 left-3 right-3 sm:left-6 sm:right-6 ${desktopContentLeft} lg:right-8 xl:right-10`;
  return (
    <div
      data-history-action-bar
      data-history-action-persistent="true"
      data-history-bar-bounds="content"
      data-history-destination={destination}
      data-history-bar-placement={reserveFloatingTasks ? "clear-floating" : "bottom"}
      data-floating-collision={reserveFloatingTasks ? "prevented" : "none"}
      className={placement}
    >
      <div
        role="region"
        aria-label={countLabel}
        className="flex flex-col gap-3 rounded-[24px] border border-white/15 bg-[#10131a]/95 p-3 shadow-2xl shadow-black/40 backdrop-blur sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 sm:max-w-xl">
          <p className="text-sm font-semibold text-white" data-history-selected-count={selectedCount} aria-live="polite">
            {countLabel}
          </p>
          <p className="mt-1 text-sm leading-5 text-white/60" data-history-selection-guidance>
            {guidance}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            type="button"
            className={monitorSecondaryClass}
            data-history-clear-selection
            disabled={!canClear}
            onClick={onClear}
          >
            {copy.history.clearSelection}
          </button>
          <button
            type="button"
            className={`${monitorPrimaryClass} w-full sm:w-auto`}
            data-history-primary-action={destination}
            {...(comparing ? { "data-history-compare": true } : { "data-history-open-results": true })}
            disabled={comparing ? !canEvolve : !canOpen}
            onClick={comparing ? onEvolve : onOpen}
          >
            {primaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
