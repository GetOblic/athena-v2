"use client";

import { useState } from "react";

import { IntelligenceCoverageRequest } from "@/components/monitor/IntelligenceCoverageRequest";
import type { MonitorCustomerCategory } from "@/lib/monitor/monitorWorkspaceModel";
import {
  CREATION_STEPS,
  type CreationStep,
  type CustomerIntelligenceCatalog,
} from "@/lib/monitor/monitorDashboard";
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
  sourceIds: string[];
  scopes: Record<string, CreationScope>;
};

function monogram(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!.slice(0, 1).toLocaleUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toLocaleUpperCase())
    .join("");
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
  categoryQuery,
  onCategoryQuery,
  onIndustry,
  onCapability,
  onToggleSource,
  onScopeMode,
  onToggleCategory,
  onName,
  onContinue,
  onBack,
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
  categoryQuery: string;
  onCategoryQuery: (value: string) => void;
  onIndustry: (industryId: string) => void;
  onCapability: (capabilityId: string) => void;
  onToggleSource: (sourceId: string) => void;
  onScopeMode: (sourceId: string, mode: CreationScope["mode"]) => void;
  onToggleCategory: (sourceId: string, categoryKey: string) => void;
  onName: (name: string) => void;
  onContinue: () => void;
  onBack: () => void;
  onActivate: () => void;
  onCancel: () => void;
  onConnectCompanion: () => void;
  onDisconnectCompanion: () => void;
  onDiscoverCategories: (sourceId: string) => void;
}) {
  const intelligence = copy.intelligence;
  const [coverageOpen, setCoverageOpen] = useState(false);
  const industries = catalog.industries.filter((industry) =>
    catalog.capabilities.some((capability) => capability.industryIds.includes(industry.id)),
  );
  const capabilities = catalog.capabilities.filter(
    (capability) =>
      capability.availability === "available" &&
      (draft.industryId === "" || capability.industryIds.includes(draft.industryId)),
  );
  const sources = catalog.sources.filter(
    (source) =>
      source.industryId === draft.industryId &&
      source.supportedCapabilityIds.includes(draft.capabilityId),
  );
  const selectedSources = sources.filter((source) => draft.sourceIds.includes(source.id));
  const browserSelected = selectedSources.some(
    (source) => source.requiredCustomerAcquisitionInteraction.customerActionRequired,
  );
  const industryLabel = (industryId: string, fallback: string) =>
    intelligence.industries[industryId as keyof typeof intelligence.industries] ?? fallback;
  const capabilityCopy = intelligence.capabilities.BESTSELLER_INTELLIGENCE;
  const stepIndex = CREATION_STEPS.indexOf(step);

  return (
    <section data-monitor-creation data-creation-step={step} className="space-y-5 rounded-[28px] border border-white/10 bg-[var(--athena-card)] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-xl font-semibold text-white">
          {draft.id ? intelligence.save : intelligence.newMonitor}
        </h2>
        <button type="button" className={secondaryClass} onClick={onCancel}>
          {intelligence.cancel}
        </button>
      </div>
      <ol className="flex flex-wrap gap-2">
        {CREATION_STEPS.map((item, index) => (
          <li key={item}>
            <span
              className={
                item === step
                  ? "inline-flex rounded-full bg-[#ff6600] px-3 py-1 text-xs font-semibold text-white"
                  : "inline-flex rounded-full border border-white/10 px-3 py-1 text-xs text-white/60"
              }
              aria-current={item === step ? "step" : undefined}
            >
              {index + 1}. {intelligence.steps[item]}
            </span>
          </li>
        ))}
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
                <p className="text-xs text-white/45">{intelligence.industry}</p>
                <p className="mt-1 font-medium">{industryLabel(industry.id, industry.displayName)}</p>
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
                <p className="font-medium">{name}</p>
                <p className="mt-2 text-sm leading-6 text-white/65">{description}</p>
              </button>
            );
          })}
        </div>
      ) : null}

      {step === "sources" ? (
        <div className="space-y-3">
          {mixed ? (
            <p data-mixed-guard className="rounded-2xl border border-amber-200/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-50">
              {intelligence.mixed}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {sources.map((source) => {
              const selected = draft.sourceIds.includes(source.id);
              const automatic = source.requiredCustomerAcquisitionInteraction.id === "autonomous";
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
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 text-sm font-semibold" aria-hidden="true">
                      {monogram(source.displayName)}
                    </span>
                    <span>
                      <span className="block font-medium">{source.displayName}</span>
                      <span className="block text-sm text-white/55">{source.canonicalWebsite}</span>
                    </span>
                  </div>
                  <span className="mt-3 block text-sm text-white/75">
                    {automatic ? intelligence.automatic : intelligence.companionAnalysis}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="rounded-[24px] border border-white/10 p-4">
            <p className="text-sm leading-6 text-white/70">{intelligence.coverageRequest.unavailableSource}</p>
            {coverageOpen ? (
              <div className="mt-4">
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
            <div className="rounded-2xl border border-white/10 p-4 text-sm">
              <p className="font-medium">{intelligence.companionName}</p>
              <p className="mt-2 text-white/65">{intelligence.companionGuide}</p>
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
          {selectedSources.map((source) => {
            const scope = draft.scopes[source.id];
            const automatic = source.requiredCustomerAcquisitionInteraction.id === "autonomous";
            const visible = (scope?.categories ?? []).filter((category) =>
              category.displayName.toLocaleLowerCase(locale).includes(categoryQuery.toLocaleLowerCase(locale)),
            );
            return (
              <fieldset key={source.id} className="rounded-[24px] border border-white/10 p-4">
                <legend className="px-1 text-sm font-medium">{source.displayName}</legend>
                <p className="text-sm text-white/55">{source.canonicalWebsite}</p>
                <p className="mt-2 text-sm text-white/70">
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
                        <label className="block text-sm">
                          <span className="sr-only">{copy.fields.categorySearch}</span>
                          <input
                            className={fieldClass}
                            value={categoryQuery}
                            placeholder={copy.fields.categorySearch}
                            onChange={(event) => onCategoryQuery(event.target.value)}
                          />
                        </label>
                        <ul className="mt-2 max-h-64 space-y-1 overflow-auto">
                          {visible.map((category) => (
                            <li key={category.categoryKey} className={category.parentCategoryKey ? "pl-4" : undefined}>
                              <label className="flex items-start gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={scope?.selectedKeys.includes(category.categoryKey) === true}
                                  onChange={() => onToggleCategory(source.id, category.categoryKey)}
                                />
                                <span>{category.displayName}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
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
          <label className="block text-sm">
            <span className="mb-1 block text-white/70">{intelligence.name}</span>
            <input className={fieldClass} value={draft.name} onChange={(event) => onName(event.target.value)} />
          </label>
          <div className="rounded-[24px] border border-white/10 p-4 text-sm">
            <h3 className="font-medium">{intelligence.summary}</h3>
            <p className="mt-3">
              {intelligence.industry}: {industryLabel(draft.industryId, draft.industryId)}
            </p>
            <p className="mt-1">
              {intelligence.capability}: {draft.classified ? capabilityCopy.name : intelligence.unclassified}
            </p>
            <ul className="mt-3 space-y-2">
              {selectedSources.map((source) => {
                const scope = draft.scopes[source.id];
                const names =
                  scope?.mode === "whole_catalog"
                    ? copy.fields.wholeCatalog
                    : (scope?.categories ?? [])
                        .filter((category) => scope?.selectedKeys.includes(category.categoryKey))
                        .map((category) => category.displayName)
                        .join(", ");
                return (
                  <li key={source.id}>
                    <p className="font-medium">{source.displayName}</p>
                    <p className="text-white/55">{source.canonicalWebsite}</p>
                    <p className="text-white/75">
                      {source.requiredCustomerAcquisitionInteraction.id === "autonomous"
                        ? intelligence.automatic
                        : intelligence.companionAnalysis}
                    </p>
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

      <div className="flex flex-wrap gap-2">
        {stepIndex > 0 ? (
          <button type="button" className={secondaryClass} onClick={onBack}>
            {intelligence.back}
          </button>
        ) : null}
        {step !== "review" ? (
          <button type="button" className={primaryClass} onClick={onContinue}>
            {intelligence.continue}
          </button>
        ) : (
          <button type="button" className={primaryClass} disabled={saving || !draft.name.trim()} onClick={onActivate}>
            {saving ? copy.actions.saving : draft.id ? intelligence.save : intelligence.activate}
          </button>
        )}
      </div>
    </section>
  );
}
