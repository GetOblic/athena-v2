/**
 * Known Monitor sources.
 * Toscane and Armand Thiery are server-side Solusquare sources.
 * Pamela Scott, Carraig Donn, McElhinneys, and iClothing are server-side Shopify sources. Collection ids are resolved when acquired.
 * Dunnes Stores is a server-side VTEX source. Category identity is confirmed from facets when acquired.
 * Marks & Spencer is a server-side SSR source. Listing and parent PDP pages stay on the storefront origin.
 * Armand Thiery and Pamela Scott weekly acquisition stay off until the worker allowlist names them.
 * Carraig Donn, McElhinneys, iClothing, and Dunnes Stores are registered locally. Weekly acquisition stays off.
 * SFRA brands stay registered so saved configuration can name them,
 * and execution marks them blocked without a network request.
 * Category shapes follow the Gate 2 prototype classifiers.
 */

import { mandsSsrCategoryPath, mandsSsrConfigFor } from "@/services/monitor/mandsSsrConfig";
import { shopifyConfigFor } from "@/services/monitor/shopifyConfig";
import { vtexCategoryPath, vtexConfigFor } from "@/services/monitor/vtexConfig";

export const MONITOR_PRODUCTION_ACCESS = ["feasible", "blocked"] as const;

export type MonitorProductionAccess = (typeof MONITOR_PRODUCTION_ACCESS)[number];

export type MonitorSourceAdapter = "solusquare" | "sfra" | "shopify" | "vtex" | "mands-ssr";

export const MONITOR_ACQUISITION_MODES = ["SERVER", "BROWSER_COMPANION"] as const;

export type MonitorAcquisitionMode = (typeof MONITOR_ACQUISITION_MODES)[number];

export type MonitorSourceDefinition = {
  id: string;
  displayName: string;
  registrableDomain: string;
  adapter: MonitorSourceAdapter;
  productionAccess: MonitorProductionAccess;
  blockedReason: "PRODUCTION_ACCESS_BLOCKED" | null;
  /** Server workers collect SERVER sources. The companion collects BROWSER_COMPANION sources. */
  acquisitionMode: MonitorAcquisitionMode;
  /**
   * Trusted decoded response allowance for this registered source.
   * Absent means the global Monitor default. Customer configuration cannot set this.
   */
  maxResponseBytes?: number;
};

export const MONITOR_SOURCES: readonly MonitorSourceDefinition[] = [
  {
    id: "toscane",
    displayName: "Toscane",
    registrableDomain: "toscane-boutique.fr",
    adapter: "solusquare",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "armand-thiery",
    displayName: "Armand Thiery",
    registrableDomain: "armandthiery.fr",
    adapter: "solusquare",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "pamela-scott",
    displayName: "Pamela Scott",
    registrableDomain: "pamelascott.com",
    adapter: "shopify",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "carraig-donn",
    displayName: "Carraig Donn",
    registrableDomain: "carraigdonn.com",
    adapter: "shopify",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "mcelhinneys",
    displayName: "McElhinneys",
    registrableDomain: "mcelhinneys.com",
    adapter: "shopify",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "iclothing",
    displayName: "iClothing",
    registrableDomain: "iclothing.com",
    adapter: "shopify",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "dunnes-stores",
    displayName: "Dunnes Stores",
    registrableDomain: "dunnesstores.com",
    adapter: "vtex",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
  },
  {
    id: "marks-and-spencer",
    displayName: "Marks & Spencer",
    registrableDomain: "marksandspencer.com",
    adapter: "mands-ssr",
    productionAccess: "feasible",
    blockedReason: null,
    acquisitionMode: "SERVER",
    maxResponseBytes: 3_000_000,
  },
  {
    id: "breal",
    displayName: "Bréal",
    registrableDomain: "breal.net",
    adapter: "sfra",
    productionAccess: "blocked",
    blockedReason: "PRODUCTION_ACCESS_BLOCKED",
    acquisitionMode: "BROWSER_COMPANION",
  },
  {
    id: "bonobo",
    displayName: "Bonobo",
    registrableDomain: "bonoboplanet.com",
    adapter: "sfra",
    productionAccess: "blocked",
    blockedReason: "PRODUCTION_ACCESS_BLOCKED",
    acquisitionMode: "BROWSER_COMPANION",
  },
  {
    id: "cache-cache",
    displayName: "Cache Cache",
    registrableDomain: "cache-cache.fr",
    adapter: "sfra",
    productionAccess: "blocked",
    blockedReason: "PRODUCTION_ACCESS_BLOCKED",
    acquisitionMode: "BROWSER_COMPANION",
  },
];

const BY_ID = new Map(MONITOR_SOURCES.map((source) => [source.id, source]));

const SFRA_PRODUCT = /-\d{12,}\.html$/i;
const SFRA_CATEGORY = /-(?:sc|c|tp)_[0-9a-z]+$/i;
const SOLUSQUARE_PRODUCT = /-p-\d+-coul-\d+\.htm$/i;
const SOLUSQUARE_CATEGORY = /-c-\d+\.htm$/i;
const SOLUSQUARE_COLOR_LISTING = /-cl-\d+\.htm$/i;
const SOLUSQUARE_PAGE = /-page-\d+\.htm$/i;

const HARD_DENY = [
  /\/on\/demandware\.store\//i,
  /product-variation/i,
  /[?&]dwvar_/i,
  /[?&]q=/i,
  /[?&]pid=/i,
  /[?&]cgid=/i,
  /[?&]pmin=/i,
  /[?&]pmax=/i,
  /[?&]prefn\d*=/i,
  /[?&]prefv\d*=/i,
  /[?&]variantid=/i,
  /\/e_commerce\/xml\//i,
  /\+/,
];

export function getMonitorSource(sourceId: string): MonitorSourceDefinition | null {
  return BY_ID.get(sourceId) ?? null;
}

export function hostMatchesRegistrableDomain(
  hostname: string,
  registrableDomain: string,
): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === registrableDomain || host.endsWith(`.${registrableDomain}`);
}

export function isHardDeniedMonitorUrl(rawUrl: string): boolean {
  return HARD_DENY.some((pattern) => pattern.test(rawUrl));
}

export function isMonitorCategoryUrl(sourceId: string, rawUrl: string): boolean {
  const source = getMonitorSource(sourceId);
  if (!source) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (!hostMatchesRegistrableDomain(parsed.hostname, source.registrableDomain)) {
    return false;
  }
  if (isHardDeniedMonitorUrl(rawUrl)) return false;
  const path = decodeURIComponent(parsed.pathname);
  if (source.adapter === "sfra") {
    return SFRA_CATEGORY.test(path) && !SFRA_PRODUCT.test(path);
  }
  if (source.adapter === "shopify") {
    const config = shopifyConfigFor(source.id);
    if (!config || parsed.search || parsed.hash) return false;
    const handle = path.replace(/\/+$/, "").match(/^\/collections\/([a-z0-9]+(?:-[a-z0-9]+)*)$/)?.[1] ?? null;
    return Boolean(handle && config.collectionHandles.includes(handle));
  }
  if (source.adapter === "vtex") {
    const config = vtexConfigFor(source.id);
    if (!config || parsed.search || parsed.hash) return false;
    return vtexCategoryPath(rawUrl, config) != null;
  }
  if (source.adapter === "mands-ssr") {
    const config = mandsSsrConfigFor(source.id);
    if (!config || parsed.search || parsed.hash) return false;
    return mandsSsrCategoryPath(rawUrl, config) != null;
  }
  return (
    SOLUSQUARE_CATEGORY.test(path) &&
    !SOLUSQUARE_COLOR_LISTING.test(path) &&
    !SOLUSQUARE_PAGE.test(path) &&
    !SOLUSQUARE_PRODUCT.test(path)
  );
}

export function isMonitorWebsiteUrl(sourceId: string, rawUrl: string): boolean {
  const source = getMonitorSource(sourceId);
  if (!source) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (!hostMatchesRegistrableDomain(parsed.hostname, source.registrableDomain)) {
    return false;
  }
  return !isHardDeniedMonitorUrl(rawUrl);
}
