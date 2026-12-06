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

export function companionServerStatus(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const job = (response as { job?: { status?: unknown } }).job;
  return job && typeof job.status === "string" ? job.status : null;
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
}): Promise<{ confirmed: boolean; attempts: number; error: string | null; serverStatus: string | null }> {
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
      return { confirmed: true, attempts: used, error: null, serverStatus: companionServerStatus(last) };
    }
    if (disposition === "rejected") {
      return { confirmed: false, attempts: used, error: companionFinishError(last), serverStatus: companionServerStatus(last) };
    }
    if (attempt < attempts) await sleep(200 * attempt);
  }
  return { confirmed: false, attempts: used, error: companionFinishError(last), serverStatus: companionServerStatus(last) };
}
