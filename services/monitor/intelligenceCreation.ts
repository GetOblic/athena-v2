/**
 * Server-side acceptance of guided Market Intelligence monitors.
 * New Bestseller Intelligence monitors receive the internal execution default.
 * Existing criteria and objectives are copied through unchanged.
 * This module does not score results and does not import the private score contract.
 */

import { configurationAcquisitionMode } from "@/services/monitor/monitorAcquisition";
import { parseMonitorConfiguration } from "@/services/monitor/monitorConfig";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { getMonitorSource } from "@/services/monitor/monitorSources";
import type { MonitorConfiguration, MonitorCriterion } from "@/services/monitor/monitorTypes";
import {
  assertExecutableCapability,
  type PublicIntelligenceCapability,
} from "@/services/monitor/intelligenceCapabilities";
import { isHistoricalBestsellerCriterion } from "@/services/monitor/intelligenceCompatibility";
import {
  getIntelligenceSource,
  selectIntelligenceSource,
} from "@/services/monitor/intelligenceNetwork";

/** Backward-compatible execution default until the scoring gate. Customers do not send this value. */
export const BESTSELLER_EXECUTION_DEFAULT_MINIMUM = 4;

const FORBIDDEN_KEYS = new Set([
  "code",
  "script",
  "scraper",
  "executable",
  "program",
  "eval",
  "html",
  "rawHtml",
  "imageBinary",
  "imageBytes",
  "criterion",
  "objective",
  "minimum",
]);

const GUIDED_KEYS = new Set(["version", "name", "industryId", "capabilityId", "sources"]);
const PRESERVED_KEYS = new Set(["version", "name", "sources"]);

function invalid(message: string): never {
  throw new MonitorOperationError("INVALID_CONFIGURATION", message);
}

export function isCustomerGuidedConfiguration(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if ("criterion" in record && !("capabilityId" in record) && !("industryId" in record)) {
    return false;
  }
  return true;
}

function rejectGuidedClientControls(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) rejectGuidedClientControls(item);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      invalid("Analytical criteria are resolved by Athena.");
    }
    rejectGuidedClientControls(child);
  }
}

function assertGuidedKeys(record: Record<string, unknown>, capabilitySelected: boolean): void {
  const allowed = capabilitySelected ? GUIDED_KEYS : PRESERVED_KEYS;
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) invalid(`Unsupported configuration field ${key}.`);
  }
}

function defaultCriterion(): MonitorCriterion {
  return {
    id: "distinctColorPatternCount",
    operator: "gte",
    minimum: BESTSELLER_EXECUTION_DEFAULT_MINIMUM,
  };
}

function restoreStoredAnalysis(
  parsed: MonitorConfiguration,
  existing: MonitorConfiguration,
): MonitorConfiguration {
  return {
    ...parsed,
    objective: existing.objective,
    criterion: {
      id: existing.criterion.id,
      operator: existing.criterion.operator,
      minimum: existing.criterion.minimum,
    },
  };
}

function assertCompatibleSources(
  record: Record<string, unknown>,
  capability: PublicIntelligenceCapability,
  industryId: string,
): void {
  if (!Array.isArray(record.sources) || record.sources.length === 0) {
    invalid("Monitor configuration requires one or more sources.");
  }
  const modes = new Set<string>();
  for (const source of record.sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      invalid("Source configuration is required.");
    }
    const entry = source as Record<string, unknown>;
    if (typeof entry.sourceId !== "string" || !getIntelligenceSource(entry.sourceId)) {
      throw new MonitorOperationError(
        "UNSUPPORTED_SOURCE",
        "This intelligence source is not available.",
      );
    }
    selectIntelligenceSource({
      industryId,
      capabilityId: capability.id,
      sourceId: entry.sourceId,
    });
    const registered = getMonitorSource(entry.sourceId);
    if (registered) modes.add(registered.acquisitionMode);
    const selection = entry.selection;
    const wholeCatalog =
      !!selection &&
      typeof selection === "object" &&
      !Array.isArray(selection) &&
      (selection as { mode?: unknown }).mode === "whole_catalog";
    if (registered?.acquisitionMode === "BROWSER_COMPANION" && wholeCatalog) {
      throw new MonitorOperationError(
        "BROWSER_SCOPE_REQUIRED",
        "Browser-assisted analysis requires selected categories.",
      );
    }
  }
  if (modes.size > 1) {
    throw new MonitorOperationError(
      "MIXED_ACQUISITION",
      "Automatic analysis and browser-assisted analysis cannot be combined in one monitor.",
    );
  }
}

function assertPreservedSources(record: Record<string, unknown>): void {
  if (!Array.isArray(record.sources) || record.sources.length === 0) {
    invalid("Monitor configuration requires one or more sources.");
  }
  const modes = new Set<string>();
  for (const source of record.sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      invalid("Source configuration is required.");
    }
    const sourceId = (source as { sourceId?: unknown }).sourceId;
    if (typeof sourceId !== "string" || !getIntelligenceSource(sourceId)) {
      throw new MonitorOperationError(
        "UNSUPPORTED_SOURCE",
        "This intelligence source is not available.",
      );
    }
    const registered = getMonitorSource(sourceId);
    if (registered) modes.add(registered.acquisitionMode);
  }
  if (modes.size > 1) {
    throw new MonitorOperationError(
      "MIXED_ACQUISITION",
      "Automatic analysis and browser-assisted analysis cannot be combined in one monitor.",
    );
  }
}

export function resolveCustomerMonitorConfiguration(input: {
  configuration: unknown;
  existing: MonitorConfiguration | null;
}): MonitorConfiguration {
  if (!isCustomerGuidedConfiguration(input.configuration)) {
    return parseMonitorConfiguration(input.configuration);
  }
  if (!input.configuration || typeof input.configuration !== "object" || Array.isArray(input.configuration)) {
    invalid("Monitor configuration is required.");
  }
  const record = input.configuration as Record<string, unknown>;
  rejectGuidedClientControls(record);
  const capabilitySelected = typeof record.capabilityId === "string";
  assertGuidedKeys(record, capabilitySelected);

  if (!capabilitySelected) {
    if (!input.existing) invalid("An intelligence capability is required.");
    assertPreservedSources(record);
    const parsed = parseMonitorConfiguration({
      version: record.version,
      name: record.name,
      objective: input.existing.objective,
      sources: record.sources,
      criterion: isHistoricalBestsellerCriterion(input.existing.criterion)
        ? input.existing.criterion
        : defaultCriterion(),
    });
    if (configurationAcquisitionMode(parsed) === "MIXED") {
      throw new MonitorOperationError(
        "MIXED_ACQUISITION",
        "Automatic analysis and browser-assisted analysis cannot be combined in one monitor.",
      );
    }
    return restoreStoredAnalysis(parsed, input.existing);
  }

  if (typeof record.industryId !== "string") invalid("An intelligence industry is required.");
  const capability = assertExecutableCapability(record.capabilityId as string);
  assertCompatibleSources(record, capability, record.industryId);
  const existingCriterion =
    input.existing && isHistoricalBestsellerCriterion(input.existing.criterion)
      ? input.existing.criterion
      : null;
  const parsed = parseMonitorConfiguration({
    version: record.version,
    name: record.name,
    objective: input.existing?.objective ?? capability.description,
    sources: record.sources,
    criterion: existingCriterion ?? defaultCriterion(),
  });
  if (configurationAcquisitionMode(parsed) === "MIXED") {
    throw new MonitorOperationError(
      "MIXED_ACQUISITION",
      "Automatic analysis and browser-assisted analysis cannot be combined in one monitor.",
    );
  }
  return input.existing ? restoreStoredAnalysis(parsed, input.existing) : parsed;
}
