/**
 * Human-readable category labels for discovery and selection.
 * Identifiers and URLs stay unchanged. Malformed technical text is not shown.
 * A known collection handle is a stable identity. Its customer label is separate.
 */

import { mandsSsrCategoryLabelForPath } from "@/services/monitor/mandsSsrConfig";
import { PAMELA_SCOTT_COLLECTION_HANDLES, shopifyCollectionLabelForHandle } from "@/services/monitor/shopifyConfig";
import { vtexCategoryLabelForPath } from "@/services/monitor/vtexConfig";

const KNOWN_COLLECTION_HANDLES = new Set<string>(PAMELA_SCOTT_COLLECTION_HANDLES);

const EMBEDDED_MARKUP = /<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi;
const CSS_BLOCK = /[^{}]*\{[^{}]*\}/g;
const CSS_PROPERTY =
  /\b(?:display|position|line-height|font-size|font-family|font-weight|letter-spacing|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|z-index|overflow|visibility|opacity|white-space|text-align|vertical-align|box-sizing|background(?:-[a-z]+)?|border(?:-[a-z]+)?|width|height|min-width|max-width|min-height|max-height|top|left|right|bottom|float|clear|content|transform|transition|animation|flex(?:-[a-z]+)?|grid(?:-[a-z]+)?|color|cursor|pointer-events)\s*:\s*[^;{}\n]+;?/gi;
const CSS_ONLY =
  /^(?:px|rem|em|vh|vw|auto|none|block|absolute|relative|fixed|hidden|inline|flex|grid|inherit|initial|unset)$/i;

function isHumanCategoryLabel(text: string): boolean {
  if (!text || text.length > 200) return false;
  if (/[{}<>]|https?:|www\./i.test(text)) return false;
  if (/\b(?:display|position|line-height)\s*:/i.test(text)) return false;
  if (CSS_ONLY.test(text)) return false;
  const letters = text.match(/\p{L}/gu);
  return Boolean(letters && letters.length >= 2);
}

/** Removes embedded stylesheet or script text. Returns null when no category name remains. */
export function readableCategoryLabel(raw: string): string | null {
  let text = raw.replace(EMBEDDED_MARKUP, " ");
  text = text.replace(CSS_BLOCK, " ");
  text = text.replace(CSS_PROPERTY, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (!isHumanCategoryLabel(text)) return null;
  return text.slice(0, 200);
}

function categoryLeaf(value: string): string {
  let path = value;
  try {
    path = decodeURIComponent(new URL(value).pathname);
  } catch {
    path = value;
  }
  return (path.split("/").filter(Boolean).pop() ?? path)
    .replace(/\.html?$/i, "")
    .replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "")
    .trim();
}

function titleCaseWords(value: string): string {
  return value.replace(/\p{L}+/gu, (word) => word.charAt(0).toLocaleUpperCase() + word.slice(1));
}

/**
 * Deterministic customer label for a known collection handle.
 * The handle itself is not rewritten. "and" and a two-part apparel handle
 * use "&". outer-wear stays the compound Outerwear. co-ords stays one name.
 */
export function collectionHandleDisplayLabel(handle: string): string {
  const normalized = handle.trim().toLowerCase();
  if (normalized === "co-ords") return "Co-ords";
  const text = normalized.replaceAll("outer-wear", "outerwear");
  const words: string[] = [];
  for (const token of text.split("-").filter(Boolean)) {
    if (token === "and") {
      words.push("&");
      continue;
    }
    words.push(token.charAt(0).toLocaleUpperCase() + token.slice(1));
  }
  const parts: string[] = [];
  for (const word of words) {
    if (word === "&") {
      if (parts.length > 0 && parts[parts.length - 1] !== "&") parts.push("&");
      continue;
    }
    if (parts.length > 0 && parts[parts.length - 1] !== "&") parts.push("&");
    parts.push(word);
  }
  return parts.join(" ") || handle;
}

export function knownCollectionHandle(value: string): string | null {
  const leaf = categoryLeaf(value).toLowerCase();
  return KNOWN_COLLECTION_HANDLES.has(leaf) ? leaf : null;
}

/**
 * Customer label. An authoritative title that is not a raw handle is kept.
 * A known handle uses the deterministic fallback. Other identifiers keep the
 * existing readable form. Labels are not translated.
 */
export function presentCategoryLabel(value: string): string {
  const leaf = categoryLeaf(value).toLowerCase();
  const configured = shopifyCollectionLabelForHandle(leaf);
  if (configured) return configured;
  const vtexConfigured = vtexCategoryLabelForPath(value);
  if (vtexConfigured) return vtexConfigured;
  const mandsConfigured = mandsSsrCategoryLabelForPath(value);
  if (mandsConfigured) return mandsConfigured;
  const handle = knownCollectionHandle(value);
  if (handle) return collectionHandleDisplayLabel(handle);
  const cleaned = categoryLeaf(value).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return value;
  return titleCaseWords(cleaned);
}

export function categoryLabelCompatible(category: string, allowedKeys: readonly string[]): boolean {
  const presented = presentCategoryLabel(category).trim().toLowerCase();
  const raw = category.trim().toLowerCase();
  if (!presented && !raw) return false;
  return allowedKeys.some((key) => {
    const handle = knownCollectionHandle(key);
    const leaf = categoryLeaf(key).toLowerCase();
    const label = presentCategoryLabel(key).trim().toLowerCase();
    return raw === key.trim().toLowerCase() || raw === leaf || presented === label || (handle != null && raw === handle);
  });
}

function labelFromIdentifier(value: string): string {
  const cleaned = categoryLeaf(value).replace(/[_-]+/g, " ").trim();
  if (!cleaned) return "";
  return titleCaseWords(cleaned);
}

/**
 * A selectable name from the stored label, or from the category URL when the label is technical text.
 * Null means the category stays stored and is omitted from the selectable list.
 */
export function selectableCategoryName(displayName: string, canonicalUrl?: string | null): string | null {
  const fromName = readableCategoryLabel(displayName);
  if (fromName) return presentCategoryLabel(fromName);
  if (!canonicalUrl) return null;
  const fromUrl = readableCategoryLabel(labelFromIdentifier(canonicalUrl));
  return fromUrl ? presentCategoryLabel(canonicalUrl) : null;
}
