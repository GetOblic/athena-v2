/**
 * Server-authoritative intelligence capability registry.
 * Customer listing returns available capabilities only.
 * Compatible sources are identifiers in the authoritative Monitor source registry.
 * This module does not define private analytical configuration.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { getMonitorSource, MONITOR_SOURCES } from "@/services/monitor/monitorSources";
import {
  FASHION_AND_APPAREL_INDUSTRY_ID,
  getIntelligenceIndustry,
} from "@/services/monitor/intelligenceIndustries";

export const BESTSELLER_INTELLIGENCE_ID = "BESTSELLER_INTELLIGENCE";

export const BESTSELLER_SCORE_TYPE = "BESTSELLER_SCORE";

export const BESTSELLER_METHODOLOGY_VERSION = 1;

export const BESTSELLER_INTELLIGENCE_DESCRIPTION =
  "Identify commercially interesting products using observed product ranges, prices, availability and retailer popularity positioning, where reliable information is available.";

export const FUTURE_INTELLIGENCE_CAPABILITIES = [
  { id: "EMERGING_TREND_INTELLIGENCE", displayName: "Emerging Trend Intelligence" },
  { id: "PRICING_INTELLIGENCE", displayName: "Pricing Intelligence" },
  { id: "ASSORTMENT_INTELLIGENCE", displayName: "Assortment Intelligence" },
  { id: "MARKET_GAP_INTELLIGENCE", displayName: "Market Gap Intelligence" },
  { id: "PRODUCT_LIFECYCLE_INTELLIGENCE", displayName: "Product Lifecycle Intelligence" },
] as const;

const BESTSELLER_SOURCE_IDS = new Set([
  "toscane",
  "armand-thiery",
  "pamela-scott",
  "carraig-donn",
  "mcelhinneys",
  "iclothing",
  "dunnes-stores",
  "marks-and-spencer",
  "bonobo",
  "breal",
  "cache-cache",
]);

export type IntelligenceCapabilityAvailability = "available" | "unavailable";

export type IntelligenceCapabilityRecord = {
  id: string;
  displayName: string;
  description: string | null;
  industryIds: readonly string[];
  compatibleSourceIds: readonly string[];
  scoreType: typeof BESTSELLER_SCORE_TYPE | null;
  methodologyVersion: number | null;
  availability: IntelligenceCapabilityAvailability;
};

export type PublicIntelligenceCapability = {
  id: string;
  displayName: string;
  description: string;
  industryIds: readonly string[];
  compatibleSourceIds: readonly string[];
  scoreType: typeof BESTSELLER_SCORE_TYPE;
  methodologyVersion: number;
  availability: "available";
};

function bestsellerSourceIds(): readonly string[] {
  const sourceIds = MONITOR_SOURCES.map((source) => source.id).filter((id) =>
    BESTSELLER_SOURCE_IDS.has(id),
  );
  if (sourceIds.length !== BESTSELLER_SOURCE_IDS.size) {
    throw new Error("Bestseller capability references a source outside the authoritative registry.");
  }
  return sourceIds;
}

function assertRegistryReferences(capability: IntelligenceCapabilityRecord): void {
  for (const industryId of capability.industryIds) {
    if (!getIntelligenceIndustry(industryId)) {
      throw new Error(`Capability ${capability.id} references unknown industry ${industryId}.`);
    }
  }
  for (const sourceId of capability.compatibleSourceIds) {
    if (!getMonitorSource(sourceId)) {
      throw new Error(`Capability ${capability.id} references unregistered source ${sourceId}.`);
    }
  }
}

function futureCapability(input: { id: string; displayName: string }): IntelligenceCapabilityRecord {
  return {
    id: input.id,
    displayName: input.displayName,
    description: null,
    industryIds: [FASHION_AND_APPAREL_INDUSTRY_ID],
    compatibleSourceIds: [],
    scoreType: null,
    methodologyVersion: null,
    availability: "unavailable",
  };
}

const CAPABILITIES: readonly IntelligenceCapabilityRecord[] = [
  {
    id: BESTSELLER_INTELLIGENCE_ID,
    displayName: "Bestseller Intelligence",
    description: BESTSELLER_INTELLIGENCE_DESCRIPTION,
    industryIds: [FASHION_AND_APPAREL_INDUSTRY_ID],
    compatibleSourceIds: bestsellerSourceIds(),
    scoreType: BESTSELLER_SCORE_TYPE,
    methodologyVersion: BESTSELLER_METHODOLOGY_VERSION,
    availability: "available",
  },
  ...FUTURE_INTELLIGENCE_CAPABILITIES.map((capability) => futureCapability(capability)),
];

for (const capability of CAPABILITIES) assertRegistryReferences(capability);

function copyCapability(capability: IntelligenceCapabilityRecord): IntelligenceCapabilityRecord {
  return {
    ...capability,
    industryIds: [...capability.industryIds],
    compatibleSourceIds: [...capability.compatibleSourceIds],
  };
}

function toPublicCapability(capability: IntelligenceCapabilityRecord): PublicIntelligenceCapability {
  if (
    capability.availability !== "available" ||
    capability.description == null ||
    capability.scoreType == null ||
    capability.methodologyVersion == null
  ) {
    throw new MonitorOperationError(
      "UNAVAILABLE_CAPABILITY",
      "This intelligence capability is not available.",
    );
  }
  return {
    id: capability.id,
    displayName: capability.displayName,
    description: capability.description,
    industryIds: [...capability.industryIds],
    compatibleSourceIds: [...capability.compatibleSourceIds],
    scoreType: capability.scoreType,
    methodologyVersion: capability.methodologyVersion,
    availability: "available",
  };
}

export function listIntelligenceCapabilityRegistry(): readonly IntelligenceCapabilityRecord[] {
  return CAPABILITIES.map((capability) => copyCapability(capability));
}

export function getIntelligenceCapability(capabilityId: string): IntelligenceCapabilityRecord | null {
  const capability = CAPABILITIES.find((item) => item.id === capabilityId) ?? null;
  return capability ? copyCapability(capability) : null;
}

export function listExecutableCapabilities(industryId?: string): readonly PublicIntelligenceCapability[] {
  return CAPABILITIES.filter((capability) => capability.availability === "available")
    .filter((capability) => industryId == null || capability.industryIds.includes(industryId))
    .map((capability) => toPublicCapability(capability));
}

export function assertExecutableCapability(capabilityId: string): PublicIntelligenceCapability {
  const capability = CAPABILITIES.find((item) => item.id === capabilityId) ?? null;
  if (!capability) {
    throw new MonitorOperationError("INVALID_CONFIGURATION", "Unknown intelligence capability.");
  }
  if (capability.availability !== "available") {
    throw new MonitorOperationError(
      "UNAVAILABLE_CAPABILITY",
      "This intelligence capability is not available.",
    );
  }
  return toPublicCapability(capability);
}
