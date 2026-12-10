# Monitor-6 M6.3D4 controlled production deployment

Prepared only. Do not run this procedure until the CTO authorizes the Supabase migration and the runtime transfer.

- Parent release: `a3ac955a54d361487e30c9fb18bbdf5d7bc1723f`
- Current production build: `1L4KOC3nL_WKqo3S8Y_ta`
- Application: `/home/master/applications/esusfxktea/public_html`
- Public URL: `https://athena-v2.getoblic.com`
- Host: `getoblic-wp`

The absence of a disposable PostgreSQL execution is an accepted release risk. Do not install PostgreSQL for this release.

## Scope

- Web application `athena-v2`
- Monitor worker `athena-v2-monitor-worker`
- One manual Supabase migration: `supabase/migrations/20261210145000_weekly_indicator_organization_scope.sql`
- Held extension package `prototype/monitor/chrome-companion/dist/athena-browser-assistant-0.4.1-commercial.zip`
- Expected ZIP SHA256 `2815ce1a6d004e093dd6aa607ecf51ceb151551cd16d993cb65623f84c640065`

`athena-v2-worker` stays untouched. Do not rebuild `dist/worker/athenaWorker.js`. Do not restart that process.

No Chrome Web Store submission.

## Private weekly writes

`ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES` is not in either ecosystem file. It stays absent during the migration and the runtime swap.

Browser weekly persistence runs in the web process, inside `persistBrowserWeeklyBaseline`. The value is read with a dynamic environment lookup, so a later process restart can enable it without another build. The exact value `on` enables the existing private write. Any other value, including a missing value, skips it.

Skipping that write does not stop a browser execution or the ordinary observation save. Public Toscane weekly acquisition remains the separate monitor-worker gate `ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane`. Do not change that gate in this release.

Old runtimes remain safe only while every weekly row has a null organization. Enable private writes only after the new web process and the new Monitor worker are the only copies running.

## Order

### 1. Confirm the live baseline

- Production `BUILD_ID` is still `1L4KOC3nL_WKqo3S8Y_ta`.
- `athena-v2`, `athena-v2-worker`, and `athena-v2-monitor-worker` are online.
- `ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES` is absent on all three.
- The Monitor worker still has `ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane`.
- No queued or processing Monitor job.

Record the three PIDs and restart counts. Do not print secret environment values.

### 2. Run the production SQL

Use `docs/releases/monitor-6-m63d4-production.sql` in the production Supabase SQL Editor.

1. Run section 1, the read-only preflight. Stop unless `organization_id` is absent, RLS is on, and `service_role` still has only select, insert, and update.
2. Run section 2, the backup. Stop unless the live and backup row counts and id checksums match.
3. Run section 3, the migration transaction.
4. Run section 4, the post-migration checks. Existing rows, public scope, the new column, both uniqueness pairs, RLS, and the grants must match the expected results. Private rows must be zero.

Do not run section 5. That recovery insert is only for a missing id after a committed migration. Schema return, if it becomes necessary while private rows are still zero, is `supabase/rollbacks/20261210145000_weekly_indicator_organization_scope_rollback.sql`. Keep the backup table until those checks are accepted.

### 3. Build away from the live application

Create an isolated workspace from the current production tree. The workspace must not already contain `.next` or `dist`. Do not build inside `/home/master/applications/esusfxktea/public_html`.

Transfer only the runtime files listed in `docs/releases/monitor-6-m63d4-runtime-manifest.json`. Verify each SHA256 before the build.

In the workspace:

- `npm run build`
- `npm run build:monitor-worker`

Do not run `npm run build:worker`. Confirm `dist/worker/athenaWorker.js` was not created and `dist/worker/athenaMonitorWorker.js` was. Confirm the live `BUILD_ID` is still `1L4KOC3nL_WKqo3S8Y_ta` after the isolated build.

Use the Node version already used for the last isolated production build. Do not install packages on the host beyond what that build already uses.

### 4. Swap the new runtimes with private writes still off

Back up the live `.next` directory and `dist/worker/athenaMonitorWorker.js` before replacing them.

Copy into the live application:

- the new `.next` build
- the checksummed runtime source files
- `dist/worker/athenaMonitorWorker.js` and its sourcemap

Do not replace `dist/worker/athenaWorker.js`. Do not use a deleting rsync of the application root. Do not copy the extension tree or the ZIP to the server. Do not set `ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES`.

Restart only `athena-v2` and `athena-v2-monitor-worker`. Preserve every existing environment variable, including `ATHENA_MONITOR_WEEKLY_ACQUISITION=toscane` on the Monitor worker. Use the same in-daemon env copy used for WSI-6E5: copy the live string environment, change nothing in it, and restart the existing process identity. Do not recreate either process from `ecosystem.config.cjs` or `ecosystem.monitor-worker.config.cjs`.

Do not restart `athena-v2-worker`. Do not `pm2 save` during this swap.

### 5. Confirm the old runtimes are gone

- The live `BUILD_ID` is the isolated build, and it is not `1L4KOC3nL_WKqo3S8Y_ta`.
- Exactly one `athena-v2` and one `athena-v2-monitor-worker` are online, both started by this swap.
- `athena-v2-worker` keeps the PID and restart count recorded in step 1.
- `ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES` is still absent on all three processes.
- The Monitor worker log shows `worker_started` and does not show a weekly acquisition caused by the restart.
- Public HTTP and the local login route respond. Do not start a retailer collection.

### 6. Enable private weekly persistence for CTO live QA

Do this only after step 5 passes.

On `athena-v2` only, set `ATHENA_MONITOR_PRIVATE_WEEKLY_WRITES` to the exact value `on`. Preserve every other variable. Restart only `athena-v2`. Do not set the variable on `athena-v2-worker` or `athena-v2-monitor-worker`. Do not rebuild.

Confirm the web PID changed, the two worker PIDs did not, and the saved PM2 dump contains the new web value. `pm2 save` only after that confirmation.

The held 0.4.1 ZIP stays out of the Chrome Web Store until a separate authorization.
