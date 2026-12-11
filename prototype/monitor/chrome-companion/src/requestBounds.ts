/**
 * Bounded retailer and Athena requests for companion acquisition.
 * A timeout is a failure outcome. It does not extend a collection deadline.
 * Access denial and challenges are not retried.
 */

export const ACQUISITION_TIMEOUTS_MS = {
  listing: 25_000,
  pagination: 25_000,
  product: 20_000,
  /** Variant fields are read from the product document. This bound is the separate-request ceiling. */
  variant: 15_000,
  session: 12_000,
  batch: 20_000,
  finish: 20_000,
  categories: 15_000,
} as const;

/** One attempt plus two retries. A permanent response stops earlier. */
export const MAX_TRANSIENT_ATTEMPTS = 3;

export type AcquisitionOperation = keyof typeof ACQUISITION_TIMEOUTS_MS;

export class AcquisitionRequestError extends Error {
  readonly kind: "timeout" | "network";
  /** Transport attempts already made. Absent when the caller did not measure them. */
  readonly fetchAttempts?: number;

  constructor(kind: "timeout" | "network", fetchAttempts?: number) {
    super(kind === "timeout" ? "REQUEST_TIMEOUT" : "REQUEST_NETWORK");
    this.name = "AcquisitionRequestError";
    this.kind = kind;
    if (typeof fetchAttempts === "number") this.fetchAttempts = fetchAttempts;
  }
}

export function isAcquisitionRequestError(error: unknown): error is AcquisitionRequestError {
  return error instanceof AcquisitionRequestError;
}

/** The request bound cannot outlive the collection deadline or the absolute execution cap. */
export function timeoutWithinDeadline(requestedMs: number, deadlineAtMs: number, nowMs: number): number {
  const requested = Number.isFinite(requestedMs) && requestedMs > 0 ? requestedMs : 0;
  if (!Number.isFinite(deadlineAtMs)) return requested;
  const remaining = deadlineAtMs - nowMs;
  if (remaining <= 0) return 0;
  return Math.min(requested, remaining);
}

export function transientAthenaStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

/** Retailer 401, 403, 429 and 503 stay on the existing access-denial path and are not retried. */
export function transientRetailerStatus(status: number): boolean {
  return status === 408 || status === 502 || status === 504;
}

export function retryAcquisition(input: {
  attempt: number;
  maxAttempts?: number;
  failure: "timeout" | "network" | "http" | "denied" | "client";
  httpStatus?: number | null;
  target: "retailer" | "athena";
}): "retry" | "fail" {
  const maxAttempts = input.maxAttempts ?? MAX_TRANSIENT_ATTEMPTS;
  if (input.failure === "denied" || input.failure === "client") return "fail";
  if (input.attempt >= maxAttempts) return "fail";
  if (input.failure === "timeout" || input.failure === "network") return "retry";
  if (input.failure === "http") {
    const status = input.httpStatus ?? 0;
    const transient = input.target === "retailer" ? transientRetailerStatus(status) : transientAthenaStatus(status);
    return transient ? "retry" : "fail";
  }
  return "fail";
}

export function raceTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return Promise.reject(new AcquisitionRequestError("timeout"));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AcquisitionRequestError("timeout")), timeoutMs);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  if (timeoutMs <= 0) throw new AcquisitionRequestError("timeout");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const parent = init.signal;
  const onParent = () => controller.abort();
  parent?.addEventListener("abort", onParent);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (parent?.aborted) throw error;
    if (controller.signal.aborted) throw new AcquisitionRequestError("timeout");
    throw new AcquisitionRequestError("network");
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", onParent);
  }
}

export async function readRetailerDocument(input: {
  url: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  init?: RequestInit;
}): Promise<{ status: number; html: string; url: string; fetchAttempts: number }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = input.maxAttempts ?? MAX_TRANSIENT_ATTEMPTS;
  let last: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchWithTimeout(
        input.url,
        {
          method: "GET",
          credentials: "include",
          redirect: "follow",
          cache: "no-store",
          ...input.init,
        },
        input.timeoutMs,
        fetchImpl,
      );
      if (retryAcquisition({ attempt, maxAttempts, failure: "http", httpStatus: response.status, target: "retailer" }) === "retry") {
        last = response.status;
        if (attempt < maxAttempts) await sleep(150 * attempt);
        continue;
      }
      const html = await raceTimeout(response.text(), input.timeoutMs);
      return { status: response.status, html, url: response.url || input.url, fetchAttempts: attempt };
    } catch (error) {
      last = error;
      const failure = isAcquisitionRequestError(error) ? error.kind : "network";
      if (retryAcquisition({ attempt, maxAttempts, failure, target: "retailer" }) === "fail") {
        const kind = failure === "timeout" ? "timeout" : "network";
        throw new AcquisitionRequestError(kind, attempt);
      }
      if (attempt < maxAttempts) await sleep(150 * attempt);
    }
  }
  throw new AcquisitionRequestError("network", maxAttempts);
}
