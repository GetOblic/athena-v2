/**
 * Browser-assisted weekly capabilities for the shared SFRA retailers.
 * Toscane stays on the public weekly path. Cache Cache V2 stays off
 * until a page is actually read. One retailer's rule is not copied onto another.
 */

export type BrowserPopularitySupport = "supported" | "unsupported" | "unverified";

export type BrowserSfraCapability = {
  registeredSourceId: "bonobo" | "breal" | "cache-cache";
  /** False keeps the existing V1 companion path and writes no weekly V2 rows. */
  v2Enabled: boolean;
  assortmentBreadth: boolean;
  assortmentEvolution: boolean;
  variantAvailability: boolean;
  priceEvolution: boolean;
  popularity: BrowserPopularitySupport;
  /** Empty when the retailer has no validated category sales rule. */
  popularityRuleId: string | null;
};

const CAPABILITIES: readonly BrowserSfraCapability[] = [
  {
    registeredSourceId: "bonobo",
    v2Enabled: true,
    assortmentBreadth: true,
    assortmentEvolution: true,
    variantAvailability: true,
    priceEvolution: true,
    popularity: "unsupported",
    popularityRuleId: null,
  },
  {
    registeredSourceId: "breal",
    v2Enabled: true,
    assortmentBreadth: true,
    assortmentEvolution: true,
    variantAvailability: true,
    priceEvolution: true,
    popularity: "supported",
    popularityRuleId: "Meilleures_ventes",
  },
  {
    registeredSourceId: "cache-cache",
    v2Enabled: false,
    assortmentBreadth: false,
    assortmentEvolution: false,
    variantAvailability: false,
    priceEvolution: false,
    popularity: "unverified",
    popularityRuleId: null,
  },
];

export function browserSfraCapability(registeredSourceId: string): BrowserSfraCapability | null {
  return CAPABILITIES.find((item) => item.registeredSourceId === registeredSourceId) ?? null;
}

export function listBrowserSfraCapabilities(): readonly BrowserSfraCapability[] {
  return CAPABILITIES.map((item) => ({ ...item }));
}

/**
 * Public weekly rows use a null organization.
 * Private browser rows use the server-derived tenant.
 * Cache Cache and Toscane stay on the public read (no private weekly evidence).
 */
export function weeklyReadOrganization(registeredSourceId: string, organizationId: string): string | null {
  const capability = browserSfraCapability(registeredSourceId);
  if (!capability?.v2Enabled) return null;
  return organizationId;
}

export function popularityRuleForRetailerHost(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  if (host === "breal.net") return "Meilleures_ventes";
  return null;
}

export function browserPopularitySupport(registeredSourceId: string): BrowserPopularitySupport | "server" {
  return browserSfraCapability(registeredSourceId)?.popularity ?? "server";
}
