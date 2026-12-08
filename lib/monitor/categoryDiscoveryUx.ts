/**
 * Customer-facing result of an Athena-controlled category discovery.
 * A failed or empty refresh keeps the categories and selections already on screen.
 */

export const DISCOVERY_NOTICES = [
  "discovering",
  "refreshing",
  "synchronized",
  "empty",
  "attention",
  "interrupted",
  "reconnect",
  "retry",
] as const;

export type DiscoveryNotice = (typeof DISCOVERY_NOTICES)[number];

export type DiscoveryCommandOutcome = {
  ok: boolean;
  errorCode: string | null;
  synchronized: boolean;
  categoryCount: number;
};

const RECONNECT = new Set([
  "CREDENTIAL_REQUIRED",
  "CREDENTIAL_EXPIRED",
  "CREDENTIAL_REVOKED",
  "ACCOUNT_MISMATCH",
  "ENTITLEMENT_REQUIRED",
  "CREDENTIAL_MISMATCH",
  "CREDENTIAL_QUARANTINED",
]);

const INTERRUPTED = new Set([
  "NAVIGATION_REJECTED",
  "TAB_CLOSED",
  "DISCOVERY_TIMEOUT",
  "CONTEXT_INVALIDATED",
  "STALE_RESPONSE",
  "COLLECTION_ACTIVE",
  "DISCOVERY_INTERRUPTED",
]);

const ATTENTION = new Set(["ACCESS_DENIED", "HOST_PERMISSION_REQUIRED", "HOST_PERMISSION_UNKNOWN"]);

export function discoveryNoticeFor(code: string | null): DiscoveryNotice {
  if (code === "NONE_FOUND") return "empty";
  if (code && RECONNECT.has(code)) return "reconnect";
  if (code && ATTENTION.has(code)) return "attention";
  if (code && INTERRUPTED.has(code)) return "interrupted";
  return "retry";
}

export function applyCategoryDiscoveryResult<T extends { categoryKey: string }>(input: {
  previous: { mode: "categories" | "whole_catalog"; categories: readonly T[]; selectedKeys: readonly string[] };
  command: DiscoveryCommandOutcome;
  fetched: readonly T[] | null;
}): {
  mode: "categories" | "whole_catalog";
  categories: T[];
  selectedKeys: string[];
  status: "ready" | "unavailable";
  notice: DiscoveryNotice;
} {
  const previous = {
    mode: input.previous.mode,
    categories: [...input.previous.categories],
    selectedKeys: [...input.previous.selectedKeys],
  };
  if (input.command.errorCode === "DISCOVERY_ACTIVE") {
    return { ...previous, status: previous.categories.length > 0 ? "ready" : "unavailable", notice: "discovering" };
  }
  if (!input.command.ok || !input.command.synchronized || input.command.categoryCount < 1) {
    const notice = input.command.ok && input.command.categoryCount === 0 ? "empty" : discoveryNoticeFor(input.command.errorCode);
    return {
      ...previous,
      status: previous.categories.length > 0 ? "ready" : "unavailable",
      notice,
    };
  }
  if (!input.fetched || input.fetched.length === 0) {
    return { ...previous, status: previous.categories.length > 0 ? "ready" : "unavailable", notice: "retry" };
  }
  const valid = new Set(input.fetched.map((category) => category.categoryKey));
  return {
    mode: previous.mode,
    categories: [...input.fetched],
    selectedKeys: previous.selectedKeys.filter((key) => valid.has(key)),
    status: "ready",
    notice: "synchronized",
  };
}
