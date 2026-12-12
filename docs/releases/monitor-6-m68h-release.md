# Monitor-6 M6.8H final commercial freeze

Orchestrator acceptance of the M6.8G audit is recorded here. M6.8G passed with no release blocker. This commit adds that record and the final limitations register. It does not change accepted runtime source.

- Accepted frozen source: `69690eda3f0df6553d455912c3473e479f385f6d`
- Parent of that source: `b5d01f761e2d4ca22e0f52f8a858ee35d3ed2b37`
- Branch: `session/20261210-monitor-6`
- Production build, unchanged: `Z9_5oTJEtSjlj5Jxa-f2m`
- Public URL: `https://athena-v2.getoblic.com`
- Accepted regression baseline: 700/700 PASS
- This gate does not rerun the suite
- Limitations register: `docs/releases/monitor-6-m68h-limitations.md`

No migration. No production SQL. No web rebuild. No worker rebuild. No process restart. No Chrome Web Store submission.

GitHub synchronization fast-forwards `origin/v3-development` to this documentation commit. The parent is the accepted frozen source. There is no force push. The separate checkout `/Users/laurentcohen/Athena/athena-v3-development` is not updated. The untracked prepared file `docs/releases/monitor-6-m65d7-w50-recovery.sql` stays untracked. Its SHA256 remains `834aca7a1b4b632406d7e8df11538103601733e3263b28f9ea2e06c5fda4aa11`.

## Commercial extension 0.4.2

The Chrome Web Store ZIP is built from the commercial directory that is byte-identical to the live-validated unpacked QA package `prototype/monitor/chrome-companion/dist/athena-browser-assistant-0.4.2-qa`. All twelve package files match, including `background.js`, `bridge.js`, `content.js`, `popup.js`, and `presence.js`.

- Path: `/Users/laurentcohen/Athena/athena-v3-monitor-6/prototype/monitor/chrome-companion/dist/athena-browser-assistant-0.4.2-commercial.zip`
- Bytes: 264798
- SHA256: `b8dd13e0b0a11903c62d7796692c630006ae8d298e5557858c1e47d8f1d28453`
- Manifest version: 0.4.2
- Protocol version: 1
- Name: Athena Browser Assistant
- Athena origin: `https://athena-v2.getoblic.com/*` only
- Permissions: `alarms`, `storage`, `scripting`
- Host permissions: the production origin plus `bonoboplanet.com`, `www.bonoboplanet.com`, `breal.net`, `www.breal.net`, `cache-cache.fr`, and `www.cache-cache.fr`
- Icons match `prototype/monitor/chrome-companion/branding/icons`
- No `key` field
- No localhost, loopback, `activeTab`, or development collection commands

Those permissions and hosts are the same set as the published 0.4.1 package. The published ZIP is unchanged:

`prototype/monitor/chrome-companion/dist/athena-browser-assistant-0.4.1-commercial.zip`

SHA256 `0ef368932f7e16eed70c8cc994a74840bea7379042caef83128ed0c0698bdcbc`. Manifest version 0.4.1. No embedded key.

The CTO uploads the 0.4.2 ZIP to the existing listing `iddklmkangpkoodmhmkhkeogimaahnoc`. This gate does not create a listing and does not submit the package.

## Accepted M6.8G audit

M6.8G was read-only. Bonobo functional QA passed. Bréal functional QA passed. Cache Cache live validation is postponed to a tester in Paris and moves to Monitor-7.

### Bonobo

Monitor `93167980-dbe7-4a8b-9693-941ffc1a7ae8`.

Execution `b2488101-0d2a-4d0f-a834-ea9e2b8f33b1`, completed December 12, 2026, 11:51:12 CTO local time. Previous execution `71f1f0d0-773a-45cc-b2e6-957c1838fc13`.

| | December 10 | December 12 |
| --- | --- | --- |
| Families | 117 | 116 |
| Variant rows | 671 | 672 |
| Families with complete color evidence | 116 | 116 |
| Listing color cards | 134 | 133 |

The family that left the listing is `3612528281091`, the cotton velvet dress in MARRON FONCÉ (`3713`). The failed-family list is empty, so this is not an extraction failure. That family remains the W50 private indicator last written on December 10. The December 12 execution did not replace it.

Family `3612528282037` was the incomplete family and is still in the new execution. Known colors are `746 VERT KAKI` and `866 NOIR`. December 10 observed `866` only, with 5 variant rows. December 12 observed both, with 10 variant rows. The previously missing color is now observed, and no known color is missing. The swatch URL is not stored.

### Bréal

Monitor `80464ef1-f900-461d-b69b-39b9b797c7d7`.

Execution `8c139eab-4690-4178-983c-0b3bbe3a43cd`, completed December 12, 2026, 16:49:32 CTO local time. Previous execution `e023de27-7ff2-4588-9abb-649382bf6d3b`.

| | December 10 | December 12 |
| --- | --- | --- |
| Families | 80 | 80 |
| Variant rows | 504 | 537 |
| Families with complete color evidence | 75 | 79 |
| Listing and popularity denominator | 105 | 105 |

Membership changed inside the same family count. `3612513282010` (NOIR) was in the December 10 execution and remains the W50 indicator. `3612512291013` (VIOLET CLAIR) is in the December 12 execution and is not in W50. W50 was reused, not rewritten.

| Family | Known colors | December 10 observed | December 12 observed | Variant rows |
| --- | --- | --- | --- | --- |
| `3612511272029` | 3061 VERT CLAIR, 4897 VERT KAKI | 4897 | both | 6 → 12 |
| `3612511282028` | 4847 BEIGE, 5468 TAUPE | 5468 | both | 5 → 10 |
| `3612518292010` | 5045 NOIR, 5448 ROSE | 5045 | both | 5 → 10 |
| `3612519291009` | 301 BLEU FONCÉ, 622 VERT KAKI, 3507 BLEU FONCÉ, 5494 VERT KAKI | 301, 3507, 5494 | all four | 12 → 16 |
| `3612515272019` | 5465 BLANC, 5529 BLANC, 5932 MARRON, 6114 GRIS, 6115 BLANC, 6119 BLANC, 6145 MULTICOLORE | 5932, 6114, 6115, 6145 | all except 6119 | 24 → 36 |

Identical BLANC labels stayed distinct ids. Color identity `6119` is still unobserved. Swatch URLs are not stored, so the audit cannot say whether that color had a usable URL, failed, or was left after the attempt cap. This residual is non-blocking and transfers to Monitor-7.

### Browser acquisition economics

Both December 12 jobs were collected by extension 0.4.2 on protocol and economics version 1. The December 10 jobs were 0.4.1 and have no `browserAcquisition` object. That absence is not a zero. Server acquisition economics are absent, so server HTTP is `NOT_APPLICABLE`.

| | Bonobo | Bréal |
| --- | --- | --- |
| Listing attempts | 3 | 2 |
| Popularity attempts | 0, measured. The retailer did not provide a ranking. | 2, measured. Ranking accepted, denominator 105. |
| Product-page attempts | 133 | 105 |
| Additional color-page attempts | 18 | 30 |
| Collector fetches | 154 | 139 |
| Retries | 0, measured | 0, measured |
| Confirmed reuse | 158 already-observed colors | 176 already-observed colors |
| Navigation sum | 154 | 139 |
| Acquisition duration | 61485 ms | 56093 ms |

`confirmedReuse` counts colors already seen. It is not listing-page reuse. `familiesReused` is 0 on both jobs.

The additional-color counters are job totals. Per-family attempt counts are not stored, so the four-page cap is verified only as an aggregate. It is not verified family by family.

`acquisitionDurationMs` is the sum of collector page-open intervals. It is not the displayed job duration and it is not network time. Bréal’s displayed duration of 5 minutes 10 seconds matches the stored job window. On the browser channel, `executionDurationMs` is `NOT_RECORDED`. `networkTraffic` is `NOT_RECORDED` because images, scripts, and other browser requests are not observed. AI calls are `NOT_RECORDED` because the browser record does not contain them and server economics are absent. A stored `0` is a measured zero. These jobs do not store an AI-call zero.

### Evidence, links, and provenance

Weekly evidence is unchanged: 864 public rows, 199 private rows, 12 finalized manifests, and 12 complete manifests. No weekly row was created or updated after the December 11 freeze. The December 12 runs reused 2026-W50.

Pamela Scott manifest `b1b0410d-8811-4974-a303-c15f7eb900c2` stays public, complete, and last updated at `2026-12-11T11:57:55.033+00:00`. Job `2266166f-4ccb-47fc-ae0d-39eb77ad7c1d` stays completed. The restricted backup `athena_monitor_weekly_indicators_m65d7_w50_5fa1083a_backup` still exists. All 199 private rows belong to the Bonobo and Bréal organization.

`weeklyEvidence` is absent on both December 12 jobs. Absence means the completion-time cutoff. Historical jobs remain readable. A present provenance value would be exact and would not be replaced by another manifest from the same cycle.

All 116 Bonobo and 80 Bréal stored product URLs pass the static check: HTTPS, the registered host, an SFRA product path, and a SKU that starts with the family id. That check is not a browser click-through.

## Production preserved

Read back during this gate, with no deploy and no restart:

- `BUILD_ID=Z9_5oTJEtSjlj5Jxa-f2m`
- `athena-v2` online, pid 7028, restarts 0
- `athena-v2-monitor-worker` online, pid 7110, restarts 0
- `athena-v2-worker` online, pid 7097, restarts 0
- Monitor worker bundle SHA256 `ebe0a8af6f84e8f937037ba9be1d9988f50a17d78876b0d16b42ce4832ba23eb`
- Main worker bundle SHA256 `ea93650d75dbeb2a856b74c4fc6bd5613ff36ddd9f2b2cc29b3c67fb10dbec45`

Those bundle hashes are the hashes pinned when build `Z9_5oTJEtSjlj5Jxa-f2m` was activated. Private weekly writes remain on. The acquisition allowlist remains `toscane,armand-thiery,pamela-scott`.

## Monitor-7

Every outstanding non-blocking item is transferred in `docs/releases/monitor-6-m68h-limitations.md`. Previously accepted results stay accepted where M6.8 did not retest them. Monitor-6 engineering stops at this record. The remaining external action is the CTO upload of the 0.4.2 ZIP to listing `iddklmkangpkoodmhmkhkeogimaahnoc`.
