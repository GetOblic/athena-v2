/**
 * Official unlisted Chrome Web Store listing for Athena Browser Assistant.
 * An empty or non-https value must not become a link.
 */
export const BROWSER_ASSISTANT_DISTRIBUTION_URL =
  "https://chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc";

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
