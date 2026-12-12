# Monitor-6 final limitations register

Accepted at M6.8H from the M6.8G audit. A limitation that M6.8 did not retest keeps the result already accepted. Outstanding non-blocking work transfers to Monitor-7. None of these items is a Monitor-6 release blocker.

| ID | Final state | Monitor-7 |
| --- | --- | --- |
| L01 | Recovered. Bonobo family `3612528282037` now has both known colors, `746 VERT KAKI` and `866 NOIR`. The 117-to-116 family change is listing membership: color card `3612528281091` was absent from the December 12 declared count of 133. The failed-family list is empty. | No. The listing-membership explanation stays as accepted evidence. |
| L02 | Partial. Four of the five previously incomplete Bréal families are complete. Color identity `6119` on family `3612515272019` is still unobserved. Non-blocking. | Yes. Residual color identity `6119`. |
| L03 | Static validation passed for 116 Bonobo URLs and 80 Bréal URLs. Live click-through was not run. | Yes. Browser click-through remains outstanding. |
| L04 | The 0.4.2 collector recorded additional color attempts: 18 on Bonobo and 30 on Bréal. Those figures are job aggregates. The per-family cap of four is not verifiable from stored evidence. | Yes. Per-family attempt evidence. |
| L05 | Week-to-week evolution is implemented and fixture-tested. December 12 is still W50 and reused it. No later cycle was run. | Yes. A genuine subsequent weekly cycle. |
| L06 | Official Google-distributed 0.4.1 installation and connection remain PASS. Live December 12 QA used the unpacked 0.4.2 package. The 0.4.2 ZIP is prepared for the existing listing and is not submitted by this gate. | Yes. Store installation of 0.4.2 after the CTO upload, including any connection check on that published package. |
| L07 | Browser telemetry is recorded for both December 12 jobs. Older 0.4.1 jobs remain unrecorded. Absence is not zero. | No. The unrecorded historical jobs stay unrecorded. |
| L08 | Listing and popularity are recorded. Bonobo popularity is a measured zero because the retailer did not provide a ranking. Bréal popularity was accepted at denominator 105. | No. |
| L09 | Additional color telemetry is recorded as the aggregates 18 and 30. | The per-family gap is L04. |
| L10 | Acquisition duration is recorded as the sum of collector page-open intervals: Bonobo 61485 ms, Bréal 56093 ms. Bréal’s displayed 5 minutes 10 seconds is the job window, a separate measurement. AI calls are `NOT_RECORDED`. Network traffic is `NOT_RECORDED`. | No. These tokens stay as qualified. |
| L11 | Cache Cache end-to-end acquisition was not run. The CTO postponed live validation to a tester in Paris. | Yes. |
| L12 | Not retested in M6.8. The accepted result stands: the current customer results path supports range-based maximum-price qualification. The unused SQL price predicate limitation remains. No migration. | Yes. The retained SQL predicate limitation. |
| L13 | Second independent Shopify retailer validation was not started. | Yes. |
| L14 | The 0.4.2 QA build finished both assigned collections. Idle presentation was not rechecked. The earlier local implementation remains accepted. | Yes. Idle presentation on the published package. |
| L15 | PostgreSQL integration tests stay `CTO_DEFERRED_NOT_RUN`. Not a release blocker. | Yes. Only if the CTO later authorizes them. |
| L16 | Not retested in M6.8. The accepted Shopify category display-name implementation stands. | No new defect. Presentation confirmation on a later Shopify cycle can ride with L13. |
| L17 | Deferred. The revised dataset-level design remains. No schema change was authorized. The December 12 runs did not replace W50. | Yes. Immutable dataset supersession. |
| L18 | Not exercised by the December 12 browser jobs. The accepted implementation stands: a completed Shopify collection JSON walk can serve V2, and Bestseller HTML is still fetched. | No. A later Shopify cycle can observe it. It is not reopened. |
| L19 | Not exercised by these browser jobs. The accepted bounded Shopify worker continuation stands. | No. It is not reopened. |
| L20 | `weeklyEvidence` is absent on both December 12 jobs, which means the completion-time cutoff. Historical jobs remain readable. The 96-reference reader limit remains the accepted fail-closed behavior and was not retested. | No. |
| L21 | Bonobo 116 analyzed and 0 failed. Bréal 80 analyzed and 0 failed. This matches the visual QA. Previously accepted Shopify count behavior is not reopened. | No. |
| L22 | Cached metadata enrichment stays implemented at read time. Weekly rows were not rewritten. | No. |

## Transferred to Monitor-7

- L02 residual Bréal color identity `6119`.
- L03 live canonical click-through.
- L04 per-family recovery-attempt evidence.
- L05 a weekly cycle after W50.
- L06 published 0.4.2 installation after the CTO uploads the prepared ZIP to listing `iddklmkangpkoodmhmkhkeogimaahnoc`.
- L11 Cache Cache live validation in Paris.
- L12 retained unused SQL price predicate. No migration is authorized by this transfer.
- L13 a second independent Shopify retailer.
- L14 idle presentation on the published assistant.
- L15 PostgreSQL integration testing, still deferred until the CTO authorizes it.
- L17 immutable dataset supersession. No schema change is authorized by this transfer.

L01, L07, L08, L09, L10, L16, L18, L19, L20, L21, and L22 stay closed on the results above. L16, L18, and L19 were not retested in M6.8, and their previously accepted results remain the record.
