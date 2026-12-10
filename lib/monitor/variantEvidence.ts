/**
 * Merges explicit size evidence for one family.
 * Identity is color + option + length. A missing page is not an unavailable size.
 * Identical explicit states collapse. Disagreeing explicit states become CONFLICTING.
 * The result is not a Cartesian product of colors and sizes.
 */

export const MERGED_VARIANT_LIMIT = 80;

export const VARIANT_EVIDENCE_STATES = ["AVAILABLE", "UNAVAILABLE", "UNKNOWN", "CONFLICTING"] as const;

export type VariantEvidenceState = (typeof VARIANT_EVIDENCE_STATES)[number];

export type VariantEvidence = {
  colorId: string;
  optionId: string;
  lengthId?: string | null;
  state: VariantEvidenceState;
  values?: VariantEvidenceState[];
  observedAt?: string;
};

export function variantEvidenceKey(fact: Pick<VariantEvidence, "colorId" | "optionId" | "lengthId">): string {
  return `${fact.colorId}\u0000${fact.optionId}\u0000${fact.lengthId ?? ""}`;
}

function isState(value: unknown): value is VariantEvidenceState {
  return typeof value === "string" && (VARIANT_EVIDENCE_STATES as readonly string[]).includes(value);
}

function explicitStates(state: VariantEvidenceState): VariantEvidenceState[] {
  if (state === "AVAILABLE" || state === "UNAVAILABLE") return [state];
  if (state === "CONFLICTING") return ["AVAILABLE", "UNAVAILABLE"];
  return [];
}

function earlierTimestamp(left: string | undefined, right: string | undefined): string | undefined {
  const leftMs = left ? Date.parse(left) : Number.NaN;
  const rightMs = right ? Date.parse(right) : Number.NaN;
  if (!Number.isFinite(leftMs)) return Number.isFinite(rightMs) ? right : undefined;
  if (!Number.isFinite(rightMs)) return left;
  return leftMs <= rightMs ? left : right;
}

function normalize(fact: VariantEvidence): VariantEvidence {
  const values = fact.state === "CONFLICTING" ? (["AVAILABLE", "UNAVAILABLE"] as VariantEvidenceState[]) : undefined;
  return {
    colorId: fact.colorId,
    optionId: fact.optionId,
    ...(fact.lengthId ? { lengthId: fact.lengthId } : {}),
    state: fact.state,
    ...(values ? { values } : {}),
    ...(fact.observedAt ? { observedAt: fact.observedAt } : {}),
  };
}

function combine(current: VariantEvidence, incoming: VariantEvidence): VariantEvidence {
  const union = new Set<VariantEvidenceState>([...explicitStates(current.state), ...explicitStates(incoming.state)]);
  let state: VariantEvidenceState = "UNKNOWN";
  if (union.size > 1) state = "CONFLICTING";
  else if (union.size === 1) state = [...union][0] ?? "UNKNOWN";
  return normalize({
    colorId: current.colorId,
    optionId: current.optionId,
    lengthId: current.lengthId ?? incoming.lengthId,
    state,
    observedAt: earlierTimestamp(current.observedAt, incoming.observedAt),
  });
}

function readable(value: unknown, observedAt?: string): VariantEvidence | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.colorId !== "string" || record.colorId.length === 0) return null;
  if (typeof record.optionId !== "string" || record.optionId.length === 0) return null;
  if (!isState(record.state)) return null;
  const lengthId = record.lengthId == null ? null : record.lengthId;
  if (lengthId != null && typeof lengthId !== "string") return null;
  const stamped =
    typeof record.observedAt === "string" && Number.isFinite(Date.parse(record.observedAt))
      ? record.observedAt
      : observedAt;
  return normalize({
    colorId: record.colorId,
    optionId: record.optionId,
    lengthId,
    state: record.state,
    ...(stamped ? { observedAt: stamped } : {}),
  });
}

/**
 * Later color pages add their own size rows.
 * A new identity past the compact bound is left out. Existing identities still merge.
 */
export function mergeVariantEvidence(
  existing: readonly unknown[],
  incoming: readonly unknown[],
  incomingObservedAt?: string,
): VariantEvidence[] {
  const byKey = new Map<string, VariantEvidence>();
  const absorb = (fact: VariantEvidence) => {
    const key = variantEvidenceKey(fact);
    const current = byKey.get(key);
    if (!current) {
      if (byKey.size >= MERGED_VARIANT_LIMIT) return;
      byKey.set(key, fact);
      return;
    }
    byKey.set(key, combine(current, fact));
  };
  for (const item of existing) {
    const fact = readable(item);
    if (fact) absorb(fact);
  }
  for (const item of incoming) {
    const fact = readable(item, incomingObservedAt);
    if (fact) absorb(fact);
  }
  return [...byKey.values()].sort((left, right) => variantEvidenceKey(left).localeCompare(variantEvidenceKey(right)));
}

type EvidenceRecord = {
  v: 1;
  variants: VariantEvidence[];
  popularity: unknown;
};

function evidenceRecord(payload: Record<string, unknown>): EvidenceRecord | null {
  const value = payload.browserEvidence;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as { variants?: unknown; popularity?: unknown };
  return {
    v: 1,
    variants: mergeVariantEvidence(Array.isArray(record.variants) ? record.variants : [], []),
    popularity: record.popularity ?? null,
  };
}

/**
 * Keeps the first family's V1 assortment, price, and name.
 * Variant rows from a later color page are merged into that payload.
 * The stored observation time stays the earlier actual page time.
 */
export function mergeBrowserEvidencePayload(input: {
  existingPayload: Record<string, unknown>;
  incomingPayload: Record<string, unknown>;
  existingObservedAt: string;
  incomingObservedAt: string;
}): { payload: Record<string, unknown>; observedAt: string; changed: boolean } {
  const existing = evidenceRecord(input.existingPayload);
  const incoming = evidenceRecord(input.incomingPayload);
  const variants = mergeVariantEvidence(
    existing?.variants ?? [],
    incoming?.variants ?? [],
    input.incomingObservedAt,
  );
  const popularity = existing?.popularity ?? incoming?.popularity ?? null;
  const next = variants.length === 0 && popularity == null ? null : { v: 1 as const, variants, popularity };
  const observedAt = earlierTimestamp(input.existingObservedAt, input.incomingObservedAt) ?? input.existingObservedAt;
  const payload: Record<string, unknown> = { ...input.existingPayload };
  if (next) payload.browserEvidence = next;
  const changed =
    observedAt !== input.existingObservedAt || JSON.stringify(existing) !== JSON.stringify(next);
  return { payload, observedAt, changed };
}
