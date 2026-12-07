"use client";

import { useState } from "react";
import { AppWindow, Check, Zap } from "lucide-react";

import { IntelligenceCoverageRequest } from "@/components/monitor/IntelligenceCoverageRequest";
import type { MonitorCustomerCategory } from "@/lib/monitor/monitorWorkspaceModel";
import {
  availableAnalysisMethods,
  creationContinueEnabled,
  creationStepState,
  planAnalysisMethodSwitch,
  sourcesForAnalysisMethod,
  CREATION_STEPS,
  type AnalysisMethodId,
  type CreationStep,
  type CustomerIntelligenceCatalog,
} from "@/lib/monitor/monitorDashboard";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";
import type { TenantMessages } from "@/lib/tenantI18n/types";

const fieldClass =
  "w-full rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-white/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]";
const primaryClass =
  "inline-flex h-11 items-center justify-center rounded-full bg-[#ff6600] px-5 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";
const secondaryClass =
  "inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600] disabled:opacity-40";

export type CreationScope = {
  mode: "categories" | "whole_catalog";
  categories: MonitorCustomerCategory[];
  selectedKeys: string[];
  status: "idle" | "loading" | "ready" | "unavailable";
};

export type CreationDraft = {
  id: string | null;
  name: string;
  industryId: string;
  capabilityId: string;
  classified: boolean;
  analysisMethod: AnalysisMethodId | "";
  sourceIds: string[];
  scopes: Record<string, CreationScope>;
};

const METHOD_ICONS = {
  automatic: Zap,
  companion: AppWindow,
} as const;

function monogram(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toLocaleUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toLocaleUpperCase())
    .join("");
}

function SelectionMark({ selected }: { selected: boolean }) {
  return (
    <span
      data-selection-indicator={selected ? "selected" : "unselected"}
      className={
        selected
          ? "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ff6600] text-white"
          : "h-6 w-6 shrink-0 rounded-full border border-white/25"
      }
      aria-hidden="true"
    >
      {selected ? <Check className="h-3.5 w-3.5" /> : null}
    </span>
  );
}

export function AnalysisMethodSwitchNotice({
  copy,
  retailers,
  onConfirm,
  onStay,
}: {
  copy: TenantMessages["monitor"]["intelligence"];
  retailers: string;
  onConfirm: () => void;
  onStay: () => void;
}) {
  return (
    <div
      data-method-switch
      role="alertdialog"
      aria-labelledby="analysis-method-switch-title"
      className="rounded-[24px] border border-[#ff6600]/40 bg-[#ff6600]/10 p-4"
    >
      <h3 id="analysis-method-switch-title" className="font-medium text-white">
        {copy.methodSwitchTitle}
      </h3>
      <p className="mt-2 text-sm leading-6 text-white/75">{copy.methodSwitchBody}</p>
      <p className="mt-2 text-sm leading-6 text-white">
        {interpolateTenantMessage(copy.methodSwitchRetailers, { retailers })}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={primaryClass} onClick={onConfirm}>
          {copy.methodSwitchConfirm}
        </button>
        <button type="button" className={secondaryClass} onClick={onStay}>
          {copy.methodSwitchStay}
        </button>
      </div>
    </div>
  );
}

export function MonitorCreation({
  copy,
  locale,
  catalog,
  step,
  draft,
  mixed,
  saving,
  companionConnected,
  onIndustry,
  onCapability,
  onAnalysisMethod,
  onToggleSource,
  onScopeMode,
  onToggleCategory,
  onName,
  onContinue,
  onBack,
  onReviewStep,
  onActivate,
  onCancel,
  onConnectCompanion,
  onDisconnectCompanion,
  onDiscoverCategories,
}: {
  copy: TenantMessages["monitor"];
  locale: string;
  catalog: CustomerIntelligenceCatalog;
  step: CreationStep;
  draft: CreationDraft;
  mixed: boolean;
  saving: boolean;
  companionConnected: boolean;
  onIndustry: (industryId: string) => void;
  onCapability: (capabilityId: string) => void;
  onAnalysisMethod: (method: AnalysisMethodId) => void;
  onToggleSource: (sourceId: string) => void;
  onScopeMode: (sourceId: string, mode: CreationScope["mode"]) => void;
  onToggleCategory: (sourceId: string, categoryKey: string) => void;
  onName: (name: string) => void;
  onContinue: () => void;
  onBack: () => void;
  onReviewStep: (step: CreationStep) => void;
  onActivate: () => void;
  onCancel: () => void;
  onConnectCompanion: () => void;
  onDisconnectCompanion: () => void;
  onDiscoverCategories: (sourceId: string) => void;
}) {
  const intelligence = copy.intelligence;
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [categoryQueries, setCategoryQueries] = useState<Record<string, string>>({});
  const [pendingMethod, setPendingMethod] = useState<AnalysisMethodId | null>(null);
  const [seenStep, setSeenStep] = useState(step);
  if (step !== seenStep) {
    setSeenStep(step);
    setPendingMethod(null);
  }
  const industries = catalog.industries.filter((industry) =>
    catalog.capabilities.some((capability) => capability.industryIds.includes(industry.id)),
  );
  const capabilities = catalog.capabilities.filter(
    (capability) =>
      capability.availability === "available" &&
      (draft.industryId === "" || capability.industryIds.includes(draft.industryId)),
  );
  const methods = availableAnalysisMethods(catalog, draft.industryId, draft.capabilityId);
  const methodSources = draft.analysisMethod
    ? sourcesForAnalysisMethod(catalog, draft.industryId, draft.capabilityId, draft.analysisMethod)
    : [];
  const chosenSources = catalog.sources.filter((source) => draft.sourceIds.includes(source.id));
  const selectedMethodSources = methodSources.filter((source) => draft.sourceIds.includes(source.id));
  const browserSelected = chosenSources.some(
    (source) => source.requiredCustomerAcquisitionInteraction.customerActionRequired,
  );
  const industryLabel = (industryId: string, fallback: string) =>
    intelligence.industries[industryId as keyof typeof intelligence.industries] ?? fallback;
  const capabilityCopy = intelligence.capabilities.BESTSELLER_INTELLIGENCE;
  const stepIndex = CREATION_STEPS.indexOf(step);
  const continueEnabled = creationContinueEnabled({
    catalog,
    step,
    industryId: draft.industryId,
    capabilityId: draft.capabilityId,
    analysisMethod: draft.analysisMethod,
    sourceIds: draft.sourceIds,
    scopes: chosenSources.map((source) => {
      const scope = draft.scopes[source.id];
      return {
        sourceId: source.id,
        mode: scope?.mode ?? "categories",
        selectedCount: scope?.selectedKeys.length ?? 0,
        wholeCatalogSupported: source.requiredCustomerAcquisitionInteraction.id === "autonomous",
      };
    }),
  });
  const pendingNames = pendingMethod
    ? planAnalysisMethodSwitch({
        catalog,
        industryId: draft.industryId,
        capabilityId: draft.capabilityId,
        sourceIds: draft.sourceIds,
        nextMethod: pendingMethod,
      }).removedSourceIds
        .map((sourceId) => catalog.sources.find((source) => source.id === sourceId)?.displayName ?? sourceId)
        .join(", ")
    : "";

  function chooseMethod(method: AnalysisMethodId) {
    if (method === draft.analysisMethod) {
      setPendingMethod(null);
      return;
    }
    const plan = planAnalysisMethodSwitch({
      catalog,
      industryId: draft.industryId,
      capabilityId: draft.capabilityId,
      sourceIds: draft.sourceIds,
      nextMethod: method,
    });
    if (plan.requiresConfirmation) {
      setPendingMethod(method);
      return;
    }
    setPendingMethod(null);
    onAnalysisMethod(method);
  }

  return (
    <section data-monitor-creation data-creation-step={step} className="min-w-0 space-y-5 rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-xl font-semibold text-white">
          {draft.id ? intelligence.save : intelligence.newMonitor}
        </h2>
        <button type="button" className={secondaryClass} onClick={onCancel}>
          {intelligence.cancel}
        </button>
      </div>
      <ol data-creation-progress aria-label={intelligence.progressLabel} className="flex gap-2 overflow-x-auto pb-1">
        {CREATION_STEPS.map((item, index) => {
          const state = creationStepState(step, item);
          const label = intelligence.steps[item];
          const className =
            state === "current"
              ? "flex w-full items-center gap-2 whitespace-nowrap rounded-full border border-[#ff6600] bg-[#ff6600] px-3 py-2 text-xs font-semibold text-white sm:text-sm"
              : state === "completed"
                ? "flex w-full items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-xs font-medium text-white/55 sm:text-sm"
                : "flex w-full items-center gap-2 whitespace-nowrap rounded-full border border-white/10 px-3 py-2 text-xs text-white/40 sm:text-sm";
          const content = (
            <>
              {state === "completed" ? (
                <Check data-step-mark="check" className="h-3.5 w-3.5 shrink-0 text-[#ff6600]" aria-hidden="true" />
              ) : (
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[10px]" aria-hidden="true">
                  {index + 1}
                </span>
              )}
              <span className="min-w-0 leading-snug">{label}</span>
            </>
          );
          return (
            <li key={item} data-creation-step-state={state} data-creation-step-id={item} className="flex min-w-fit flex-1">
              {state === "completed" ? (
                <button
                  type="button"
                  className={`${className} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]`}
                  onClick={() => onReviewStep(item)}
                >
                  <span className="sr-only">{intelligence.stepState.completed}. </span>
                  {content}
                </button>
              ) : (
                <span className={className} aria-current={state === "current" ? "step" : undefined}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {step === "industry" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {industries.map((industry) => {
            const selected = draft.industryId === industry.id;
            return (
              <button
                key={industry.id}
                type="button"
                aria-pressed={selected}
                className={
                  selected
                    ? "rounded-[24px] border border-[#ff6600] bg-[#ff6600]/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                    : "rounded-[24px] border border-white/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                }
                onClick={() => onIndustry(industry.id)}
              >
                <span className="flex items-start justify-between gap-3">
                  <span>
                    <span className="block text-xs text-white/45">{intelligence.industry}</span>
                    <span className="mt-1 block font-medium">{industryLabel(industry.id, industry.displayName)}</span>
                  </span>
                  <SelectionMark selected={selected} />
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {step === "capability" ? (
        <div className="space-y-3">
          {capabilities.map((capability) => {
            const selected = draft.capabilityId === capability.id;
            const name =
              capability.id === "BESTSELLER_INTELLIGENCE" ? capabilityCopy.name : capability.displayName;
            const description =
              capability.id === "BESTSELLER_INTELLIGENCE" ? capabilityCopy.description : capability.description;
            return (
              <button
                key={capability.id}
                type="button"
                aria-pressed={selected}
                className={
                  selected
                    ? "w-full rounded-[24px] border border-[#ff6600] bg-[#ff6600]/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                    : "w-full rounded-[24px] border border-white/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                }
                onClick={() => onCapability(capability.id)}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{name}</span>
                    <span className="mt-2 block text-sm leading-6 text-white/65">{description}</span>
                  </span>
                  <SelectionMark selected={selected} />
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {step === "sources" ? (
        <div className="space-y-4">
          <div data-analysis-methods className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {methods.map((method) => {
              const selected = draft.analysisMethod === method;
              const Icon = METHOD_ICONS[method];
              const methodCopy = intelligence.methods[method];
              return (
                <button
                  key={method}
                  type="button"
                  data-analysis-method={method}
                  aria-pressed={selected}
                  className={
                    selected
                      ? "rounded-[24px] border border-[#ff6600] bg-[#ff6600]/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                      : "rounded-[24px] border border-white/10 bg-white/[0.02] p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                  }
                  onClick={() => chooseMethod(method)}
                >
                  <span className="flex items-start gap-3">
                    <span
                      className={
                        selected
                          ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#ff6600] text-white"
                          : "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 text-white/70"
                      }
                      aria-hidden="true"
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-3">
                        <span className="font-medium">{methodCopy.name}</span>
                        <SelectionMark selected={selected} />
                      </span>
                      <span className="mt-2 block text-sm leading-6 text-white/65">{methodCopy.description}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {pendingMethod ? (
            <AnalysisMethodSwitchNotice
              copy={intelligence}
              retailers={pendingNames}
              onConfirm={() => {
                const method = pendingMethod;
                setPendingMethod(null);
                onAnalysisMethod(method);
              }}
              onStay={() => setPendingMethod(null)}
            />
          ) : null}
          {mixed && draft.analysisMethod === "" ? (
            <p data-legacy-mixed className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-6 text-white/75">
              {intelligence.errors.mixed}
            </p>
          ) : null}
          {draft.analysisMethod ? (
            <div className="space-y-3">
              <p data-selected-count={selectedMethodSources.length} className="text-sm text-white/70">
                {interpolateTenantMessage(intelligence.selectedCount, { count: selectedMethodSources.length })}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {methodSources.map((source) => {
                  const selected = draft.sourceIds.includes(source.id);
                  return (
                    <button
                      key={source.id}
                      type="button"
                      data-source-id={source.id}
                      aria-pressed={selected}
                      className={
                        selected
                          ? "rounded-[24px] border border-[#ff6600] bg-[#ff6600]/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                          : "rounded-[24px] border border-white/10 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                      }
                      onClick={() => onToggleSource(source.id)}
                    >
                      <span className="flex items-start gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 text-sm font-semibold" aria-hidden="true">
                          {monogram(source.displayName)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span className="block font-medium">{source.displayName}</span>
                            <SelectionMark selected={selected} />
                          </span>
                          <span className="mt-1 block text-xs text-white/45">{intelligence.showcase.website}</span>
                          <span className="block break-all text-sm text-white/55">{source.canonicalWebsite}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div data-coverage-prompt data-coverage-open={coverageOpen ? "true" : "false"} className="rounded-[24px] border border-white/10 p-4">
            <h3 className="font-medium">{intelligence.coveragePromptTitle}</h3>
            <p className="mt-2 text-sm leading-6 text-white/70">{intelligence.coveragePromptBody}</p>
            {coverageOpen ? (
              <div className="mt-4 max-h-[36vh] overflow-y-auto pr-1">
                <IntelligenceCoverageRequest copy={copy} />
              </div>
            ) : (
              <button type="button" className={`${secondaryClass} mt-3`} onClick={() => setCoverageOpen(true)}>
                {intelligence.coverageRequest.submit}
              </button>
            )}
          </div>
        </div>
      ) : null}

      {step === "scope" ? (
        <div className="space-y-4">
          {browserSelected ? (
            <div data-companion-scope-guide className="rounded-2xl border border-white/10 p-4 text-sm">
              <p className="font-medium">{intelligence.companionName}</p>
              <p className="mt-2 leading-6 text-white/65">{intelligence.companionGuide}</p>
              <p className="mt-2 text-white/80">
                {companionConnected ? intelligence.companionConnected : intelligence.companionDisconnected}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={secondaryClass} onClick={onConnectCompanion}>
                  {intelligence.connectCompanion}
                </button>
                <button type="button" className={secondaryClass} onClick={onDisconnectCompanion}>
                  {intelligence.disconnectCompanion}
                </button>
              </div>
            </div>
          ) : null}
          {chosenSources.map((source) => {
            const scope = draft.scopes[source.id];
            const automatic = source.requiredCustomerAcquisitionInteraction.id === "autonomous";
            const categoryQuery = categoryQueries[source.id] ?? "";
            const visible = (scope?.categories ?? []).filter((category) =>
              category.displayName.toLocaleLowerCase(locale).includes(categoryQuery.toLocaleLowerCase(locale)),
            );
            const selectedCategories = (scope?.categories ?? []).filter((category) => scope?.selectedKeys.includes(category.categoryKey));
            return (
              <fieldset key={source.id} data-scope-source={source.id} className="min-w-0 rounded-[24px] border border-white/10 p-4">
                <legend className="px-1 text-sm font-medium">{source.displayName}</legend>
                <p className="break-all text-sm text-white/55">{source.canonicalWebsite}</p>
                <p className="mt-2 text-sm leading-6 text-white/70">
                  {automatic ? intelligence.wholeCatalogSupported : intelligence.browserScope}
                </p>
                {automatic ? (
                  <div className="mt-3 space-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`scope-${source.id}`}
                        checked={scope?.mode === "categories"}
                        onChange={() => onScopeMode(source.id, "categories")}
                      />
                      {copy.fields.selectedCategories}
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`scope-${source.id}`}
                        checked={scope?.mode === "whole_catalog"}
                        onChange={() => onScopeMode(source.id, "whole_catalog")}
                      />
                      {copy.fields.wholeCatalog}
                    </label>
                  </div>
                ) : null}
                {scope?.mode !== "whole_catalog" ? (
                  <div className="mt-3">
                    <button type="button" className={secondaryClass} onClick={() => onDiscoverCategories(source.id)}>
                      {intelligence.discoverCategories}
                    </button>
                    {scope?.status === "loading" ? (
                      <p className="mt-3 text-sm text-white/55">{intelligence.loading}</p>
                    ) : null}
                    {scope?.status === "unavailable" ? (
                      <p className="mt-3 text-sm text-white/70">{intelligence.errors.discoveryFailed}</p>
                    ) : null}
                    {(scope?.categories.length ?? 0) === 0 && scope?.status === "ready" ? (
                      <p className="mt-3 text-sm text-white/55">{intelligence.noCategories}</p>
                    ) : null}
                    {(scope?.categories.length ?? 0) > 0 ? (
                      <div className="mt-3">
                        <p className="text-sm text-white/70" data-category-count={source.id}>
                          {interpolateTenantMessage(intelligence.selectedCount, { count: scope?.selectedKeys.length ?? 0 })}
                        </p>
                        {selectedCategories.length > 0 ? (
                          <ul data-selected-categories={source.id} className="mt-2 flex flex-wrap gap-2">
                            {selectedCategories.map((category) => (
                              <li key={category.categoryKey}>
                                <button
                                  type="button"
                                  data-selected-category={category.categoryKey}
                                  className="inline-flex items-center gap-2 rounded-full border border-[#ff6600]/50 bg-[#ff6600]/10 px-3 py-1 text-sm text-white"
                                  onClick={() => onToggleCategory(source.id, category.categoryKey)}
                                >
                                  <span>{category.displayName}</span>
                                  <span className="text-white/60">{intelligence.removeCategory}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <label className="mt-3 block text-sm">
                          <span className="sr-only">{copy.fields.categorySearch}</span>
                          <input
                            className={fieldClass}
                            data-category-search={source.id}
                            value={categoryQuery}
                            placeholder={copy.fields.categorySearch}
                            onChange={(event) =>
                              setCategoryQueries((current) => ({ ...current, [source.id]: event.target.value }))
                            }
                          />
                        </label>
                        <div role="group" aria-label={source.displayName} className="mt-2 max-h-64 space-y-1 overflow-auto">
                          {visible.map((category) => {
                            const selected = scope?.selectedKeys.includes(category.categoryKey) === true;
                            return (
                              <button
                                key={category.categoryKey}
                                type="button"
                                data-category-key={category.categoryKey}
                                aria-pressed={selected}
                                className={
                                  selected
                                    ? "flex w-full items-center justify-between gap-3 rounded-2xl border border-[#ff6600] bg-[#ff6600]/10 px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                                    : "flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff6600]"
                                }
                                onClick={() => onToggleCategory(source.id, category.categoryKey)}
                              >
                                <span className={category.parentCategoryKey ? "pl-4" : undefined}>{category.displayName}</span>
                                <SelectionMark selected={selected} />
                              </button>
                            );
                          })}
                        </div>
                        {(scope?.selectedKeys.length ?? 0) === 0 ? (
                          <p className="mt-2 text-xs text-white/45">{intelligence.selectCategories}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </fieldset>
            );
          })}
        </div>
      ) : null}

      {step === "review" ? (
        <div className="space-y-4">
          <label className="block text-sm" data-review-name>
            <span className="mb-1 block text-white/70">{intelligence.name}</span>
            <input className={fieldClass} value={draft.name} onChange={(event) => onName(event.target.value)} />
          </label>
          <div className="rounded-[24px] border border-white/10 p-4 text-sm">
            <h3 className="font-medium">{intelligence.summary}</h3>
            {mixed ? (
              <p data-legacy-mixed className="mt-3 leading-6 text-white/75">
                {intelligence.errors.mixed}
              </p>
            ) : null}
            <p className="mt-3" data-review-industry>
              {intelligence.industry}: {industryLabel(draft.industryId, draft.industryId)}
            </p>
            <p className="mt-1" data-review-capability>
              {intelligence.capability}: {draft.classified ? capabilityCopy.name : intelligence.unclassified}
            </p>
            <p className="mt-1" data-review-method>
              {intelligence.analysisMethod}:{" "}
              {draft.analysisMethod ? intelligence.methods[draft.analysisMethod].name : intelligence.errors.mixed}
            </p>
            {draft.analysisMethod === "companion" || browserSelected ? (
              <p data-companion-run-note className="mt-3 leading-6 text-white/75">
                {intelligence.companionRunNote}
              </p>
            ) : null}
            <ul className="mt-3 space-y-3">
              {chosenSources.map((source) => {
                const scope = draft.scopes[source.id];
                const names =
                  scope?.mode === "whole_catalog"
                    ? copy.fields.wholeCatalog
                    : (scope?.categories ?? [])
                        .filter((category) => scope?.selectedKeys.includes(category.categoryKey))
                        .map((category) => category.displayName)
                        .join(", ");
                return (
                  <li key={source.id} data-review-source={source.id}>
                    <p className="font-medium">{source.displayName}</p>
                    <p className="break-all text-white/55">{source.canonicalWebsite}</p>
                    <p>
                      {intelligence.scope}: {names || "—"}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : null}

      <div data-creation-actions className="flex flex-wrap gap-2">
        {stepIndex > 0 ? (
          <button type="button" className={secondaryClass} onClick={onBack}>
            {intelligence.back}
          </button>
        ) : null}
        {step !== "review" ? (
          <button type="button" className={primaryClass} disabled={!continueEnabled} onClick={onContinue}>
            {intelligence.continue}
          </button>
        ) : (
          <button
            type="button"
            className={primaryClass}
            disabled={saving || mixed || !draft.name.trim()}
            onClick={onActivate}
          >
            {saving ? copy.actions.saving : draft.id ? intelligence.save : intelligence.activate}
          </button>
        )}
      </div>
    </section>
  );
}
