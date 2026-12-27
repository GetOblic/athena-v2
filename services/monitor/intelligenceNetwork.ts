/**
 * Customer-facing intelligence source catalog.
 * Identity, domain, and acquisition mode come from the authoritative Monitor source registry.
 * This module does not register retailer URLs or private analytical configuration.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import {
  getMonitorSource,
  MONITOR_SOURCES,
  type MonitorAcquisitionMode,
} from "@/services/monitor/monitorSources";
import { normalizeSupportedWebsite } from "@/services/monitor/monitorWebsiteIdentity";
import {
  assertExecutableCapability,
  getIntelligenceCapability,
  listExecutableCapabilities,
  type PublicIntelligenceCapability,
} from "@/services/monitor/intelligenceCapabilities";
import {
  FASHION_AND_APPAREL_INDUSTRY_ID,
  getIntelligenceIndustry,
  listIntelligenceIndustries,
  type IntelligenceIndustry,
} from "@/services/monitor/intelligenceIndustries";

export const MARKET_INTELLIGENCE_POSITIONING =
  "Proprietary competitive intelligence that transforms market activity into actionable business opportunities.";

export const INTELLIGENCE_CREATION_STEPS = ["industry", "capability", "source", "category"] as const;

export type CustomerAcquisitionInteraction = {
  id: "autonomous" | "browser_companion";
  customerActionRequired: boolean;
  label: string;
};

export type PublicIntelligenceSource = {
  id: string;
  displayName: string;
  industryId: string;
  industryName: string;
  canonicalWebsite: string;
  supportedCapabilityIds: readonly string[];
  availability: "available";
  requiredCustomerAcquisitionInteraction: CustomerAcquisitionInteraction;
};

export type IntelligenceSourceRequest = {
  kind: "request_new_intelligence_source";
  acceptsArbitraryWebsiteMonitoring: false;
};

export type IntelligenceCategorySelection = {
  modes: readonly ["whole_catalog", "categories"];
  requiresSupportedSource: true;
  usesDiscoveredCategories: true;
};

function interactionFor(mode: MonitorAcquisitionMode): CustomerAcquisitionInteraction {
  if (mode === "SERVER") {
    return {
      id: "autonomous",
      customerActionRequired: false,
      label: "Athena acquires this source directly.",
    };
  }
  return {
    id: "browser_companion",
    customerActionRequired: true,
    label: "Collect this source in your signed-in browser.",
  };
}

function supportedCapabilityIds(sourceId: string): readonly string[] {
  return listExecutableCapabilities()
    .filter((capability) => capability.compatibleSourceIds.includes(sourceId))
    .map((capability) => capability.id);
}

const SOURCE_INDUSTRY_IDS = new Map<string, string>([
  ["toscane", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["armand-thiery", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["pamela-scott", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["carraig-donn", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["mcelhinneys", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["iclothing", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["dunnes-stores", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["marks-and-spencer", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["breal", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["bonobo", FASHION_AND_APPAREL_INDUSTRY_ID],
  ["cache-cache", FASHION_AND_APPAREL_INDUSTRY_ID],
]);

function assertIndustryCoverage(): void {
  for (const source of MONITOR_SOURCES) {
    const industryId = SOURCE_INDUSTRY_IDS.get(source.id);
    if (!industryId || !getIntelligenceIndustry(industryId)) {
      throw new Error(`Authoritative source ${source.id} has no intelligence industry.`);
    }
  }
  for (const sourceId of SOURCE_INDUSTRY_IDS.keys()) {
    if (!getMonitorSource(sourceId)) {
      throw new Error(`Intelligence industry references unregistered source ${sourceId}.`);
    }
  }
}

assertIndustryCoverage();

function toPublicSource(sourceId: string): PublicIntelligenceSource | null {
  const source = getMonitorSource(sourceId);
  const industry = getIntelligenceIndustry(SOURCE_INDUSTRY_IDS.get(sourceId) ?? "");
  if (!source || !industry) return null;
  const identity = normalizeSupportedWebsite(`https://${source.registrableDomain}/`);
  if (identity.registeredSourceId !== source.id) return null;
  return {
    id: source.id,
    displayName: source.displayName,
    industryId: industry.id,
    industryName: industry.displayName,
    canonicalWebsite: identity.canonicalUrl,
    supportedCapabilityIds: supportedCapabilityIds(source.id),
    availability: "available",
    requiredCustomerAcquisitionInteraction: interactionFor(source.acquisitionMode),
  };
}

export function listIntelligenceSources(): readonly PublicIntelligenceSource[] {
  const sources = MONITOR_SOURCES.flatMap((source) => {
    const listed = toPublicSource(source.id);
    return listed ? [listed] : [];
  });
  if (sources.length !== MONITOR_SOURCES.length) {
    throw new Error("Intelligence catalog dropped a source from the authoritative registry.");
  }
  return sources;
}

export function getIntelligenceSource(sourceId: string): PublicIntelligenceSource | null {
  return toPublicSource(sourceId);
}

export function resolveIntelligenceSourceByWebsite(rawUrl: string): PublicIntelligenceSource {
  let registeredSourceId: string;
  try {
    registeredSourceId = normalizeSupportedWebsite(rawUrl).registeredSourceId;
  } catch (error) {
    if (error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SOURCE") {
      throw new MonitorOperationError(
        "UNSUPPORTED_SOURCE",
        "This website is not a supported intelligence source.",
      );
    }
    throw error;
  }
  const source = getIntelligenceSource(registeredSourceId);
  if (!source) {
    throw new MonitorOperationError(
      "UNSUPPORTED_SOURCE",
      "This website is not a supported intelligence source.",
    );
  }
  return source;
}

export function selectIntelligenceSource(input: {
  industryId: string;
  capabilityId: string;
  sourceId: string;
}): {
  industry: IntelligenceIndustry;
  capability: PublicIntelligenceCapability;
  source: PublicIntelligenceSource;
} {
  const industry = getIntelligenceIndustry(input.industryId);
  if (!industry) {
    throw new MonitorOperationError("INVALID_CONFIGURATION", "Unknown intelligence industry.");
  }
  const capability = assertExecutableCapability(input.capabilityId);
  if (!capability.industryIds.includes(industry.id)) {
    throw new MonitorOperationError(
      "INVALID_CONFIGURATION",
      "This capability is not available for the selected industry.",
    );
  }
  const source = getIntelligenceSource(input.sourceId);
  if (!source) {
    throw new MonitorOperationError("UNSUPPORTED_SOURCE", "This intelligence source is not supported.");
  }
  if (source.industryId !== industry.id || !source.supportedCapabilityIds.includes(capability.id)) {
    throw new MonitorOperationError(
      "INVALID_CONFIGURATION",
      "This source does not support the selected intelligence capability.",
    );
  }
  if (!capability.compatibleSourceIds.includes(source.id)) {
    throw new MonitorOperationError(
      "INVALID_CONFIGURATION",
      "This source does not support the selected intelligence capability.",
    );
  }
  return { industry, capability, source };
}

export function intelligenceSourceRequest(): IntelligenceSourceRequest {
  return {
    kind: "request_new_intelligence_source",
    acceptsArbitraryWebsiteMonitoring: false,
  };
}

export function intelligenceCategorySelection(): IntelligenceCategorySelection {
  return {
    modes: ["whole_catalog", "categories"],
    requiresSupportedSource: true,
    usesDiscoveredCategories: true,
  };
}

export function marketIntelligenceWorkspaceContract() {
  return {
    navigationKey: "monitor" as const,
    workspaceName: "Market Intelligence" as const,
    positioning: MARKET_INTELLIGENCE_POSITIONING,
    creationSteps: INTELLIGENCE_CREATION_STEPS,
    industries: listIntelligenceIndustries(),
    capabilities: listExecutableCapabilities(),
    sources: listIntelligenceSources(),
    categorySelection: intelligenceCategorySelection(),
    sourceRequest: intelligenceSourceRequest(),
    existingConfigurations: {
      readableWithoutMigration: true,
      historicalCriteriaRewritten: false,
      historicalResultsRescored: false,
    },
  };
}

export function executableCapabilitiesForSource(sourceId: string): readonly PublicIntelligenceCapability[] {
  const source = getMonitorSource(sourceId);
  if (!source) return [];
  return listExecutableCapabilities().filter((capability) =>
    capability.compatibleSourceIds.includes(source.id),
  );
}

export function capabilitySupportsSource(capabilityId: string, sourceId: string): boolean {
  const capability = getIntelligenceCapability(capabilityId);
  return (
    capability?.availability === "available" && capability.compatibleSourceIds.includes(sourceId) === true
  );
}

/** Customer catalog for the guided workspace. Omits private scoring configuration. */
export function customerIntelligenceCatalog() {
  return {
    industries: listIntelligenceIndustries().map((industry) => ({
      id: industry.id,
      displayName: industry.displayName,
    })),
    capabilities: listExecutableCapabilities().map((capability) => ({
      id: capability.id,
      displayName: capability.displayName,
      description: capability.description,
      industryIds: [...capability.industryIds],
      compatibleSourceIds: [...capability.compatibleSourceIds],
      availability: capability.availability,
    })),
    sources: listIntelligenceSources().map((source) => ({
      id: source.id,
      displayName: source.displayName,
      industryId: source.industryId,
      industryName: source.industryName,
      canonicalWebsite: source.canonicalWebsite,
      supportedCapabilityIds: [...source.supportedCapabilityIds],
      availability: source.availability,
      requiredCustomerAcquisitionInteraction: {
        id: source.requiredCustomerAcquisitionInteraction.id,
        customerActionRequired: source.requiredCustomerAcquisitionInteraction.customerActionRequired,
      },
    })),
    sourceRequest: {
      ...intelligenceSourceRequest(),
      submissionAvailable: false as const,
    },
  };
}

listIntelligenceSources();
