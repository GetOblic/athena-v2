/**
 * Source capability declarations.
 * Availability of a source field is separate from detector implementation
 * and from predictive validity. One retailer's evidence is not copied onto another.
 */

import { MONITOR_SOURCES } from "@/services/monitor/monitorSources";

export const SOURCE_CAPABILITY_DECLARATION_VERSION = 1 as const;

export const SOURCE_CAPABILITY_STATES = [
  "CONFIRMED",
  "PARTIALLY_AVAILABLE",
  "AMBIGUOUS",
  "NOT_FOUND",
  "NOT_TESTED",
] as const;

export type SourceCapabilityState = (typeof SOURCE_CAPABILITY_STATES)[number];

export type SourceCapabilityClaims = {
  verifiedSales: false;
  launchDate: false;
  inventoryQuantity: false;
  predictiveValidity: false;
};

export type SourceCapabilityDeclaration = {
  declarationVersion: typeof SOURCE_CAPABILITY_DECLARATION_VERSION;
  registeredSourceId: string;
  capabilityId: string;
  availability: SourceCapabilityState;
  implementationStatus: "not_implemented";
  predictiveValidity: "not_claimed";
  commercialInterpretation: "descriptive" | "excluded" | "not_applicable";
  claims: SourceCapabilityClaims;
  evidenceNote: string;
};

const NO_CLAIMS: SourceCapabilityClaims = {
  verifiedSales: false,
  launchDate: false,
  inventoryQuantity: false,
  predictiveValidity: false,
};

type ToscaneSeed = {
  capabilityId: string;
  availability: SourceCapabilityState;
  commercialInterpretation: SourceCapabilityDeclaration["commercialInterpretation"];
  evidenceNote: string;
};

const TOSCANE_SEEDS: readonly ToscaneSeed[] = [
  {
    capabilityId: "family_identity",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Family identity is present on product and listing evidence.",
  },
  {
    capabilityId: "color_identity",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Color identity is present as a source color id, separate from its label.",
  },
  {
    capabilityId: "variant_option_id",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Variant optionID is present and is the stable variant identity.",
  },
  {
    capabilityId: "variant_reference",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Variant reference is present beside optionID.",
  },
  {
    capabilityId: "variant_availability_ui_state",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Explicit unavailable and hidden selection classes are distinguishable on a variant row.",
  },
  {
    capabilityId: "selected_color_context",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "The selected color of the acquired page is observable and is not treated as the authority for other colors.",
  },
  {
    capabilityId: "selling_price",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "A selling price is present on the sampled product evidence.",
  },
  {
    capabilityId: "composition",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Composition text is present on the sampled product evidence.",
  },
  {
    capabilityId: "description",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Description text is present on the sampled product evidence.",
  },
  {
    capabilityId: "default_listing_order",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Default listing order is an observed merchant sequence.",
  },
  {
    capabilityId: "popularity_listing_order",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Popularity listing order is an observed merchant sequence, not a verified sales ranking.",
  },
  {
    capabilityId: "novelty_listing_order",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Novelty listing order is an observed merchant sequence, not a launch date.",
  },
  {
    capabilityId: "collection_membership",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Collection membership is observable on listing evidence.",
  },
  {
    capabilityId: "promotional_pictogram_identity",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "Promotional pictogram identity is observable. Its commercial type is a separate field.",
  },
  {
    capabilityId: "listing_available_size_count",
    availability: "CONFIRMED",
    commercialInterpretation: "descriptive",
    evidenceNote: "The listing exposes an available-size count for a color card. The count does not identify which sizes.",
  },
  {
    capabilityId: "reference_price_field",
    availability: "PARTIALLY_AVAILABLE",
    commercialInterpretation: "descriptive",
    evidenceNote: "A reference-price field is present. An active nonzero markdown was not demonstrated.",
  },
  {
    capabilityId: "promotional_type_field",
    availability: "PARTIALLY_AVAILABLE",
    commercialInterpretation: "descriptive",
    evidenceNote: "A promotional type field is present. An active promotion classification was not demonstrated.",
  },
  {
    capabilityId: "variant_specific_price_field",
    availability: "PARTIALLY_AVAILABLE",
    commercialInterpretation: "descriptive",
    evidenceNote: "A variant price field is present. A variant price different from the family price was not demonstrated.",
  },
  {
    capabilityId: "sheet_level_stock_integer",
    availability: "AMBIGUOUS",
    commercialInterpretation: "excluded",
    evidenceNote: "The sheet integer changes with the selected color and its unit is unresolved.",
  },
  {
    capabilityId: "variant_matrix_consistency",
    availability: "AMBIGUOUS",
    commercialInterpretation: "excluded",
    evidenceNote: "Variant rows exist, and family 9330 size 4 option 92804 disagrees across color pages acquired one second apart.",
  },
  {
    capabilityId: "variant_stock_integer",
    availability: "AMBIGUOUS",
    commercialInterpretation: "excluded",
    evidenceNote: "Sampled variant rows carried the integer 10, including unavailable rows. That integer is excluded from commercial interpretation.",
  },
  {
    capabilityId: "launch_date",
    availability: "NOT_FOUND",
    commercialInterpretation: "not_applicable",
    evidenceNote: "No launch-date field was established. Novelty order is not a substitute.",
  },
  {
    capabilityId: "verified_sales_ranking",
    availability: "NOT_FOUND",
    commercialInterpretation: "not_applicable",
    evidenceNote: "Popularity order was observed and is not a verified sales ranking.",
  },
];

function declaration(
  registeredSourceId: string,
  seed: ToscaneSeed,
  availability: SourceCapabilityState,
  evidenceNote: string,
): SourceCapabilityDeclaration {
  return {
    declarationVersion: SOURCE_CAPABILITY_DECLARATION_VERSION,
    registeredSourceId,
    capabilityId: seed.capabilityId,
    availability,
    implementationStatus: "not_implemented",
    predictiveValidity: "not_claimed",
    commercialInterpretation:
      availability === "NOT_TESTED" ? "not_applicable" : seed.commercialInterpretation,
    claims: NO_CLAIMS,
    evidenceNote,
  };
}

const TOSCANE_ID = "toscane";

const DECLARATIONS: readonly SourceCapabilityDeclaration[] = MONITOR_SOURCES.flatMap((source) =>
  TOSCANE_SEEDS.map((seed) =>
    source.id === TOSCANE_ID
      ? declaration(source.id, seed, seed.availability, seed.evidenceNote)
      : declaration(
          source.id,
          seed,
          "NOT_TESTED",
          "Not inferred from another retailer's evidence.",
        ),
  ),
);

function assertDeclarations(declarations: readonly SourceCapabilityDeclaration[]): void {
  const sourceIds = MONITOR_SOURCES.map((source) => source.id);
  if (!sourceIds.includes(TOSCANE_ID)) {
    throw new Error("Toscane is not in the Monitor source registry.");
  }
  const seen = new Set<string>();
  for (const item of declarations) {
    const key = `${item.registeredSourceId}:${item.capabilityId}`;
    if (seen.has(key)) throw new Error(`Duplicate capability declaration ${key}.`);
    seen.add(key);
    if (item.implementationStatus !== "not_implemented") {
      throw new Error(`${key} must not claim an implementation.`);
    }
    if (item.predictiveValidity !== "not_claimed") {
      throw new Error(`${key} must not claim predictive validity.`);
    }
    if (item.claims.verifiedSales || item.claims.launchDate || item.claims.inventoryQuantity) {
      throw new Error(`${key} makes a forbidden commercial claim.`);
    }
    if (item.registeredSourceId !== TOSCANE_ID && item.availability !== "NOT_TESTED") {
      throw new Error(`${key} was inferred from another retailer.`);
    }
  }
  for (const sourceId of sourceIds) {
    for (const seed of TOSCANE_SEEDS) {
      if (!seen.has(`${sourceId}:${seed.capabilityId}`)) {
        throw new Error(`Missing capability ${seed.capabilityId} for ${sourceId}.`);
      }
    }
  }
}

assertDeclarations(DECLARATIONS);

export function listSourceCapabilityDeclarations(): readonly SourceCapabilityDeclaration[] {
  return DECLARATIONS.map((item) => ({ ...item, claims: { ...item.claims } }));
}

export function sourceCapability(input: {
  registeredSourceId: string;
  capabilityId: string;
}): SourceCapabilityDeclaration | null {
  return (
    listSourceCapabilityDeclarations().find(
      (item) =>
        item.registeredSourceId === input.registeredSourceId &&
        item.capabilityId === input.capabilityId,
    ) ?? null
  );
}

export function excludeVariantStockInteger(rawInteger: number): {
  commercialInterpretation: "excluded";
  reason: "constant_or_uninterpreted_variant_integer";
  rawInteger: number;
} {
  if (!Number.isInteger(rawInteger)) {
    throw new Error("Variant stock exclusion expects an integer.");
  }
  return {
    commercialInterpretation: "excluded",
    reason: "constant_or_uninterpreted_variant_integer",
    rawInteger,
  };
}

export const EXPERIMENTAL_SHEET_STOCK_FIELD = "prodSheet.params.stock" as const;

/**
 * Bounded internal record for the unresolved sheet integer.
 * This is not acquired by a worker in this gate, and it is not a signal.
 */
export type ExperimentalSheetStockObservation = {
  recordType: "experimental_sheet_stock";
  schemaVersion: 1;
  registeredSourceId: "toscane";
  sourceFieldIdentity: typeof EXPERIMENTAL_SHEET_STOCK_FIELD;
  rawInteger: number;
  selectedColorId: string;
  acquiredAt: string;
  sourceContext: {
    contextId: string;
    colorId: string;
    sheetOptionId: "0";
  };
  semanticStatus: "unresolved";
  verifiedInventoryQuantity: false;
  salesObservation: false;
  customerFacing: false;
  scoringEligible: false;
};

export function experimentalSheetStock(input: {
  rawInteger: number;
  selectedColorId: string;
  acquiredAt: string;
  contextId: string;
}): ExperimentalSheetStockObservation {
  if (!Number.isInteger(input.rawInteger)) {
    throw new Error("Sheet stock must be an integer.");
  }
  if (!Number.isFinite(Date.parse(input.acquiredAt))) {
    throw new Error("Sheet stock acquisition timestamp is invalid.");
  }
  const record: ExperimentalSheetStockObservation = {
    recordType: "experimental_sheet_stock",
    schemaVersion: 1,
    registeredSourceId: "toscane",
    sourceFieldIdentity: EXPERIMENTAL_SHEET_STOCK_FIELD,
    rawInteger: input.rawInteger,
    selectedColorId: input.selectedColorId,
    acquiredAt: input.acquiredAt,
    sourceContext: {
      contextId: input.contextId,
      colorId: input.selectedColorId,
      sheetOptionId: "0",
    },
    semanticStatus: "unresolved",
    verifiedInventoryQuantity: false,
    salesObservation: false,
    customerFacing: false,
    scoringEligible: false,
  };
  assertExperimentalStockIsolated(record);
  return record;
}

export function assertExperimentalStockIsolated(record: ExperimentalSheetStockObservation): void {
  if (record.recordType !== "experimental_sheet_stock") {
    throw new Error("Experimental stock record type is invalid.");
  }
  if (
    record.scoringEligible ||
    record.customerFacing ||
    record.salesObservation ||
    record.verifiedInventoryQuantity
  ) {
    throw new Error("Experimental stock cannot enter scoring or customer intelligence.");
  }
  if (record.semanticStatus !== "unresolved") {
    throw new Error("Sheet stock semantics are unresolved.");
  }
  if (record.sourceFieldIdentity !== EXPERIMENTAL_SHEET_STOCK_FIELD) {
    throw new Error("Experimental stock field identity is not the sheet integer.");
  }
}
