/**
 * Retailer identity for the shared SFRA companion.
 * Parsing, color counting, and family identity stay in the SFRA parser.
 */
export type SfraRetailerConfig = {
  id: "bonoboplanet.com" | "breal.net" | "cache-cache.fr";
  label: string;
  exportFilename: string;
};

const RETAILERS: readonly SfraRetailerConfig[] = [
  {
    id: "bonoboplanet.com",
    label: "Bonobo",
    exportFilename: "bonobo-product-families.json",
  },
  {
    id: "breal.net",
    label: "Bréal",
    exportFilename: "breal-product-families.json",
  },
  {
    id: "cache-cache.fr",
    label: "Cache Cache",
    exportFilename: "cache-cache-product-families.json",
  },
];

export function detectSfraRetailer(hostname: string): SfraRetailerConfig | null {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return RETAILERS.find((retailer) => retailer.id === host) ?? null;
}

export function supportedRetailerLabelList(): string {
  return "Bonobo, Bréal, or Cache Cache";
}
