/**
 * One browser execution has one collector.
 * A missing session is the legacy client. It is not given an invented session id.
 * A missing extension version stays missing.
 */

export type CollectorOwner = {
  sessionId: string | null;
  extensionVersion: string | null;
};

export type CollectorClaimDecision =
  | { action: "establish"; owner: CollectorOwner }
  | { action: "confirm"; owner: CollectorOwner }
  | { action: "reject" };

export function decideCollectorClaim(
  owner: CollectorOwner | null | undefined,
  requested: CollectorOwner,
): CollectorClaimDecision {
  if (!owner) {
    return {
      action: "establish",
      owner: {
        sessionId: requested.sessionId,
        extensionVersion: requested.extensionVersion,
      },
    };
  }
  if (owner.sessionId !== requested.sessionId) return { action: "reject" };
  if (owner.extensionVersion == null && requested.extensionVersion) {
    return {
      action: "confirm",
      owner: {
        sessionId: owner.sessionId,
        extensionVersion: requested.extensionVersion,
      },
    };
  }
  return { action: "confirm", owner };
}

export function collectorOwns(owner: CollectorOwner | null | undefined, sessionId: string | null): boolean {
  return Boolean(owner) && owner?.sessionId === sessionId;
}
