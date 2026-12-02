import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";

import { MONITOR_LIMITS } from "../../limits";
import { canonicalPublicUrl, classifySfraEntryUrl, isHardDeniedUrl } from "../../publicPathPolicy";
import { detectSfraRetailer } from "./retailers";

const TITLE_CHALLENGE =
  /just a moment|access denied|accès refusé|acces refuse|pardon our interruption|verify you are human|vérifiez que vous êtes humain|are you a human/i;

const GIFT_LINK = /carte[\s-]*cadeaux?|e-?carte[\s-]*cadeau|gift[\s-]*cards?|giftcard|ch[eè]que[\s-]*cadeau|bon[\s-]*cadeau/i;

const RECO_HEADING =
  /vous aimerez|recommand|recently viewed|récemment consult|compl[eé]tez votre look|compl[eé]tez le look|produits similaires/i;

/**
 * Detect a denial or challenge. This does not solve, retry, or bypass it.
 * A bot-management script on an otherwise normal listing is not a challenge.
 */
export function accessBlockReason(status: number, html: string): string | null {
  if (status === 401 || status === 403 || status === 429 || status === 503) {
    return `The page returned HTTP ${status}. Collection stopped.`;
  }
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ");
  if (TITLE_CHALLENGE.test(title)) {
    return "This page is denying access or showing a challenge. Collection stopped.";
  }
  const interstitial = /cf-browser-verification|challenge-platform|g-recaptcha|hcaptcha/i.test(html.slice(0, 20000));
  const readable = /product-detail|color-attribute|-\d{12,}\.html/i.test(html);
  if (interstitial && !readable) {
    return "This page is denying access or showing a challenge. Collection stopped.";
  }
  return null;
}

export function isGiftCardLink(href: string, text: string, heading: string): boolean {
  let path = href;
  try {
    path = decodeURIComponent(new URL(href, "https://www.bonoboplanet.com").pathname);
  } catch {
    path = href;
  }
  return GIFT_LINK.test(path) || GIFT_LINK.test(text) || GIFT_LINK.test(heading);
}

function elementTokens(node: { attr: (name: string) => string | undefined }): string[] {
  const tokens: string[] = [];
  const className = node.attr("class");
  if (className) tokens.push(...className.toLowerCase().split(/\s+/).filter(Boolean));
  const id = node.attr("id");
  if (id) tokens.push(id.toLowerCase());
  const role = node.attr("role");
  if (role) tokens.push(`role:${role.toLowerCase()}`);
  return tokens;
}

function isNavigationToken(token: string): boolean {
  return (
    token === "role:navigation" ||
    token === "role:contentinfo" ||
    /^(header|footer|nav|navigation|navbar|breadcrumb|main-menu|mega-menu|megamenu|nav-menu|menu-container|main-nav|site-nav|menu)$/.test(
      token,
    )
  );
}

function isRecommendationToken(token: string): boolean {
  return /recommendation|einstein|cross-?sell|recently-?viewed|complete-the-look|you-may-also|similar-products|product-suggest/.test(
    token,
  );
}

function isBannerToken(token: string): boolean {
  return /banner/.test(token) && !/product-tile|product-grid|search-results/.test(token);
}

function isGridToken(token: string): boolean {
  return (
    token === "product-grid" ||
    token.startsWith("product-grid") ||
    token === "search-results" ||
    token === "search-result-items" ||
    token === "product-listing" ||
    token === "plp-grid" ||
    token === "products-grid"
  );
}

function isTileToken(token: string): boolean {
  return (
    token === "product-tile" ||
    token.startsWith("product-tile") ||
    token === "grid-tile" ||
    token === "product-item" ||
    token === "product-card" ||
    token === "product-grid__item"
  );
}

function tagName(node: { prop: (name: string) => unknown }): string {
  const tag = node.prop("tagName");
  return typeof tag === "string" ? tag.toLowerCase() : "";
}

function excludedByRegion(tags: readonly string[], tokens: readonly string[]): boolean {
  if (tags.some((tag) => tag === "header" || tag === "nav" || tag === "footer" || tag === "aside")) return true;
  return tokens.some((token) => isNavigationToken(token) || isRecommendationToken(token) || isBannerToken(token));
}

function excludedByHeading($: cheerio.CheerioAPI, element: AnyNode): boolean {
  let current = $(element);
  for (let depth = 0; depth < 15 && current.length; depth += 1) {
    const parent = current.parent();
    if (!parent.length) break;
    const parentTokens = elementTokens(parent);
    const parentIsGrid = parentTokens.some(isGridToken);
    const linkInListing = current.closest(".search-results").length > 0;
    const parentWrapsListing = !parent.is(".search-results") && parent.find(".search-results").length > 0 && linkInListing;
    if (!parentIsGrid && !parentWrapsListing) {
      const heading = parent.children("h1, h2, h3, h4").first().text().replace(/\s+/g, " ").trim();
      if (heading && (RECO_HEADING.test(heading) || GIFT_LINK.test(heading))) return true;
    }
    current = parent;
  }
  return false;
}

/**
 * Product links from the listing grid only.
 * Navigation, recommendation carousels, promotional banners, and gift cards stay out.
 */
export function collectCategoryGridLinks(html: string, pageUrl: string): string[] {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return [];
  }
  const retailer = detectSfraRetailer(page.hostname);
  if (page.protocol !== "https:" || !retailer) return [];

  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const links: string[] = [];
  $("a[href]").each((_, element) => {
    const anchor = $(element);
    const href = anchor.attr("href") ?? "";
    if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return;
    const tags: string[] = [];
    const tokens: string[] = [];
    let parent = anchor.parent();
    for (let depth = 0; depth < 40 && parent.length; depth += 1) {
      const tag = tagName(parent);
      if (tag) tags.push(tag);
      tokens.push(...elementTokens(parent));
      const next = parent.parent();
      if (!next.length) break;
      parent = next;
    }
    if (!tokens.some(isGridToken) || !tokens.some(isTileToken)) return;
    if (excludedByRegion(tags, tokens)) return;
    if (excludedByHeading($, element)) return;
    const text = [anchor.text(), anchor.attr("aria-label"), anchor.attr("title"), anchor.find("img").attr("alt")]
      .filter((value): value is string => Boolean(value))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (isGiftCardLink(href, text, "")) return;

    let absolute: URL;
    try {
      absolute = new URL(href, pageUrl);
    } catch {
      return;
    }
    if (absolute.protocol !== "https:" || detectSfraRetailer(absolute.hostname)?.id !== retailer.id) return;
    absolute.protocol = page.protocol;
    absolute.host = page.host;
    const raw = absolute.toString();
    if (isHardDeniedUrl(raw)) return;
    try {
      if (classifySfraEntryUrl(raw) !== "product") return;
    } catch {
      return;
    }
    const canonical = canonicalPublicUrl(raw);
    if (!canonical || seen.has(canonical)) return;
    seen.add(canonical);
    if (links.length >= MONITOR_LIMITS.maxProductUrls) return;
    links.push(canonical);
  });
  return links;
}
