/**
 * Bounded confirmation for the companion finish request.
 * Transient transport and server failures are retried.
 * Authentication and validation failures are shown once.
 */

export const COMPANION_FINISH_ATTEMPTS = 3;

const PERMANENT_FINISH_CODES = new Set([
  "CREDENTIAL_REQUIRED",
  "CREDENTIAL_EXPIRED",
  "CREDENTIAL_REVOKED",
  "UNAUTHORIZED",
  "INVALID_REQUEST",
  "STALE_CLAIM",
  "CROSS_ORGANIZATION",
  "NOT_FOUND",
  "ENTITLEMENT_REQUIRED",
  "NOT_CANCELLABLE",
  "INVALID_OBSERVATION",
  "UNSUPPORTED_SOURCE",
  "INCOMPLETE_COVERAGE",
  "SERVER_ACQUISITION_REQUIRED",
  "INVALID_CONFIGURATION",
  "COMPANION_UPDATE_REQUIRED",
  "WRONG_RETAILER",
  "STALE_ASSIGNMENT",
]);

export function companionFinishDisposition(response: unknown): "confirmed" | "retry" | "rejected" {
  if (!response || typeof response !== "object") return "retry";
  const record = response as { ok?: unknown; error?: { code?: unknown }; job?: unknown };
  if (record.ok === true && record.job && typeof record.job === "object") return "confirmed";
  const code =
    record.error && typeof record.error === "object" && typeof record.error.code === "string"
      ? record.error.code
      : "";
  if (PERMANENT_FINISH_CODES.has(code)) return "rejected";
  return "retry";
}

export function companionContinuationDetails(response: unknown): {
  kind: string | null;
  nextUrl: string | null;
  nextRetailer: string | null;
  priorOutcome: "complete" | "limited" | "failed" | null;
} {
  if (!response || typeof response !== "object") return { kind: null, nextUrl: null, nextRetailer: null, priorOutcome: null };
  const continuation = (response as { continuation?: { kind?: unknown; categoryUrls?: unknown; retailer?: unknown; priorOutcome?: unknown } }).continuation;
  const kind = continuation && typeof continuation.kind === "string" ? continuation.kind : null;
  const urls = continuation && Array.isArray(continuation.categoryUrls) ? continuation.categoryUrls : [];
  const nextUrl = typeof urls[0] === "string" ? urls[0] : null;
  const nextRetailer = continuation && typeof continuation.retailer === "string" ? continuation.retailer : null;
  const prior = continuation?.priorOutcome;
  const priorOutcome = prior === "complete" || prior === "limited" || prior === "failed" ? prior : null;
  return { kind, nextUrl, nextRetailer, priorOutcome };
}

export function companionServerStatus(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const details = companionContinuationDetails(response);
  const job = (response as { job?: { status?: unknown } }).job;
  const status = job && typeof job.status === "string" ? job.status : null;
  if (details.kind === "next_retailer") return "next_retailer";
  if (details.kind === "execution_complete") return "completed";
  if (details.kind === "execution_limited") return "partial";
  if (details.kind === "execution_stopped") {
    if (status === "blocked" || status === "cancelled" || status === "failed" || status === "partial") return status;
    return "failed";
  }
  return status;
}

export function companionFinishError(response: unknown): string {
  const record =
    response && typeof response === "object"
      ? (response as { error?: { message?: unknown; code?: unknown } })
      : null;
  const code = record?.error && typeof record.error.code === "string" ? record.error.code : "";
  if (code === "STALE_CLAIM") {
    return "Athena could not confirm the end of this collection because the execution claim was missing or expired. Open Athena and check this analysis before collecting again.";
  }
  const message = record?.error && typeof record.error.message === "string" ? record.error.message.trim() : "";
  if (message) {
    return `${message} Open Athena and check this analysis before collecting again.`;
  }
  return "Athena could not confirm the end of this collection. Collected products remain in Athena. Open Athena and check this analysis before collecting again.";
}

export async function confirmCompanionFinish(input: {
  send: () => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
}): Promise<{
  confirmed: boolean;
  attempts: number;
  error: string | null;
  serverStatus: string | null;
  nextUrl: string | null;
  nextRetailer: string | null;
  priorOutcome: "complete" | "limited" | "failed" | null;
}> {
  const attempts = input.attempts ?? COMPANION_FINISH_ATTEMPTS;
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let last: unknown = null;
  let used = 0;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    used = attempt;
    try {
      last = await input.send();
    } catch {
      last = null;
      if (attempt < attempts) await sleep(200 * attempt);
      continue;
    }
    const disposition = companionFinishDisposition(last);
    if (disposition === "confirmed") {
      const details = companionContinuationDetails(last);
      return {
        confirmed: true,
        attempts: used,
        error: null,
        serverStatus: companionServerStatus(last),
        nextUrl: details.nextUrl,
        nextRetailer: details.nextRetailer,
        priorOutcome: details.priorOutcome,
      };
    }
    if (disposition === "rejected") {
      return {
        confirmed: false,
        attempts: used,
        error: companionFinishError(last),
        serverStatus: companionServerStatus(last),
        nextUrl: null,
        nextRetailer: null,
        priorOutcome: null,
      };
    }
    if (attempt < attempts) await sleep(200 * attempt);
  }
  return {
    confirmed: false,
    attempts: used,
    error: companionFinishError(last),
    serverStatus: companionServerStatus(last),
    nextUrl: null,
    nextRetailer: null,
    priorOutcome: null,
  };
}
