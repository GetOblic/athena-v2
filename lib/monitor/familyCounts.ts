/**
 * Processed, successful, and failed family counts.
 * Processed is the extraction loop. Successful is unique eligible observations.
 * Failed is the explicit recorded count. It is not processed minus successful.
 */

const TERMINAL = new Set(["completed", "partial", "failed", "blocked", "cancelled"]);

export function processedFamilyCount(familiesAnalyzed: number | null | undefined): number {
  return typeof familiesAnalyzed === "number" && Number.isFinite(familiesAnalyzed) && familiesAnalyzed >= 0
    ? familiesAnalyzed
    : 0;
}

/** Null when the execution did not record an explicit failure count. */
export function explicitFailedFamilyCount(familiesFailed: number | null | undefined): number | null {
  if (typeof familiesFailed !== "number" || !Number.isInteger(familiesFailed) || familiesFailed < 0) return null;
  return familiesFailed;
}

export function successfulFamilyCount(familyIds: readonly string[]): number {
  const families = new Set<string>();
  for (const familyId of familyIds) {
    const id = familyId.trim();
    if (id) families.add(id);
  }
  return families.size;
}

export function executionIsTerminal(status: string): boolean {
  return TERMINAL.has(status);
}

/**
 * Progress display keeps the processed count.
 * A finished commercial summary uses the successful unique-family count when that evidence was counted.
 * An unknown successful count is not replaced by the processed count.
 */
export function commercialModelsAnalyzed(input: {
  status: string;
  processed: number;
  familiesSuccessful?: number | null;
  successfulCounted: boolean;
}): number | null {
  if (!executionIsTerminal(input.status)) return input.processed;
  if (!input.successfulCounted) return input.processed;
  return typeof input.familiesSuccessful === "number" ? input.familiesSuccessful : null;
}
