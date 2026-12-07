"use client";

import type { ReactNode } from "react";
import { ChevronDown, Search, X } from "lucide-react";

import {
  monitorIconButtonClass,
  monitorSearchFieldClass,
  monitorSecondaryClass,
  monitorSelectActiveClass,
  monitorSelectClass,
} from "@/components/monitor/monitorInteraction";
import {
  monitorCollectionIsDefault,
  monitorCollectionIsFiltering,
  monitorMethodChoices,
  monitorSourceChoices,
  monitorStatusChoices,
  type MonitorCollectionCard,
  type MonitorCollectionControls,
  type MonitorPresentationStatus,
  type MonitorSortId,
} from "@/lib/monitor/monitorCollection";
import type { AnalysisMethodId } from "@/lib/monitor/monitorDashboard";
import { retailerName } from "@/lib/monitor/monitorWorkspaceModel";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const SORTS: readonly MonitorSortId[] = ["recent", "created", "name_asc", "name_desc", "opportunities", "models"];

function choiceLabel(label: string, active: string, selected: boolean): string {
  return selected ? `${label}. ${active}` : label;
}

export function MonitorCollectionToolbar({
  copy,
  locale,
  cards,
  shown,
  controls,
  onChange,
  onReset,
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  cards: readonly MonitorCollectionCard[];
  shown: number;
  controls: MonitorCollectionControls;
  onChange: (next: MonitorCollectionControls) => void;
  onReset: () => void;
}) {
  const collection = copy.intelligence.collection;
  const filtering = monitorCollectionIsFiltering(controls);
  const total = cards.length;
  const countTemplate = total === 1 ? collection.countOne : collection.count;
  const showingTemplate = total === 1 ? collection.showingOne : collection.showing;
  const sources = monitorSourceChoices(cards, controls.sourceId, locale).map((source) => ({
    id: source.id,
    label: source.label === source.id ? retailerName(source.id) : source.label,
  }));
  const statuses = monitorStatusChoices(cards, controls.status);
  const methods = monitorMethodChoices(cards, controls.method);
  const sortLabels: Record<MonitorSortId, string> = {
    recent: collection.sortRecent,
    created: collection.sortCreated,
    name_asc: collection.sortNameAsc,
    name_desc: collection.sortNameDesc,
    opportunities: collection.sortOpportunities,
    models: collection.sortModels,
  };
  const statusLabels: Record<MonitorPresentationStatus, string> = {
    completed: collection.statuses.completed,
    partial: collection.statuses.partial,
    in_progress: collection.statuses.in_progress,
    not_analyzed: collection.statuses.not_analyzed,
    failed: collection.statuses.failed,
    cancelled: collection.statuses.cancelled,
    blocked: collection.statuses.blocked,
  };
  const methodLabels: Record<AnalysisMethodId, string> = {
    automatic: collection.methods.automatic,
    companion: collection.methods.companion,
  };

  return (
    <section data-monitor-management className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{collection.heading}</h2>
          <p className="mt-2 text-sm leading-6 text-white/65">{collection.support}</p>
        </div>
        <div className="text-sm font-medium text-white/80 sm:text-right" aria-live="polite">
          <p data-monitor-count>{interpolateTenantMessage(countTemplate, { count: total })}</p>
          {filtering ? (
            <p className="mt-1 text-white" data-monitor-results>
              {interpolateTenantMessage(showingTemplate, { shown, total })}
            </p>
          ) : null}
        </div>
      </header>
      <div data-monitor-toolbar className="flex max-w-full flex-wrap items-end gap-3">
        <div className="w-full min-w-0 flex-[1_1_18rem] xl:max-w-xl">
          <label htmlFor="monitor-search" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-white/65">
            {collection.searchLabel}
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-white/70" aria-hidden="true" />
            <input
              id="monitor-search"
              type="search"
              value={controls.query}
              placeholder={collection.searchPlaceholder}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              data-monitor-search
              className={monitorSearchFieldClass}
              onChange={(event) => onChange({ ...controls, query: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Escape" && controls.query) {
                  event.preventDefault();
                  onChange({ ...controls, query: "" });
                }
              }}
            />
            {controls.query ? (
              <button
                type="button"
                className={`${monitorIconButtonClass} absolute top-1/2 right-1 -translate-y-1/2`}
                aria-label={collection.clearSearch}
                data-monitor-clear-search
                onClick={() => onChange({ ...controls, query: "" })}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <FilterSelect
          id="monitor-source-filter"
          label={choiceLabel(collection.sourceLabel, collection.selected, controls.sourceId !== "")}
          text={collection.sourceLabel}
          active={controls.sourceId !== ""}
          selectedWord={collection.selected}
          value={controls.sourceId}
          dataAttr="data-monitor-source"
          onChange={(value) => onChange({ ...controls, sourceId: value })}
        >
          <option value="">{collection.allSources}</option>
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="monitor-status-filter"
          label={choiceLabel(collection.statusLabel, collection.selected, controls.status !== "")}
          text={collection.statusLabel}
          active={controls.status !== ""}
          selectedWord={collection.selected}
          value={controls.status}
          dataAttr="data-monitor-status"
          onChange={(value) => onChange({ ...controls, status: value as MonitorPresentationStatus | "" })}
        >
          <option value="">{collection.allStatuses}</option>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {statusLabels[status]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="monitor-method-filter"
          label={choiceLabel(collection.methodLabel, collection.selected, controls.method !== "")}
          text={collection.methodLabel}
          active={controls.method !== ""}
          selectedWord={collection.selected}
          value={controls.method}
          dataAttr="data-monitor-method"
          onChange={(value) => onChange({ ...controls, method: value as AnalysisMethodId | "" })}
        >
          <option value="">{collection.allMethods}</option>
          {methods.map((method) => (
            <option key={method} value={method}>
              {methodLabels[method]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="monitor-sort"
          label={choiceLabel(collection.sortLabel, collection.selected, controls.sort !== "recent")}
          text={collection.sortLabel}
          active={controls.sort !== "recent"}
          selectedWord={collection.selected}
          value={controls.sort}
          dataAttr="data-monitor-sort"
          onChange={(value) => onChange({ ...controls, sort: value as MonitorSortId })}
        >
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {sortLabels[sort]}
            </option>
          ))}
        </FilterSelect>
        <div className="w-full min-w-0 sm:w-auto">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-transparent select-none" aria-hidden="true">
            {collection.reset}
          </span>
          <button
            type="button"
            className={`${monitorSecondaryClass} w-full sm:w-auto`}
            data-monitor-reset
            disabled={monitorCollectionIsDefault(controls)}
            onClick={onReset}
          >
            {collection.reset}
          </button>
        </div>
      </div>
    </section>
  );
}

function FilterSelect({
  id,
  label,
  text,
  active,
  selectedWord,
  value,
  dataAttr,
  onChange,
  children,
}: {
  id: string;
  label: string;
  text: string;
  active: boolean;
  selectedWord: string;
  value: string;
  dataAttr: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="w-full min-w-0 flex-[1_1_12rem] sm:max-w-[16rem]">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/65">
        <span>{text}</span>
        {active ? (
          <span className="rounded-full border border-white/40 px-2 py-0.5 text-[10px] font-semibold tracking-normal text-white normal-case">
            {selectedWord}
          </span>
        ) : null}
      </label>
      <div className="relative">
        <select
          id={id}
          aria-label={label}
          value={value}
          {...{ [dataAttr]: true }}
          className={active ? monitorSelectActiveClass : monitorSelectClass}
          onChange={(event) => onChange(event.target.value)}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-white/70" aria-hidden="true" />
      </div>
    </div>
  );
}
