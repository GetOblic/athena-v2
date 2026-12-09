# WSI-3B — Acquisition economics and frequency

Gate WSI-3B sets the Fashion & Apparel planning default at one source acquisition per retailer per week. It does not migrate a database, change the running worker, or add a scheduler.

Jonathan's commercial judgment, accepted by the orchestrator, is that weekly monitoring meets ModEcran's objectives. Weekly is the initial default for this industry. It is a source setting, not a universal intelligence rule.

The current worker constant remains `ATHENA_MONITOR_FRESHNESS.productObservationMs` at 24 hours and `categoryDiscoveryMs` at 7 days. This gate does not edit that constant.

## Operating rules

One autonomous public acquisition of a registered source serves every authorized customer scope that monitors that source. Customer count does not multiply source requests, evidence documents, or verification rows. Organization-private analysis, configuration, and recommendations stay outside the shared evidence and are not sized here.

Each source keeps its own cadence, weekday, and acquisition window. The Fashion & Apparel default is weekly. The weekday and the clock window are chosen when the source is configured. Actual `acquiredAt` is stored on every new evidence document and on the acquisition manifest. The scheduled window is stored beside it. Comparison continues to use the caller-supplied separation bound from WSI-2. This gate does not install a hidden seven-day window.

A completed week with matching content hashes is an unchanged commercial state. A missed week is an acquisition manifest with status `MISSED`, no resource verification, and no invented observation. A partial week is status `PARTIAL` and cannot feed a signal that requires complete coverage. Those three outcomes stay distinct.

No adaptive cadence, no extra scheduling process, and no high-frequency collector are introduced here.

## What one weekly pass acquires

Primary profile for a Fashion & Apparel source, using Toscane on 9 December 2026 as the only measured catalog:

| Request | Count | Basis |
|---|---:|---|
| Sitemap `sitemap_FR-FR.xml` | 1 | Measured. 84,798 bytes. 616 URLs. |
| Color pages (`-p-…-coul-….htm`) | 410 | Measured sitemap count. 359 families. Mean 1.14 colors per family. |
| Listing pages already fetched | 7 | Measured responses for five `-c-` categories, nouveautés, and one collection. |
| Linked second pages, not fetched | 2 | Pagination on pantalons and tee-shirts exposes page 2. |
| Remaining category and selection entry points | 11 | Estimate. Sitemap has 12 categories and 6 selections. Seven entry points were fetched. The other eleven are planned at one page each. Their page depth is unknown. |
| **Primary requests per cycle** | **431** | |

Excluded from the primary request count, by signal-driven minimization:

- 91 color-filtered `-cl-` listing URLs. Category listings already carry the color cards.
- A second and third listing walk for `tri=ventes` (Popularité) and `tri=news` (Nouveautés sort). `POPULARITY_POSITION` and `NOVELTY_POSITION` stay defined and unfed until a source configuration adds those walks. On this catalog shape that is about 40 extra listing requests per week, still once per source.
- Raw HTML, images, and the experimental sheet `stock` integer. The integer remains unresolved and is not in the storage totals.

Product HTML on the 13 fetched color pages is 167,165 to 337,108 bytes, median 255,465. Listing HTML on the seven fetched pages has median 209,726 bytes. Those responses are extracted and dropped. They are not the retained record.

## Signal frequency

Labels describe what a weekly sample can support. They are structural. No signal has a measured transition rate: the reconnaissance is one day. Empirical weekly churn below is a planning assumption, not an observed frequency.

A weekly sample does not show events between the two acquisition timestamps. Loss, recovery, a price path, a rank path, and a promotion that opens and closes inside that gap are unobserved. The gap is not filled by inference. Exact replenishment dates, sales velocity, and continuous availability are not outputs of any of the thirty definitions.

| Signal | Family | Weekly sample | Temporal blind spot |
|---|---|---|---|
| `COLOR_BREADTH` | Assortment | SUFFICIENT | The count is the count at `acquiredAt`. Colors added and withdrawn during the week are unobserved. |
| `COLOR_EXPANSION` | Assortment | PARTIALLY_SUFFICIENT | A color present on the later comparable week is an expansion across that interval. The day it appeared is unknown. An addition that reversed before the next week is invisible. |
| `COLOR_CONTRACTION` | Assortment | PARTIALLY_SUFFICIENT | A missing color on a later complete week is a contraction across the interval. A temporary removal that was restored inside the gap is invisible. A missed week is not a contraction. |
| `VARIANT_BREADTH` | Assortment | SUFFICIENT | Breadth is the established variant universe at that acquisition. One selected-color page still does not establish the whole family universe; that limit is coverage, and it is unchanged by waiting a week. |
| `SIZE_RANGE_EVOLUTION` | Assortment | PARTIALLY_SUFFICIENT | The size identity set can be compared at two weekly endpoints. Intermediate size-range edits are unobserved. |
| `OBSERVED_UNAVAILABILITY` | Availability | SUFFICIENT | The marker is explicit at `acquiredAt` only. It does not say the variant was unavailable for the surrounding days. |
| `AVAILABILITY_LOSS` | Availability | PARTIALLY_SUFFICIENT | A variant that is explicitly available on one week and explicitly unavailable on the next comparable week shows a loss across the open interval. A loss that is restored before the next week is not detectable. The instant of the loss is not known. |
| `AVAILABILITY_RECOVERY` | Availability | PARTIALLY_SUFFICIENT | The same interval limit as loss. A recovery date inside the week is not known. A newly present row after an absence is still not a recovery. |
| `REPEATED_AVAILABILITY_CYCLES` | Availability | PARTIALLY_SUFFICIENT | Three weekly instants can alternate. Cycles that complete inside a week are not in the series. The number and duration of cycles inside the gaps are not recoverable. No repeated series exists yet, so the rate of weekly alternation is not established. |
| `PERSISTENT_UNAVAILABILITY` | Availability | PARTIALLY_SUFFICIENT | Explicit unavailability at each weekly instant supports persistence of the samples. Flicker back to available between those instants is unobserved, so the samples do not show an unbroken unavailable spell. |
| `COLOR_AVAILABILITY_PRESSURE` | Availability | SUFFICIENT | The share is computed for the variant universe established at that acquisition. It is not a weekly average and not a sell-through rate. |
| `DEFAULT_POSITION` | Merchandising | SUFFICIENT | Position under the default sort at `acquiredAt`. Movement during the week is unobserved. The primary pass does acquire this sort. |
| `POPULARITY_POSITION` | Merchandising | SUFFICIENT | Same point-in-time reading, for the popularity sort at the moment it is fetched. The primary request profile does not fetch that sort. The commercial meaning of `tri=ventes` remains unresolved from WSI-1. |
| `NOVELTY_POSITION` | Merchandising | SUFFICIENT | Position under the novelty sort at `acquiredAt`. It is not a launch date. The primary request profile does not fetch that sort. |
| `POSITION_IMPROVEMENT` | Merchandising | PARTIALLY_SUFFICIENT | Comparable only for the same sort, scope, and card identity. The move is the difference of two weekly positions. The path between them, and the day of the move, are unobserved. |
| `POSITION_DETERIORATION` | Merchandising | PARTIALLY_SUFFICIENT | Same interval limit as improvement. |
| `POSITION_PERSISTENCE` | Merchandising | PARTIALLY_SUFFICIENT | The same position at successive weekly samples supports persistence of those samples. Within-week reordering that returns to the same slot is unobserved. |
| `COLLECTION_MEMBERSHIP` | Merchandising | SUFFICIENT | Membership is observed on the selection page acquired that week. Membership during the rest of the week is unobserved. |
| `SELLING_PRICE` | Pricing | SUFFICIENT | The price is the price at `acquiredAt`. Intra-week prices are unobserved. |
| `REFERENCE_PRICE_RELATIONSHIP` | Pricing | SUFFICIENT | The relationship is between the two amounts present at that acquisition. A zero or empty reference remains not a markdown. |
| `PRICE_REDUCTION` | Pricing | PARTIALLY_SUFFICIENT | A lower selling price on a later comparable week is a reduction across the interval. The change date and any intermediate prices are unknown. A reduction that was reversed before the next week leaves no reduction. |
| `PRICE_INCREASE` | Pricing | PARTIALLY_SUFFICIENT | Same interval limit as a reduction. |
| `PROMOTIONAL_PERSISTENCE` | Pricing | PARTIALLY_SUFFICIENT | The same pictogram identity at successive weekly samples supports persistence of those samples. Removal and return inside the gap are unobserved. What the pictogram means commercially is still unresolved. |
| `PRICE_RESTORATION` | Pricing | NOT_YET_ESTABLISHED | Restoration requires a reduced price to be present on an intervening sample. A promotion that starts and ends between weekly runs never enters the series. No multi-week price series has been retained, so it is not established that Toscane promotions last long enough to intersect a weekly window. |
| `FIRST_OBSERVED` | Lifecycle | SUFFICIENT | The value is the first retained acquisition timestamp. With a weekly cadence that timestamp falls on the scheduled run. Appearance during the preceding interval is earlier than this timestamp by an unknown amount up to one cycle. It is not a launch date. |
| `OBSERVED_LONGEVITY` | Lifecycle | SUFFICIENT | The span runs from the first retained acquisition to the latest comparable one. Resolution equals the cadence. Time on sale before the first acquisition is outside the span. A reuse timestamp does not extend it. |
| `NO_LONGER_OBSERVED` | Lifecycle | PARTIALLY_SUFFICIENT | Requires a later week whose coverage is complete. Absence is across that interval. Disappearance and return inside the gap are invisible. A missed or partial acquisition is not absence. |
| `REAPPEARANCE` | Lifecycle | PARTIALLY_SUFFICIENT | Requires a comparable complete-scope absence between two acquisitions. A coverage gap or a missed week is not that absence. |
| `COMPOSITION_EVOLUTION` | Product | SUFFICIENT | The text difference is between two comparable acquisitions. An edit that reverted during the week is unobserved. Formatting changes remain alternative explanations. |
| `DESCRIPTION_EVOLUTION` | Product | SUFFICIENT | Same reading as composition. |

None of the thirty definitions is `INSUFFICIENT` for a weekly cadence. Each definition is a point in time, a pair of comparable acquisitions, a run of comparable acquisitions, or a span between retained acquisitions. Weekly acquisitions can supply those inputs. The partial and not-yet-established rows are the places where a commercial reading would need events the week does not contain.

## Retained records

Three records, and no response body.

1. **Evidence document.** The WSI-2 observation. Written when the fact's content identity is new. A categorical document in the contract shape is 991 bytes compact and 1,051 bytes pretty. Planning uses 1,051 bytes. A description document at the measured median text length of 764 characters (13 pages, range 646–1,099) is 1,723 bytes. A composition document at a 120-character fiber value is 1,079 bytes. The fetched composition windows were 222–240 characters including the heading, so composition bytes can sit about 100 bytes higher per document.
2. **Resource verification.** One compact row per fetched color page or listing page on each successful cycle after the baseline. Planning size 480 bytes. It carries the acquisition id, the resource key, the actual `acquiredAt`, the scheduled weekday and window, the outcome (`MATCHED` or mixed), and the content hash. Unchanged facts do not get a second evidence document.
3. **Acquisition manifest.** One row per source per scheduled cycle, including a miss. Planning size 385 bytes. Status is `COMPLETED`, `PARTIAL`, or `MISSED`.

Content identity ignores reuse time and execution time, as in WSI-2. A later customer run points at the original acquisition. It does not allocate a new `acquiredAt` and it does not write another source request.

### Fact slots checked on the primary pass

Counts below are Toscane-class. Family and color-page counts are measured. Variant rows and listing cards are estimates.

| Class | Slots | How counted | Planning churn per week |
|---|---:|---|---:|
| Description | 359 | One per family. Text length measured on 13 pages. | 2% |
| Composition | 359 | One per family. | 2% |
| Other stable facts | 1,948 | Color set, family presence, variant set, size range, color presence. | 2% |
| Price, reference, promotion | 1,077 | Three family-level facts. | 8% |
| Variant availability | 2,050 | 410 color pages × median 5 size rows on the 13-page sample. The sample mean is 8.5 and is biased toward large size runs. | 15% |
| Default-sort listing position | 410 | One card per sitemap color page, one category. Card repetition across categories was not censused. | 40% |
| **Slots checked** | **6,203** | | |

Churn rates are planning assumptions. One snapshot cannot measure them. Collection-membership documents are omitted; the six selection pages are already inside the 431 requests, and their card counts are not censused (the two fetched selections showed 1 and 7 cards).

If variant rows followed the 13-page mean instead of the median, availability slots would be about 3,500 rather than 2,050. That upper estimate adds on the order of 13 MB of payload per site per year at the 15% churn assumption. It is not the primary total.

## Annual projection, 52 cycles

Formulas for one Toscane-class source:

- Source requests = 431 × 52 = **22,412**.
- Cold evidence documents in week 1 = 6,203.
- Later evidence documents = slots × churn × 51 = **31,160**.
- Evidence documents in the year = **37,363**.
- Resource verifications in weeks 2–52 = 430 resources × 51 = **21,930**.
- Manifests = **52**.
- Database writes = 37,363 + 21,930 + 52 = **59,345**.

Payload bytes, one source, one year:

| Component | Bytes | Share |
|---|---:|---|
| Categorical evidence documents, 35,913 × 1,051 | 37,744,563 | Measured document shape. Document count uses estimated churn. |
| Description and composition documents | 2,031,450 | Text lengths as above. |
| Verification metadata, 21,930 × 480 | 10,526,400 | Compact row shape. |
| Manifests, 52 × 385 | 20,020 | Includes the row that distinguishes a miss. |
| **Retained payload** | **50,322,433** | **48.0 MiB** |

Listing evidence is the position subset of that payload: 8,774 position documents, 9,221,474 bytes (8.8 MiB), plus 20 listing-page verifications × 51 × 480 = 489,600 bytes. It is already inside the 48.0 MiB.

Index overhead is not measured on a loaded table. Planning allowance is 0.35 × payload = **16.8 MiB** per source per year, for indexes on source, entity, fact, acquisition time, and content hash. PostgreSQL heap and TOAST overhead above the JSON payload is not measured and is not added.

Rewriting all 6,203 slots on all 52 weeks would store 322,556 full documents per source. The change-based year stores 37,363 full documents and 21,930 verification rows.

Transfer that is not retained, extrapolated from the 13-page median to 410 color pages: about 104.7 MB of product HTML per cycle, about 5.07 GiB per source per year. Listing HTML is additional and smaller. The worker reads it and discards it.

### Scale

Every figure scales with monitored websites because acquisition is source-level. It does not scale with customers. The 10, 50, and 100 columns multiply the Toscane-class source. No other retailer has been measured. A larger catalog moves these numbers in proportion to its color pages, listing pages, and variant rows.

| Websites | Annual source requests | Annual database writes | Retained payload | Index allowance (estimate) | Verification payload | Listing-position payload | Worker ceiling per week |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 22,412 | 59,345 | 48.0 MiB | 16.8 MiB | 10.0 MiB | 8.8 MiB | 2.4 h |
| 10 | 224,120 | 593,450 | 480 MiB | 168 MiB | 100 MiB | 88 MiB | 24 h |
| 50 | 1,120,600 | 2,967,250 | 2,400 MiB | 840 MiB | 502 MiB | 440 MiB | 120 h |
| 100 | 2,241,200 | 5,934,500 | 4,799 MiB | 1,680 MiB | 1,004 MiB | 879 MiB | 239 h |

Worker ceiling uses the existing request timeout of 20 seconds and the existing concurrency of 1. It is a configured upper bound, not an observed latency. WSI-1 did not record request timings. There is no politeness delay in the worker defaults.

One source at that ceiling takes 431 × 20 seconds = 2.39 hours, inside the existing 6-hour execution deadline. One hundred sources at that ceiling take 239 hours in the week. A single worker running continuously supplies 168 hours. One hundred Toscane-class sources fit that one worker when the average request, including any later politeness gap, stays at or below 14 seconds (43,100 requests × 14 seconds = 167.6 hours). Source-specific weekdays spread the runs through the week. They do not raise concurrency. This gate does not add a worker.

### Daily sensitivity

Daily acquisition is not the operating model. Request volume at 365 cycles, same 431 requests, same Toscane-class catalog:

| Websites | Annual source requests at a daily cadence |
|---:|---:|
| 1 | 157,315 |
| 10 | 1,573,150 |
| 50 | 7,865,750 |
| 100 | 15,731,500 |

Daily storage is not projected. Intra-week change rates are unobserved. Verification rows would scale with the number of cycles. Change documents would not scale by the same factor, and the factor is unknown.

One hundred customers of one hundred shared sources stay at 2,241,200 source requests per year under the weekly model. Multiplying by customers would plan 224 million requests for the same public pages.

## Configuration shape

A later gate can store this on the registered source. This gate does not add the column or the scheduler.

- `cadence`: `weekly` for Fashion & Apparel. Other industries choose their own value.
- `weekday`: the target day of the comparable observation.
- `windowStart`, `windowEnd`, `timezone`: the target clock window.
- Manifest fields already described: scheduled window, actual start and finish, status, request count, coverage.

Detectors keep a caller-supplied comparison window. A Thursday slip after a Wednesday target remains comparable only when the caller accepts the actual separation. The slip does not rewrite `acquiredAt` onto the nominal weekday.

## Boundaries

- No migration, no production write, no change to freshness constants, no new worker, no adaptive frequency.
- Sheet `stock` stays experimental and out of the totals.
- Popularity and novelty listing walks stay out of the primary request count until a source asks for them.
- Cross-retailer comparison stays out of V2.
- Organization-private scoring and recommendations are not in these bytes.

```text
MONITOR_5_GATE_WSI_3B_STATUS=READY_FOR_REVIEW
PRIMARY_CADENCE=WEEKLY
CYCLES_PER_YEAR=52
SCOPE=SOURCE_NOT_CUSTOMER
REFERENCE_CATALOG=TOSCANE_2026-12-09
MEASURED_COLOR_PAGES=410
MEASURED_FAMILIES=359
PRIMARY_REQUESTS_PER_CYCLE=431
ANNUAL_REQUESTS_PER_SOURCE=22412
ANNUAL_WRITES_PER_SOURCE=59345
ANNUAL_PAYLOAD_BYTES_PER_SOURCE=50322433
INDEX_OVERHEAD=ESTIMATE_0.35
CHURN=ESTIMATE
DAILY_CADENCE=SENSITIVITY_ONLY
MIGRATION=NO
PRODUCTION_CHANGED=NO
```
