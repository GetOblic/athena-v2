/**
 * Score V2 customer read is off unless the process value is exactly "on".
 * Any other value leaves existing V1 customer behaviour unchanged.
 * This module does not score, fetch, or persist.
 */

export const ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV = "ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ";

/** Exact "on" enables Score V2 on the customer intelligence read path. */
export function scoreV2CustomerReadEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV] === "on";
}
