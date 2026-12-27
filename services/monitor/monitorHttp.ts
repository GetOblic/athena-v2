/**
 * Abortable public HTTP fetch for the Monitor worker.
 * Reuses the existing hostname, domain, and response-size checks.
 * Shutdown aborts every controller still in the tracker.
 */

import { DEEP_SCRAPE_CRAWL_POLICY } from "@/services/websiteLearning/deepScrape/crawlPolicy";
import {
  assertPublicHostname,
  canonicalizePageUrl,
  isSameRegistrableDomain,
} from "@/services/websiteLearning/deepScrape/urlSafety";
import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import { MONITOR_SOURCES, isHardDeniedMonitorUrl } from "@/services/monitor/monitorSources";

const MAX_REDIRECTS = 4;

export const MONITOR_GLOBAL_MAX_RESPONSE_BYTES = DEEP_SCRAPE_CRAWL_POLICY.maxResponseBytes;

/**
 * Response allowance comes only from a registered source whose domain matches
 * the request. Customer configuration, URL parameters, and fetch options cannot raise it.
 */
export function monitorMaxResponseBytesForDomain(registrableDomain: string): number {
  const host = registrableDomain.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const source = MONITOR_SOURCES.find((item) => item.registrableDomain === host);
  if (
    source &&
    typeof source.maxResponseBytes === "number" &&
    Number.isInteger(source.maxResponseBytes) &&
    source.maxResponseBytes > MONITOR_GLOBAL_MAX_RESPONSE_BYTES
  ) {
    return source.maxResponseBytes;
  }
  return MONITOR_GLOBAL_MAX_RESPONSE_BYTES;
}

function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

export type MonitorResourceTracker = {
  readonly closed: boolean;
  signalForRequest(): AbortSignal;
  release(signal: AbortSignal): void;
  close(): void;
};

export function createMonitorResources(): MonitorResourceTracker {
  const controllers = new Set<AbortController>();
  let closed = false;
  return {
    get closed() {
      return closed;
    },
    signalForRequest() {
      const controller = new AbortController();
      if (closed) controller.abort();
      controllers.add(controller);
      return controller.signal;
    },
    release(signal: AbortSignal) {
      for (const controller of controllers) {
        if (controller.signal === signal) controllers.delete(controller);
      }
    },
    close() {
      closed = true;
      for (const controller of controllers) controller.abort();
      controllers.clear();
    },
  };
}

async function readLimited(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) {
    const text = await response.text();
    return Buffer.byteLength(text, "utf8") > maxBytes ? null : text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

export function createMonitorPageFetch(resources: MonitorResourceTracker): MonitorPageFetch {
  return async (input) => {
    const requestSignal = resources.signalForRequest();
    const timeout = AbortSignal.timeout(input.timeoutMs);
    const signals = [requestSignal, timeout, ...(input.signal ? [input.signal] : [])];
    const signal = AbortSignal.any(signals);
    const network = { attempts: 0, successes: 0, failures: 0 };
    const finish = <T extends { ok: boolean; finalUrl: string; status: number; bodyText: string | null }>(result: T) => ({
      ...result,
      networkAttempts: network.attempts,
      networkSuccesses: network.successes,
      networkFailures: network.failures,
    });
    try {
      if (isHardDeniedMonitorUrl(input.url)) {
        return finish({ ok: false, finalUrl: input.url, status: 0, bodyText: null, errorCode: "URL_DENIED" });
      }
      let currentUrl = canonicalizePageUrl(input.url) ?? input.url;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (!isSameRegistrableDomain(currentUrl, input.registrableDomain)) {
          return finish({ ok: false, finalUrl: currentUrl, status: 0, bodyText: null, errorCode: "CROSS_DOMAIN_REJECTED" });
        }
        let hostname = "";
        try {
          hostname = new URL(currentUrl).hostname;
        } catch {
          return finish({ ok: false, finalUrl: currentUrl, status: 0, bodyText: null, errorCode: "INVALID_URL" });
        }
        try {
          await assertPublicHostname(hostname, { redirectDepth: hop });
        } catch (error) {
          return finish({
            ok: false,
            finalUrl: currentUrl,
            status: 0,
            bodyText: null,
            errorCode: error instanceof Error ? error.message : "DNS_LOOKUP_FAILED",
          });
        }
        let response: Response;
        try {
          response = await fetch(currentUrl, {
            method: "GET",
            redirect: "manual",
            signal,
            headers: {
              "User-Agent": DEEP_SCRAPE_CRAWL_POLICY.userAgent,
              Accept: input.acceptXml
                ? "application/xml,text/xml,text/html;q=0.9,*/*;q=0.1"
                : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
            },
          });
        } catch (error) {
          network.attempts += 1;
          network.failures += 1;
          const message = error instanceof Error ? error.message : String(error);
          const errorCode = /abort/i.test(message) ? "ABORTED" : "FETCH_FAILED";
          return finish({ ok: false, finalUrl: currentUrl, status: 0, bodyText: null, errorCode });
        }
        network.attempts += 1;
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          network.successes += 1;
          const location = response.headers.get("location");
          if (!location) {
            return finish({
              ok: false,
              finalUrl: currentUrl,
              status: response.status,
              bodyText: null,
              errorCode: "REDIRECT_MISSING_LOCATION",
            });
          }
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        if (!response.ok) {
          network.failures += 1;
          return finish({
            ok: false,
            finalUrl: currentUrl,
            status: response.status,
            bodyText: null,
            errorCode: `HTTP_${response.status}`,
            retryAfterSeconds: retryAfterSeconds(response.headers.get("retry-after")),
          });
        }
        network.successes += 1;
        const bodyText = await readLimited(response, monitorMaxResponseBytesForDomain(input.registrableDomain));
        if (bodyText == null) {
          return finish({ ok: false, finalUrl: currentUrl, status: response.status, bodyText: null, errorCode: "RESPONSE_TOO_LARGE" });
        }
        return finish({ ok: true, finalUrl: currentUrl, status: response.status, bodyText });
      }
      return finish({ ok: false, finalUrl: currentUrl, status: 0, bodyText: null, errorCode: "REDIRECT_DEPTH_EXCEEDED" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const errorCode = /abort/i.test(message) ? "ABORTED" : "FETCH_FAILED";
      return finish({ ok: false, finalUrl: input.url, status: 0, bodyText: null, errorCode });
    } finally {
      resources.release(requestSignal);
    }
  };
}
