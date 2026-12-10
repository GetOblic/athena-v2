import * as cheerio from "cheerio";

import { jsonLdBrand, jsonLdPrice, jsonLdString, readJsonLd } from "../jsonLd";
import type { ExtractedFamily } from "../types";
import { cleanText, uniqueStrings } from "../text";

export type SfraColor = {
  id: string | null;
  name: string | null;
  sku: string | null;
  publicUrl: string | null;
};

export type SfraParse = {
  family: ExtractedFamily;
  colorLevelDataPid: string | null;
  colors: SfraColor[];
  suffixWidth: number | null;
};

const HOME_CRUMBS = new Set(["accueil", "home", "homepage"]);

export function familyIdFromColorSkus(
  colors: readonly { id: string; sku: string }[],
): { familyId: string; suffixWidth: number } | null {
  if (!colors.length) return null;
  for (const width of [4, 3, 5]) {
    const prefixes = new Set<string>();
    let valid = true;
    for (const color of colors) {
      if (!/^\d+$/.test(color.id) || !/^\d+$/.test(color.sku)) {
        valid = false;
        break;
      }
      const suffix = color.id.padStart(width, "0");
      if (suffix.length !== width || !color.sku.endsWith(suffix)) {
        valid = false;
        break;
      }
      const prefix = color.sku.slice(0, -width);
      if (prefix.length < 8) {
        valid = false;
        break;
      }
      prefixes.add(prefix);
    }
    if (valid && prefixes.size === 1) {
      return { familyId: [...prefixes][0] ?? "", suffixWidth: width };
    }
  }
  return null;
}

export function publicProductUrlFromImage(imageUrl: string, pageUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(imageUrl, pageUrl);
  } catch {
    return null;
  }
  const file = decodeURIComponent(parsed.pathname.split("/").pop() ?? "");
  const match = file.match(/^(.*)-vue\d+-(\d{8,})\.(?:jpe?g|png|webp)$/i);
  if (!match?.[1] || !match[2]) return null;
  return `${new URL(pageUrl).origin}/${match[1]}-${match[2]}.html`;
}

function imageFromStyle(style: string | undefined): string | null {
  if (!style) return null;
  const match = style.match(/url\((['"]?)(.*?)\1\)/i);
  return match?.[2]?.replace(/&amp;/g, "&") ?? null;
}

function skuFromFile(imageUrl: string, pageUrl: string): string | null {
  try {
    const file = decodeURIComponent(new URL(imageUrl, pageUrl).pathname.split("/").pop() ?? "");
    return file.match(/(\d{8,})\.(?:jpe?g|png|webp)$/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

function categoryFromCrumbs(names: string[], productName: string | null): string | null {
  const cleaned = names
    .map((name) => cleanText(name, 80))
    .filter((name): name is string => Boolean(name));
  const unique: string[] = [];
  for (const name of cleaned) {
    if (unique.at(-1)?.toLocaleLowerCase("fr") === name.toLocaleLowerCase("fr")) continue;
    unique.push(name);
  }
  const category = unique.filter((name) => {
    const key = name.toLocaleLowerCase("fr");
    if (HOME_CRUMBS.has(key)) return false;
    if (productName && key === productName.toLocaleLowerCase("fr")) return false;
    return true;
  });
  return category.length ? category.join(" > ") : null;
}

function lengthFromName(name: string | null): string[] {
  if (!name) return [];
  return uniqueStrings([...name.matchAll(/longueur[\s-]*(\d+)/gi)].map((match) => match[1] ?? null));
}

export function parseSfraProduct(html: string, pageUrl: string, observedAt: string): SfraParse {
  const $ = cheerio.load(html);
  const detail = $(".product-detail").first();
  const root = detail.length ? detail : $("html");
  const jsonLd = readJsonLd(html);
  const offer = jsonLdPrice(jsonLd.product);
  const productName =
    cleanText(jsonLdString(jsonLd.product?.name)) ??
    cleanText(root.find("h1").first().text()) ??
    cleanText($("h1").first().text());
  const brand =
    cleanText($("meta[property='product:brand']").attr("content")) ??
    cleanText(jsonLdBrand(jsonLd.product)) ??
    cleanText($("meta[property='og:site_name']").attr("content"));
  const canonicalHref = $("link[rel='canonical']").attr("href");
  let productUrl = pageUrl;
  if (canonicalHref) {
    try {
      productUrl = new URL(canonicalHref, pageUrl).toString();
    } catch {
      productUrl = pageUrl;
    }
  }
  const imageUrl =
    jsonLdString(jsonLd.product?.image) ??
    cleanText($("meta[property='og:image']").attr("content"), 2000);

  const colors: SfraColor[] = [];
  const seenColor = new Set<string>();
  root.find("button.color-attribute").each((_, element) => {
    const button = $(element);
    const swatch = button.find("[data-attr-value]").first();
    const id = cleanText(swatch.attr("data-attr-value") ?? button.attr("aria-describedby"), 40);
    const name = cleanText(
      swatch.attr("data-attr-display-value") ?? button.attr("title") ?? button.attr("aria-label"),
      80,
    );
    const image = imageFromStyle(swatch.attr("style"));
    const sku = image ? skuFromFile(image, pageUrl) : null;
    const key = (id ?? name ?? "").toLocaleLowerCase("fr");
    if (!key || seenColor.has(key)) return;
    seenColor.add(key);
    colors.push({
      id,
      name,
      sku,
      publicUrl: image ? publicProductUrlFromImage(image, pageUrl) : null,
    });
  });

  const sized: string[] = [];
  root.find("button.size-attribute").each((_, element) => {
    sized.push($(element).text());
  });

  const lengthFromAttributes: string[] = [];
  root.find(".attribute-container[data-attr]").each((_, element) => {
    const kind = ($(element).attr("data-attr") ?? "").toLowerCase();
    if (!/length|longueur|inseam/.test(kind)) return;
    $(element)
      .find("button")
      .each((__, button) => {
        lengthFromAttributes.push($(button).text());
      });
  });

  const identifiable = colors.filter(
    (color): color is SfraColor & { id: string; sku: string } => Boolean(color.id && color.sku),
  );
  const familyKey = familyIdFromColorSkus(identifiable);
  const colorOptions = colors.filter((color) => {
    if (color.name && /^longueur[\s-]*\d+$/i.test(color.name)) {
      lengthFromAttributes.push(color.name);
      return false;
    }
    return Boolean(color.name);
  });
  const lengthOptions = uniqueStrings([...lengthFromAttributes, ...lengthFromName(productName)]);
  const names = colorOptions.map((color) => color.name).filter((name): name is string => Boolean(name));
  const ids = colorOptions.map((color) => color.id);

  const domCrumbs: string[] = [];
  $(".breadcrumb a, [aria-label='breadcrumb'] a, .product-breadcrumb a").each((_, element) => {
    domCrumbs.push($(element).text());
  });
  const crumbSource = jsonLd.breadcrumbNames.length > 1 ? jsonLd.breadcrumbNames : domCrumbs;

  const family: ExtractedFamily = {
    sourceWebsite: new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, ""),
    brand,
    productFamilyId: familyKey?.familyId ?? null,
    productName,
    category: categoryFromCrumbs(crumbSource, productName),
    productUrl,
    imageUrl,
    price: offer.price,
    currency: offer.currency,
    colorPatternNames: names,
    colorPatternIds: ids,
    distinctVariationCount: names.length,
    sizeOptions: uniqueStrings(sized),
    lengthOptions: lengthOptions.length ? lengthOptions : null,
    observedAt,
  };

  return {
    family,
    colorLevelDataPid: cleanText(detail.attr("data-pid"), 40),
    colors,
    suffixWidth: familyKey?.suffixWidth ?? null,
  };
}

export type SfraVariantState = "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "CONFLICTING";

export type SfraSelectedVariant = {
  colorId: string | null;
  optionId: string;
  lengthId: string | null;
  state: SfraVariantState;
};

function classTokens(value: string | undefined): Set<string> {
  return new Set((value ?? "").toLowerCase().split(/\s+/).filter(Boolean));
}

function elementSelected(node: { attr: (name: string) => string | undefined }): boolean {
  const tokens = classTokens(node.attr("class"));
  if (tokens.has("selected") || tokens.has("is-selected")) return true;
  const checked = (node.attr("aria-checked") ?? "").toLowerCase();
  const pressed = (node.attr("aria-pressed") ?? "").toLowerCase();
  if (checked === "true" || pressed === "true") return true;
  return node.attr("disabled") != null;
}

/**
 * Size state comes only from explicit size-button classes.
 * A disabled color button is the selected color, not a stock reading.
 * JSON-LD offer availability is color-page grain and is ignored here.
 * A size button with no marker stays UNKNOWN. Existence is not availability.
 */
export function sfraSizeState(className: string | undefined): SfraVariantState {
  const tokens = classTokens(className);
  const selectable = tokens.has("selectable");
  const unselectable = tokens.has("unselectable");
  const crossed = tokens.has("crossed");
  if (selectable && unselectable) return "CONFLICTING";
  if (selectable && !unselectable) return "AVAILABLE";
  if (unselectable && crossed) return "UNAVAILABLE";
  return "UNKNOWN";
}

export function parseSfraSelectedColorVariants(html: string): SfraSelectedVariant[] {
  const $ = cheerio.load(html);
  const detail = $(".product-detail").first();
  const root = detail.length ? detail : $("html");
  const colorButtons = root.find("button.color-attribute").toArray();
  const selectedColors = colorButtons.filter((element) => elementSelected($(element)));
  const selected = selectedColors.length === 1 ? $(selectedColors[0]) : null;
  const swatch = selected?.find("[data-attr-value]").first();
  const colorId = selected ? cleanText(swatch?.attr("data-attr-value") ?? "", 40) : null;
  const colorResolved = selectedColors.length === 1 && Boolean(colorId);

  let lengthId: string | null = null;
  const lengthButtons = root
    .find("button.length-attribute[data-attr-value], .attribute-container[data-attr] button[data-attr-value]")
    .toArray()
    .filter((element) => {
      const container = $(element).closest(".attribute-container");
      const kind = (container.attr("data-attr") ?? $(element).attr("class") ?? "").toLowerCase();
      return /length|longueur|inseam/.test(kind) || $(element).is("button.length-attribute");
    });
  const selectedLengths = lengthButtons.filter((element) => elementSelected($(element)));
  if (selectedLengths.length === 1) {
    lengthId = cleanText($(selectedLengths[0]).attr("data-attr-value"), 40);
  }

  const variants: SfraSelectedVariant[] = [];
  const seen = new Set<string>();
  root.find("button.size-attribute[data-attr-value]").each((_, element) => {
    const button = $(element);
    const optionId = cleanText(button.attr("data-attr-value"), 40);
    if (!optionId || seen.has(optionId)) return;
    seen.add(optionId);
    const state = colorResolved ? sfraSizeState(button.attr("class")) : "UNKNOWN";
    variants.push({
      colorId: colorResolved ? colorId : null,
      optionId,
      lengthId,
      state,
    });
  });
  return variants;
}

export function bareListingInteger(text: string): number | null {
  const compact = text.replace(/\s+/g, "");
  if (!/^\d{1,6}$/.test(compact)) return null;
  const value = Number(compact);
  return Number.isSafeInteger(value) ? value : null;
}

export function sfraPagingMaxSize($: cheerio.CheerioAPI): number | null {
  const node = $(".paging-product-max-size").first();
  if (!node.length) return null;
  return bareListingInteger(node.text());
}

export function sfraPagingDynSize($: cheerio.CheerioAPI): number | null {
  const node = $(".paging-product-dyn-size").first();
  if (!node.length) return null;
  return bareListingInteger(node.text());
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isGridReference(value: string): boolean {
  return /Search-UpdateGrid/i.test(value) || /[?&](?:start|sz)=/i.test(value);
}

/**
 * Bonobo and Bréal store the UpdateGrid query in base64 on `a.more[data-url]`.
 * A plain URL is still accepted. The decoded value is page-size evidence, not a request.
 */
export function decodeSfraDataUrl(raw: string): string | null {
  const text = raw.replace(/&amp;/g, "&").trim();
  if (!text) return null;
  const percent = safeDecodeURIComponent(text);
  if (isGridReference(percent)) return percent;
  const compact = text.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/_=-]+$/.test(compact) || compact.length < 16) return null;
  try {
    const normalized = compact.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    const decoded = atob(padded);
    if (!decoded || decoded.includes("\u0000") || !isGridReference(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

/** Decoded grid metadata. The UpdateGrid path is evidence, not a navigation target. */
export function sfraMoreGridEvidence(
  $: cheerio.CheerioAPI,
  pageUrl: string,
): { start: number | null; size: number | null } {
  const raw = $("a.more[data-url]").first().attr("data-url");
  if (!raw) return { start: null, size: null };
  const decoded = decodeSfraDataUrl(raw);
  if (!decoded) return { start: null, size: null };
  try {
    const url = new URL(decoded, pageUrl);
    const start = url.searchParams.get("start");
    const size = url.searchParams.get("sz");
    const startValue = start != null && /^\d+$/.test(start) ? Number(start) : null;
    const sizeValue = size != null && /^\d+$/.test(size) && Number(size) > 0 ? Number(size) : null;
    return { start: startValue, size: sizeValue };
  } catch {
    return { start: null, size: null };
  }
}

export function sfraGridColorCards($: cheerio.CheerioAPI): { identities: string[]; missingIdentity: number } {
  const grid = $(".product-grid").first();
  const scope = grid.length ? grid : $("body");
  const identities: string[] = [];
  const seen = new Set<string>();
  let missingIdentity = 0;
  scope.find("div.product").each((_, element) => {
    const pid = cleanText($(element).attr("data-pid"), 40);
    if (!pid) {
      missingIdentity += 1;
      return;
    }
    if (seen.has(pid)) return;
    seen.add(pid);
    identities.push(pid);
  });
  return { identities, missingIdentity };
}

/**
 * The category exposes the rule and the response applies it.
 * A different selected rule, including a recommendation sort, is not confirmation.
 */
export function sfraPopularityRuleStatus(
  html: string,
  pageUrl: string,
  ruleId: string,
): { exposed: boolean; confirmed: boolean } {
  if (!ruleId) return { exposed: false, confirmed: false };
  const $ = cheerio.load(html);
  let exposed = false;
  let selected: string | null = null;
  $("[data-id]").each((_, element) => {
    const node = $(element);
    const id = (node.attr("data-id") ?? "").trim();
    if (!id) return;
    if (id === ruleId) exposed = true;
    const tokens = classTokens(node.attr("class"));
    const checked = (node.attr("aria-checked") ?? "").toLowerCase() === "true";
    const pressed = (node.attr("aria-pressed") ?? "").toLowerCase() === "true";
    if (tokens.has("selected") || tokens.has("is-selected") || checked || pressed) selected = id;
  });
  if (!exposed) return { exposed: false, confirmed: false };
  if (selected && selected !== ruleId) return { exposed: true, confirmed: false };
  if (selected === ruleId) return { exposed: true, confirmed: true };
  try {
    return { exposed: true, confirmed: new URL(pageUrl).searchParams.get("srule") === ruleId };
  } catch {
    return { exposed: true, confirmed: false };
  }
}

export function sfraPopularityRuleConfirmed(html: string, pageUrl: string, ruleId: string): boolean {
  return sfraPopularityRuleStatus(html, pageUrl, ruleId).confirmed;
}
