/**
 * Human-readable category labels for discovery and selection.
 * Identifiers and URLs stay unchanged. Malformed technical text is not shown.
 */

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

function labelFromIdentifier(value: string): string {
  let path = value;
  try {
    path = decodeURIComponent(new URL(value).pathname);
  } catch {
    path = value;
  }
  const leaf = path.split("/").filter(Boolean).pop() ?? path;
  const cleaned = leaf
    .replace(/\.html?$/i, "")
    .replace(/-(?:sc|tp|cl|c)[_-][0-9a-z]+$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.replace(/\p{L}+/gu, (word) => word.charAt(0).toLocaleUpperCase() + word.slice(1));
}

/**
 * A selectable name from the stored label, or from the category URL when the label is technical text.
 * Null means the category stays stored and is omitted from the selectable list.
 */
export function selectableCategoryName(displayName: string, canonicalUrl?: string | null): string | null {
  const fromName = readableCategoryLabel(displayName);
  if (fromName) return fromName;
  if (!canonicalUrl) return null;
  return readableCategoryLabel(labelFromIdentifier(canonicalUrl));
}
