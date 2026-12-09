# WSI-4A — Deferred capability backlog

WSI-2 remains the evidence foundation. Its thirty signal definitions stay `DEFINED`, at maturity S0, and outside scoring. WSI-1 reconnaissance and `architecture/WSI_3B_ACQUISITION_ECONOMICS.md` stay the measurement record. This note does not replace them.

The approved V2 store is one table, `athena_monitor_weekly_indicators`. A weekly cycle retains five indicators for categories selected by eligible active customers:

1. Color and pattern breadth (`COLOR_BREADTH`).
2. Assortment evolution, as the source variant-identity set (`VARIANT_BREADTH`, `SIZE_RANGE_EVOLUTION`).
3. Variant availability (`OBSERVED_UNAVAILABILITY`), including `UNKNOWN` and `CONFLICTING`.
4. Popularity positioning (`POPULARITY_POSITION`) from `tri=ventes`, per category.
5. Price evolution (`SELLING_PRICE`, and a reduction or increase only across two complete observed cycles: `PRICE_REDUCTION`, `PRICE_INCREASE`).

Those definitions are not promoted. No collector runs for any other definition. Experimental sheet stock, novelty order, composition, description, cross-sell, and AI enrichment stay out. There is no new composite reading and no scheduler.

## V3 / V4 backlog

No implementation and no recurring collection:

| Signal | Family | Later reading |
|---|---|---|
| `COLOR_EXPANSION` | Assortment | V3, once a complete color-set diff is retained on its own |
| `COLOR_CONTRACTION` | Assortment | V3, same limit; a partial week is not a contraction |
| `AVAILABILITY_LOSS` | Availability | V3, only after two explicit non-conflicting endpoints |
| `AVAILABILITY_RECOVERY` | Availability | V3 |
| `REPEATED_AVAILABILITY_CYCLES` | Availability | V4, needs a longer explicit series |
| `PERSISTENT_UNAVAILABILITY` | Availability | V4 |
| `COLOR_AVAILABILITY_PRESSURE` | Availability | V3, after a source-established variant universe |
| `DEFAULT_POSITION` | Merchandising | V3 |
| `NOVELTY_POSITION` | Merchandising | V3; `tri=news` is not fetched |
| `POSITION_IMPROVEMENT` | Merchandising | V3, same sort and same category only |
| `POSITION_DETERIORATION` | Merchandising | V3 |
| `POSITION_PERSISTENCE` | Merchandising | V4 |
| `COLLECTION_MEMBERSHIP` | Merchandising | V3 |
| `REFERENCE_PRICE_RELATIONSHIP` | Pricing | V3 |
| `PROMOTIONAL_PERSISTENCE` | Pricing | V4 |
| `PRICE_RESTORATION` | Pricing | V4, needs an intervening reduced sample |
| `FIRST_OBSERVED` | Lifecycle | V3 |
| `OBSERVED_LONGEVITY` | Lifecycle | V3 |
| `NO_LONGER_OBSERVED` | Lifecycle | V3; a missed or partial cycle is not absence |
| `REAPPEARANCE` | Lifecycle | V3 |
| `COMPOSITION_EVOLUTION` | Product | V4 |
| `DESCRIPTION_EVOLUTION` | Product | V4 |

Cross-retailer market intelligence stays outside this backlog and outside V2.
