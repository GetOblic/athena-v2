# Monitor-3 M3.8L.1 release freeze

Frozen on branch `session/20261206-monitor-3`.

Parent: `46465ac894c8c038eba33767c712e78d0c39716f`

This commit contains the accepted Market Intelligence work since that production baseline, through the first completed real multi-retailer execution. It is not a delta of only the last correction.

## Accepted execution

Monitor `tyest` (`8cb8bd92-1711-46d2-8200-56eef589041d`).

Job `43477717-a80b-480e-9986-0a1def5dd4a3`.

Status `completed`. Coverage class `completed_category`. Duration from creation to completion is 5 minutes 12.7 seconds. `last_successful_job_id` was written by `finalize_athena_monitor_job` in the same transaction as completion. No manual baseline update was made for this freeze.

Bonobo and Bréal are both completed. Persisted observations are 20 and 9. The read-time score distribution is 1 emerging opportunity on Bréal, 0 strong, and 0 exceptional.

Declared listing counts and canonical product-link counts remain in the companion's browser-local diagnostic records. They are not columns in Supabase.

## Companion 0.3.4

Unpacked distribution: `prototype/monitor/chrome-companion`.

Permissions: `activeTab`, `alarms`, `storage`, `scripting`.

Authorized origins include `https://athena-v2.getoblic.com/*`, `http://localhost/*`, and `http://127.0.0.1/*`.

The extension is not published to the Chrome Web Store.

## Deployment boundary

Expected scope is the web application at `/home/master/applications/esusfxktea/public_html`.

The corrected recovery function in `supabase/migrations/20261207033000_preserve_companion_retailer_coverage.sql` is already applied. This release does not apply it again.

`workers/athenaWorker.ts` and `workers/athenaMonitorWorker.ts` are unchanged. The monitor worker does not execute companion progress, finish, or deadline refresh. Those paths run in the Next.js application. Neither worker bundle needs a rebuild for this deployment.

Athena intelligence worker, Athena Monitor worker, PM2, production environment, authentication, and entitlement behavior stay in place. Full Athena remains required, and Monitor rows stay scoped to the current organization.

## Rollback

Redeploy the web application from the parent SHA. Leave the already-applied recovery function in place. Do not restart workers as part of that web rollback.

## Validation

279 Monitor tests passed. Both TypeScript projects passed. Next.js production build id: `u8hEW-3_CTrH-IAwkBdFH`.

Push and deployment are not part of this freeze.
