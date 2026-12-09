/**
 * Approved Athena origins for companion pairing and API calls.
 * Production is one exact HTTPS origin.
 * The unpacked development build also accepts localhost and 127.0.0.1.
 * The commercial distribution does not.
 */

import { developmentOrigin } from "./distributionProfile";

export const PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";

const COMPANION_API_PREFIX = "/api/monitor/companion/";

export function approvedAthenaOrigin(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  if (url.protocol === "https:" && url.hostname === "athena-v2.getoblic.com" && url.port === "") {
    return PRODUCTION_ATHENA_ORIGIN;
  }
  return developmentOrigin(url);
}

export function bridgePairingTarget(pageHref: string, eventOrigin: string, sameWindow: boolean): string | null {
  if (!sameWindow) return null;
  const pageOrigin = approvedAthenaOrigin(pageHref);
  if (!pageOrigin || eventOrigin !== pageOrigin) return null;
  return pageOrigin;
}

export function acceptCompanionPairing(input: {
  senderUrl: string;
  token: unknown;
  athenaOrigin: unknown;
}): { token: string; athenaOrigin: string } | null {
  if (typeof input.token !== "string" || !input.token.startsWith("amc_")) return null;
  if (typeof input.athenaOrigin !== "string") return null;
  const sender = approvedAthenaOrigin(input.senderUrl);
  const claimed = approvedAthenaOrigin(input.athenaOrigin);
  if (!sender || !claimed || sender !== claimed) return null;
  return { token: input.token, athenaOrigin: claimed };
}

export function companionApiDestination(athenaOrigin: string, path: string): string | null {
  const origin = approvedAthenaOrigin(athenaOrigin);
  if (!origin) return null;
  if (!path.startsWith(COMPANION_API_PREFIX)) return null;
  if (path.includes("\\") || path.includes("\n") || path.includes("\r") || path.includes("\0")) return null;
  let destination: URL;
  try {
    destination = new URL(path, origin);
  } catch {
    return null;
  }
  if (destination.origin !== origin) return null;
  if (!destination.pathname.startsWith(COMPANION_API_PREFIX)) return null;
  return destination.toString();
}
