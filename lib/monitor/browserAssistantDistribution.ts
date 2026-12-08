/**
 * Official Browser Assistant listing.
 * Leave this empty until the Chrome Web Store listing exists.
 * An empty value must not become a link.
 */
export const BROWSER_ASSISTANT_DISTRIBUTION_URL = "";

export function publishedDistributionUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
    return url.toString();
  } catch {
    return null;
  }
}
