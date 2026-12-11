# Monitor-6 M6.7F consolidated production release

Freeze of the accepted M6.7A–D cumulative implementation. Orchestrator approval for this freeze and for production activation is recorded by M6.7F. This commit does not push to GitHub.

- Parent: `d46edda4206d8d0e485da6ebf23622bd805fe16d`
- Branch: `session/20261210-monitor-6`
- Remote baseline at freeze: `origin/v3-development` at the same parent
- Production build being replaced: `THtYv4iJeWA4rlLF1jVZe`
- Application: `/home/master/applications/esusfxktea/public_html`
- Public URL: `https://athena-v2.getoblic.com`
- Host: `getoblic-wp`
- Accepted regression baseline: 688/688 PASS
- This freeze does not change accepted runtime source, so the suite is not repeated
- Runtime file list: `docs/releases/monitor-6-m67f-runtime-manifest.json`

No migration. No production SQL. The commercial extension is unchanged. The main Athena worker bundle is not rebuilt and `athena-v2-worker` is not restarted.

## Corrected limitation register

| ID | State |
| --- | --- |
| L01 | Bonobo missing color evidence. Diagnosed. Pending integration. 0.4.1 does not send swatch URLs. |
| L02 | Bréal missing color evidence. Same as L01. |
| L03 | Canonical product link validation. Implemented, static only. Live click-through not run. |
| L04 | Reusable SFRA color recovery planner. Attempt limit 4. Pending integration. 0.4.1 does not execute it. Not an active runtime collector. |
| L05 | Week-to-week evolution. Implemented and fixture-tested. Pending a later real weekly cycle. |
| L06 | Official Google-distributed 0.4.1 installation and connection PASS. End-to-end acquisition pending, combined with Cache Cache L11. |
| L07 | Server HTTP telemetry implemented on job progress. Browser acquisition telemetry remains NOT_RECORDED pending future extension instrumentation. |
| L08 | Listing and popularity reuse. Implemented. |
| L09 | Additional color-request telemetry implemented on the server. Browser acquisition telemetry remains NOT_RECORDED pending future extension instrumentation. |
| L10 | Duration and AI-call telemetry. Implemented. An instrumented job records AI calls as zero. |
| L11 | Cache Cache end-to-end acquisition. Pending live acquisition. Not part of this release. |
| L12 | Current customer results path supports range-based maximum-price qualification. Unused SQL price predicate limitation retained. No migration. |
| L13 | Second independent Shopify retailer validation. Pending. |
| L14 | Browser Assistant status. Implemented locally. Pending presentation QA on the official extension. |
| L15 | CTO_DEFERRED_NOT_RUN. Not a release blocker. |
| L16 | Shopify category display names. Implemented locally. Pending presentation QA on existing executions. |
| L17 | DEFERRED. Revised dataset-level design retained. No schema change authorized. |
| L18 | Redundant V1/V2 acquisition. Implemented. A completed Shopify collection JSON walk can serve V2. Bestseller HTML is still fetched. |
| L19 | Shopify worker continuation. Implemented as bounded recovery from progress: one paced collection walk per unattempted handle. |
| L20 | 96-reference reader limit. Oversized evidence fails closed. Not a strict storage cap. |
| L21 | Processed versus successful versus failed counts. Implemented locally. Pending confirmation on the existing 159 and 179 executions. |
| L22 | Cached metadata enrichment. Implemented at read time. Stored rows are not rewritten. Pending presentation QA. |

A server economics record stores `browserHttp` as `NOT_APPLICABLE` because 0.4.1 does not report browser counters. That stored token is not a browser measurement. An absent economics field stays `NOT_RECORDED`. Historical jobs are not backfilled.

## Telemetry crash window

Qualified in M6.7A. Server economics live on `athena_monitor_jobs.progress`. The in-process ledger is restored from that progress across a normal worker yield. Weekly acquisition still runs after the yield write. Those counts stay in the process ledger and are stored on the next heartbeat or finalize. A crash in that gap drops that pass only.

## W50 recovery record

`docs/releases/monitor-6-m65d7-w50-recovery.sql` remains untracked. SHA256 `834aca7a1b4b632406d7e8df11538103601733e3263b28f9ea2e06c5fda4aa11`. That prepared file was not executed and is not deleted. A separate strengthened recovery transaction was executed and verified by the CTO. This release does not run it again. The restricted backup `athena_monitor_weekly_indicators_m65d7_w50_5fa1083a_backup` stays in place.

## What is frozen

Accepted source, tests, the PostgreSQL integration harness, and this release record. `services/monitor/sfraColorRecovery.ts` is accepted development source. Tests import it. The web server and the Monitor worker do not. It does not fetch.

## Transfer

Build outside `/home/master/applications/esusfxktea/public_html`. Transfer the manifest runtime files, the new `.next` build, and `dist/worker/athenaMonitorWorker.js` with its sourcemap.

Do not transfer tests, the integration harness, `sfraColorRecovery.ts`, the prepared W50 SQL, commercial extension files, or `dist/worker/athenaWorker.js`.

Do not use `rsync --delete`. Do not run Git on the server. Do not run `npm run build:worker`. Do not install packages.

Preserve `ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES=on` on the web process only. Preserve `ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane,armand-thiery,pamela-scott` on the Monitor worker. Restart only `athena-v2` and `athena-v2-monitor-worker`.

## Rollback

Before activation, copy the live `.next` directory, `dist/worker/athenaMonitorWorker.js`, its sourcemap, and every live runtime file that activation replaces. The backup directory on the host is the rollback source.

If activation fails, put those artifacts back and restart only the processes this release restarted. Do not restart `athena-v2-worker`. There is no schema rollback. Weekly rows are not rewritten by the rollback. Environment values stay as they were.

Expected evidence before and after a read-only activation: `PUBLIC_WEEKLY_ROWS=864`, `PRIVATE_WEEKLY_ROWS=199`, `FINALIZED_MANIFESTS=12`, `COMPLETE_MANIFESTS=12`. Pamela Scott manifest `b1b0410d-8811-4974-a303-c15f7eb900c2` stays unchanged.
