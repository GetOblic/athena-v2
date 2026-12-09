# Weak Signal Intelligence V2 — Evidence Foundation

Gate WSI-2 establishes contracts for individual-retailer evidence. It does not acquire pages, detect signals, score products, or compare retailers. Existing Monitor execution and the V1 Bestseller Score stay in place.

## Boundaries

Universal evidence (`observationContract`, `evidenceResolution`, `validationMaturity`) knows sources, entities, fact types, timestamps, provenance, and caller-controlled comparison. It does not know retailer markup or fashion commercial meanings.

Fashion evidence (`fashionEvidence`, `fashionSignalRegistry`) names apparel entities and thirty signal definitions in six families. A definition is not a detector. Every definition is `DEFINED`, at maturity S0 on each validation dimension, and ineligible for scoring.

Source declarations (`sourceCapabilities`) record what a registered source has actually shown. Toscane's declaration follows the WSI-1 and WSI-1B evidence. Other registered retailers stay `NOT_TESTED`. Field availability, implementation status, and predictive validity are separate.

## Observation

Schema version 1. One document is one acquired fact: registered source, entity type and key, fact type, typed value, source locator, acquisition context, coverage context, extraction methodology, and provenance. There is no raw response body and no open-ended attribute bag.

A variant key is the source variant id inside its family and color. A displayed size or color label is not that key. `hidden` is selection state and is not an availability value. An absent variant row is `NOT_OBSERVED`; an explicit unavailable marker is `UNAVAILABLE`.

Timestamps stay distinct:

- `acquiredAt` is the source acquisition and is immutable.
- `firstObservedAt` is the first time Athena retained that evidence.
- `reusedAt` is a later reuse.
- `executionAt` is the surrounding run.

Reuse copies the document and fills the later times. It does not allocate a new acquisition time.

## Resolution

`resolveObservations` compares facts only when the registered source, entity, fact type, and compatibility group match. The caller passes `maximumSeparationMs`. There is no built-in window.

Contradictions inside that bound return `CONFLICTING`, with every observation id and both values retained. No rule picks the latest, the selected-color page, the available state, or the unavailable state. The same source repeating the same value stays `OBSERVED` and `uncorroborated`.

A wider gap returns `SEQUENTIAL` and is not a simultaneous conflict. Missing context, mixed entities, mixed sources, or a missing window return `UNRESOLVED`. Cross-source corroboration is a classification only. This resolver does not merge retailers.

## Availability summaries

A percentage exists only for a source-established variant universe with no unobserved slots. Conflicting and unknown slots widen an observed unavailability range. They are not sell-through, a sales rate, a confidence interval, or inventory depletion. A listing's available-size count is a color-level aggregate and cannot replace a variant state. A confirmed loss or recovery requires two comparable, explicit, non-conflicting endpoints.

## Merchandising

Listing cards keep the canonical sort (`DEFAULT`, `POPULARITY`, `NOVELTY`) and the source-native sort id. Position derivations are pure functions over cards the caller already holds. They do not paginate. Incomplete prior pages withhold an absolute position. Incomplete coverage withholds top-N representation. A color-card position is not a unique-family rank. Popularity position is not sales. Novelty position is not a launch date.

## Signals and maturity

The registry has exactly thirty definitions: assortment 5, availability 6, merchandising 7, pricing 6, lifecycle 4, product 2. Technical, commercial, and predictive maturity are independent. S3 and S4 require named evidence and are not assigned. V1 assortment scoring remains the legacy Bestseller Score, methodology version 1, outside this registry and without a new predictive claim.

## Experimental sheet stock

The Toscane sheet integer can be recorded as an experimental document with its field name, raw integer, selected color, acquisition time, and `unresolved` status. It is not inventory, sales, a customer signal, or a scoring input. The constant variant integer 10 is excluded from commercial interpretation. This gate does not acquire that field.

## Persistence without a database design

The evidence document is the storage contract. A future store can append those documents under `observationId` and recompute resolution at read time from the stored documents plus a caller-supplied window. Reuse is another timestamp on the same acquisition, not a second fact. Content identity excludes reuse and execution times, so a repeated run can point at the original document.

That document can later sit in a JSON column, an object file, or a row whose columns match these fields. Choosing among those is a persistence decision. This gate does not open a migration, name a table, or write to Supabase.

## Left for WSI-3

- Where evidence documents are stored, and how observation identities are allocated.
- Which `DEFINED` signals get a detector first. None are implemented here.
- How production acquisition records selected-color context without treating one color page as the variant matrix.
- The caller-chosen comparison window for each detector. It must not become a hidden global default.
- How listing coverage will record fetched pages once pagination exists.
- When a reference price or a variant price is a demonstrated difference rather than a present field.
- Whether the experimental sheet integer is ever retained outside internal evidence.
- Cross-retailer confirmation remains outside V2.
