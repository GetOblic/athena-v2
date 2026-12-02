/**
 * Browser-safe copy of the local prototype's public SFRA page rules.
 * Production access classification stays in services/monitor/monitorSources.ts.
 */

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

export const SFRA_PRODUCT_PATH = /-\d{12,}\.html$/i;
export const SFRA_CATEGORY_PATH = /-(?:sc|c|tp)_[0-9a-z]+$/i;

export type SfraEntryKind = "home" | "category" | "product";

export function isHardDeniedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search}`;
    return HARD_DENY.some((pattern) => pattern.test(path));
  } catch {
    return true;
  }
}

export function classifySfraEntryUrl(rawUrl: string): SfraEntryKind {
  const path = new URL(rawUrl).pathname;
  if (SFRA_PRODUCT_PATH.test(path)) return "product";
  if (SFRA_CATEGORY_PATH.test(path)) return "category";
  return "home";
}

export function isBonoboHostname(hostname: string): boolean {
  return hostname.toLowerCase().replace(/^www\./, "") === "bonoboplanet.com";
}

/** Same tracking-parameter cleanup as the prototype page canonicalizer. */
export function canonicalPublicUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = "";
    parsed.username = "";
    parsed.password = "";
    const dropKeys: string[] = [];
    parsed.searchParams.forEach((_value, key) => {
      if (/^(utm_|fbclid|gclid|mc_|session|sid|ref)$/i.test(key) || key.toLowerCase().startsWith("utm_")) {
        dropKeys.push(key);
      }
    });
    for (const key of dropKeys) parsed.searchParams.delete(key);
    let href = parsed.toString();
    if (parsed.pathname !== "/" && href.endsWith("/")) href = href.slice(0, -1);
    return href;
  } catch {
    return null;
  }
}
