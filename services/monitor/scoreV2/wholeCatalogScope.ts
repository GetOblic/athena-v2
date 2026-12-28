/**
 * Whole-catalog Score V2 category scope.
 * Uses only categories attributable to the selected execution.
 * Current shared taxonomy is not treated as historical acquired scope.
 */

import type { CategoryCoverageDiagnostic } from "@/lib/monitor/coverageDiagnostic";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import type { MonitorObservationFact } from "@/services/monitor/monitorResultPage";
import type { MonitorExecutionCursor, WeeklyEvidenceRef } from "@/services/monitor/monitorTypes";
import type { WeeklyEvidenceReading } from "@/services/monitor/wsi/weeklyEvidenceProvenance";

const WHOLE_CATALOG_SENTINEL = "whole_catalog";

export type WholeCatalogScopeResolution =
  | {
      established: true;
      categoryKeys: string[];
      source: "weekly_refs" | "observation_categories" | "cursor_categories" | "coverage_diagnostics";
    }
  | { established: false; categoryKeys: []; source: "unestablished" };

function usableCategoryKey(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim();
  if (key.length < 1 || key.length > 300) return null;
  if (key === WHOLE_CATALOG_SENTINEL) return null;
  if (key.includes("<") || /[\u0000-\u001f]/.test(key)) return null;
  return key;
}

function uniqueSorted(keys: readonly string[]): string[] {
  return [...new Set(keys)].sort((left, right) => left.localeCompare(right));
}

function keysFromRefs(input: {
  refs: readonly WeeklyEvidenceRef[];
  registeredSourceId: string;
  organizationId: string | null;
}): string[] {
  return uniqueSorted(
    input.refs.flatMap((ref) => {
      if (ref.registeredSourceId !== input.registeredSourceId) return [];
      if ((ref.organizationId ?? null) !== input.organizationId) return [];
      const key = usableCategoryKey(ref.categoryKey);
      return key ? [key] : [];
    }),
  );
}

function keysFromFacts(input: {
  facts: readonly Pick<MonitorObservationFact, "sourceId" | "categoryIds">[];
  sourceId: string;
}): string[] {
  return uniqueSorted(
    input.facts.flatMap((fact) => {
      if (fact.sourceId !== input.sourceId) return [];
      return (fact.categoryIds ?? []).flatMap((value) => {
        const key = usableCategoryKey(value);
        return key ? [key] : [];
      });
    }),
  );
}

function keysFromCursor(input: {
  cursor: MonitorExecutionCursor | null | undefined;
  sourceId: string;
}): string[] {
  const source = input.cursor?.sources.find((item) => item.sourceId === input.sourceId);
  if (!source?.familyCategories) return [];
  return uniqueSorted(
    Object.values(source.familyCategories).flatMap((keys) =>
      keys.flatMap((value) => {
        const key = usableCategoryKey(value);
        return key ? [key] : [];
      }),
    ),
  );
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function keysFromDiagnostics(input: {
  diagnostics: readonly CategoryCoverageDiagnostic[] | null | undefined;
  websiteUrl: string;
  soleSource: boolean;
}): string[] {
  if (!input.diagnostics || input.diagnostics.length === 0) return [];
  const sourceHost = hostOf(input.websiteUrl);
  return uniqueSorted(
    input.diagnostics.flatMap((diagnostic) => {
      const diagnosticHost = hostOf(diagnostic.categoryUrl);
      if (!input.soleSource && (!sourceHost || diagnosticHost !== sourceHost)) return [];
      try {
        const key = usableCategoryKey(categoryKeyFromUrl(diagnostic.categoryUrl));
        return key ? [key] : [];
      } catch {
        return [];
      }
    }),
  );
}

export function resolveWholeCatalogCategoryScope(input: {
  registeredSourceId: string;
  websiteUrl: string;
  organizationScope: string | null;
  soleSource: boolean;
  weeklyEvidence: WeeklyEvidenceReading;
  facts: readonly Pick<MonitorObservationFact, "sourceId" | "categoryIds">[];
  cursor: MonitorExecutionCursor | null | undefined;
  diagnostics: readonly CategoryCoverageDiagnostic[] | null | undefined;
}): WholeCatalogScopeResolution {
  if (input.weeklyEvidence.kind === "explicit") {
    const fromRefs = keysFromRefs({
      refs: input.weeklyEvidence.provenance.refs,
      registeredSourceId: input.registeredSourceId,
      organizationId: input.organizationScope,
    });
    if (fromRefs.length > 0) {
      return { established: true, categoryKeys: fromRefs, source: "weekly_refs" };
    }
  }
  const fromFacts = keysFromFacts({ facts: input.facts, sourceId: input.registeredSourceId });
  if (fromFacts.length > 0) {
    return { established: true, categoryKeys: fromFacts, source: "observation_categories" };
  }
  const fromCursor = keysFromCursor({ cursor: input.cursor, sourceId: input.registeredSourceId });
  if (fromCursor.length > 0) {
    return { established: true, categoryKeys: fromCursor, source: "cursor_categories" };
  }
  const fromDiagnostics = keysFromDiagnostics({
    diagnostics: input.diagnostics,
    websiteUrl: input.websiteUrl,
    soleSource: input.soleSource,
  });
  if (fromDiagnostics.length > 0) {
    return { established: true, categoryKeys: fromDiagnostics, source: "coverage_diagnostics" };
  }
  return { established: false, categoryKeys: [], source: "unestablished" };
}
