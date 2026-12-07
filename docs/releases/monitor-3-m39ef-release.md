# Monitor-3 M3.9E/F UX release freeze

Frozen on branch `session/20261206-monitor-3`.

Parent: `3f5d08720c875c5bc0637f62aa470bba1f9f7108`

This commit contains the accepted Monitor UX work since that production baseline: M3.9A interaction and guidance, M3.9B naming and activation, and M3.9C collection search, filters, and sorting. It is not a delta of only the last correction.

## Companion 0.3.5

Unpacked distribution: `prototype/monitor/chrome-companion`.

Permissions: `activeTab`, `alarms`, `storage`, `scripting`.

Authorized origins include `https://athena-v2.getoblic.com/*`, `http://localhost/*`, and `http://127.0.0.1/*`.

`content.js`, `background.js`, and `bridge.js` are unchanged. The extension is not published to the Chrome Web Store and is not copied into the public webroot.

## Development preview

`/monitor/workflow-preview` is for local UX validation. The production transfer omits `app/monitor/workflow-preview/page.tsx` and `components/monitor/MonitorWorkflowPreview.tsx`, so the isolated production build does not compile that route. The page source still calls `notFound()` when `NODE_ENV` is production.

## Deployment boundary

Expected scope is the web application at `/home/master/applications/esusfxktea/public_html`.

No database migration is required. `workers/athenaWorker.ts` and `workers/athenaMonitorWorker.ts` are unchanged. Neither worker bundle needs a rebuild.

## Rollback

Redeploy the web application from the parent SHA. Restore the preserved previous `.next` build and the replaced source files. Remove the newly introduced runtime files recorded in the deployment backup. Do not restart workers as part of that web rollback.

## Validation

321 Monitor tests passed across 73 suites. Both TypeScript projects passed. Next.js production build id: `Ilz2TboPPrkZuf0e24Ddb`.
