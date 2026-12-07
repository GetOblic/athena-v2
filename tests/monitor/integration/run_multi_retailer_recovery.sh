#!/bin/sh
# Disposable PostgreSQL validation for sequential companion recovery.
# This script is not part of the production runtime transfer.
# It refuses the production Supabase project and any URL that is not explicitly disposable.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname "$0")/../../.." && pwd)"
URL="${MONITOR_INTEGRATION_DATABASE_URL:-}"

if [ -z "$URL" ]; then
  echo "MONITOR_INTEGRATION_DATABASE_URL is required and must name a disposable database." >&2
  exit 2
fi

case "$URL" in
  *xoueryfirdttowgglwtk*|*supabase.co*|*getoblic.com*|*athena-v2*)
    echo "Refusing to run integration tests against production." >&2
    exit 1
    ;;
esac

case "$URL" in
  *monitor_integration*|*disposable*)
    ;;
  *)
    echo "The database URL must identify a disposable database by containing monitor_integration or disposable." >&2
    exit 1
    ;;
esac

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not available. Integration assets are prepared but were not executed." >&2
  exit 2
fi

psql_q() {
  psql "$URL" -v ON_ERROR_STOP=1 -X -q "$@"
}

cleanup() {
  psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "drop table if exists public.monitor_integration_gate;" >/dev/null 2>&1 || true
}
trap cleanup EXIT

psql_q -tA -c "select current_setting('server_version_num')::int >= 140000" | grep -qx t

echo "Applying disposable prerequisites and Monitor migrations."
psql_q -f "$ROOT/tests/monitor/integration/00_prerequisites.sql"
psql_q -f "$ROOT/supabase/migrations/20261124000001_create_athena_monitors.sql"
psql_q -f "$ROOT/supabase/migrations/20261126000001_reconcile_athena_monitor_source_categories.sql"
psql_q -f "$ROOT/supabase/migrations/20261201180000_browser_companion.sql"
psql_q -f "$ROOT/supabase/migrations/20261202150000_recover_browser_companion_jobs.sql"
psql_q -f "$ROOT/supabase/migrations/20261207033000_preserve_companion_retailer_coverage.sql"

echo "Running the existing companion and server lifecycle contract."
psql_q -f "$ROOT/tests/monitor/integration/companion_lifecycle.sql"

echo "Running sequential retailer recovery scenarios."
psql_q -f "$ROOT/tests/monitor/integration/multi_retailer_recovery.sql"

echo "Running concurrent recovery and finalization."
psql_q -c "create table if not exists public.monitor_integration_gate (step text primary key);"
psql_q -c "delete from public.monitor_integration_gate;"

LOCK_ORG="9b210000-0000-4000-8000-0000000000aa"
LOCK_USER="9b210000-0000-4000-8000-0000000000ab"
LOCK_MONITOR="9b210000-0000-4000-8000-0000000000a0"
LOCK_BASELINE="9b210000-0000-4000-8000-0000000000a1"
LOCK_JOB="9b210000-0000-4000-8000-0000000000a2"
HOLDER_MONITOR="9b210000-0000-4000-8000-0000000000b0"
HOLDER_JOB="9b210000-0000-4000-8000-0000000000b1"

psql_q <<SQL
insert into auth.users (id) values ('$LOCK_USER') on conflict (id) do nothing;
insert into public.organizations (id) values ('$LOCK_ORG') on conflict (id) do nothing;
delete from public.athena_monitor_observations where organization_id = '$LOCK_ORG';
delete from public.athena_monitor_jobs where organization_id = '$LOCK_ORG';
delete from public.athena_monitors where organization_id = '$LOCK_ORG';
insert into public.athena_monitors (id, organization_id, name, configuration_version, configuration, created_by)
values (
  '$LOCK_MONITOR', '$LOCK_ORG', 'Locked recovery', 1,
  jsonb_build_object(
    'version', '1', 'name', 'Locked recovery',
    'objective', 'Find families with several distinct colors.',
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4),
    'sources', jsonb_build_array(
      jsonb_build_object('sourceId', 'breal', 'websiteUrl', 'https://www.breal.net/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.breal.net/jeans-femme-sc_020100'))),
      jsonb_build_object('sourceId', 'bonobo', 'websiteUrl', 'https://www.bonoboplanet.com/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')))
    )
  ),
  '$LOCK_USER'
), (
  '$HOLDER_MONITOR', '$LOCK_ORG', 'Holder finalizes', 1,
  jsonb_build_object(
    'version', '1', 'name', 'Holder finalizes',
    'objective', 'Find families with several distinct colors.',
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4),
    'sources', jsonb_build_array(
      jsonb_build_object('sourceId', 'bonobo', 'websiteUrl', 'https://www.bonoboplanet.com/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')))
    )
  ),
  '$LOCK_USER'
);
insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  progress, source_coverage, execution_cursor, started_at, completed_at
)
select '$LOCK_BASELINE', organization_id, id, 'completed', 1, configuration,
  '{"version":1,"acquisitionMode":"BROWSER_COMPANION","coverageClass":"completed_category","retailerOutcomes":{"breal":"completed","bonobo":"completed"}}'::jsonb,
  '[{"sourceId":"breal","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:lock-base:breal"},{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:lock-base:bonobo"}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb, now() - interval '1 day', now() - interval '1 day'
from public.athena_monitors where id = '$LOCK_MONITOR';
update public.athena_monitors
set last_successful_job_id = '$LOCK_BASELINE', last_successful_at = now() - interval '1 day'
where id = '$LOCK_MONITOR';
insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
  progress, source_coverage, execution_cursor, started_at
)
select '$LOCK_JOB', organization_id, id, 'processing', 1, configuration,
  'browser-companion', '9b210000-0000-4000-8000-0000000000c8', now() - interval '1 hour',
  now() - interval '1 minute', now() - interval '1 minute', now() - interval '1 minute',
  '{"version":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting","retailerOutcomes":{"breal":"completed"}}'::jsonb,
  '[{"sourceId":"breal","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:locked:breal","errorCode":null},{"sourceId":"bonobo","status":"pending","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb, now() - interval '1 hour'
from public.athena_monitors where id = '$LOCK_MONITOR';
SQL

psql_q <<SQL &
set statement_timeout = '20s';
begin;
select id from public.athena_monitor_jobs where id = '$LOCK_JOB' for update;
do \$\$
begin
  if current_setting('server_version_num')::int >= 150000 then
    perform set_config('stats_fetch_consistency', 'none', true);
  end if;
  loop
    if current_setting('server_version_num')::int >= 150000 then
      perform pg_stat_clear_snapshot();
    end if;
    exit when exists (select 1 from public.monitor_integration_gate where step = 'retailer_recover_returned');
    perform pg_sleep(0.05);
  end loop;
  if (select status from public.athena_monitor_jobs where id = '$LOCK_JOB') <> 'processing' then
    raise exception 'recovery changed a locked multi-retailer job';
  end if;
  if (select element->>'status' from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element
      where job.id = '$LOCK_JOB' and element->>'sourceId' = 'breal') <> 'completed' then
    raise exception 'recovery rewrote a completed retailer while finalization held the row';
  end if;
end
\$\$;
commit;
SQL
LOCK_SESSION=$!

i=0
while [ "$i" -lt 200 ]; do
  if psql_q -tA -c "select position('retailer_recover_returned' in query) from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and position('retailer_recover_returned' in query) > 0" | grep -q '[1-9]'; then
    break
  fi
  i=$((i + 1))
  sleep 0.05
done
psql_q -tA -c "select position('retailer_recover_returned' in query) from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and position('retailer_recover_returned' in query) > 0" | grep -q '[1-9]'
psql_q -c "select public.recover_athena_monitor_jobs();"
psql_q -c "insert into public.monitor_integration_gate (step) values ('retailer_recover_returned');"
wait "$LOCK_SESSION"
psql_q -c "select public.recover_athena_monitor_jobs();"
psql_q -tA -c "select (element->>'sourceId') || ':' || (element->>'status') || ':' || coalesce(element->>'discoveryCoverageId','') from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element where job.id = '$LOCK_JOB' and element->>'sourceId' = 'breal'" | grep -qx 'breal:completed:browser:locked:breal'
psql_q -tA -c "select (element->>'sourceId') || ':' || (element->>'status') || ':' || coalesce(element->>'errorCode','') from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element where job.id = '$LOCK_JOB' and element->>'sourceId' = 'bonobo'" | grep -qx 'bonobo:partial:COLLECTION_INTERRUPTED'
psql_q -tA -c "select coalesce(last_successful_job_id::text, 'none') from public.athena_monitors where id = '$LOCK_MONITOR'" | grep -qx "$LOCK_BASELINE"

psql_q <<SQL
insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
  progress, source_coverage, execution_cursor, started_at
)
select '$HOLDER_JOB', organization_id, id, 'processing', 1, configuration,
  'browser-companion', '9b210000-0000-4000-8000-0000000000c9', now() - interval '1 hour',
  now() - interval '1 minute', now() - interval '1 minute', now() - interval '1 minute',
  '{"version":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","retailerOutcomes":{"bonobo":"completed"}}'::jsonb,
  '[{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:holder:bonobo","errorCode":null,"failedFamilyIds":[]}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb, now() - interval '1 hour'
from public.athena_monitors where id = '$HOLDER_MONITOR';
SQL

psql_q <<SQL &
set statement_timeout = '20s';
begin;
select id from public.athena_monitor_jobs where id = '$HOLDER_JOB' for update;
do \$\$
begin
  if current_setting('server_version_num')::int >= 150000 then
    perform set_config('stats_fetch_consistency', 'none', true);
  end if;
  loop
    if current_setting('server_version_num')::int >= 150000 then
      perform pg_stat_clear_snapshot();
    end if;
    exit when exists (select 1 from public.monitor_integration_gate where step = 'holder_recover_returned');
    perform pg_sleep(0.05);
  end loop;
  if (select status from public.athena_monitor_jobs where id = '$HOLDER_JOB') <> 'processing' then
    raise exception 'recovery changed a job held for finalization';
  end if;
  update public.athena_monitor_jobs
  set status = 'completed',
      claim_expires_at = null,
      completed_at = now(),
      progress = progress || jsonb_build_object('coverageClass', 'completed_category', 'companionPhase', null)
  where id = '$HOLDER_JOB';
  update public.athena_monitors
  set last_successful_job_id = '$HOLDER_JOB', last_successful_at = now()
  where id = '$HOLDER_MONITOR';
end
\$\$;
commit;
SQL
HOLDER_SESSION=$!

i=0
while [ "$i" -lt 200 ]; do
  if psql_q -tA -c "select position('holder_recover_returned' in query) from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and position('holder_recover_returned' in query) > 0" | grep -q '[1-9]'; then
    break
  fi
  i=$((i + 1))
  sleep 0.05
done
psql_q -tA -c "select position('holder_recover_returned' in query) from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and position('holder_recover_returned' in query) > 0" | grep -q '[1-9]'
psql_q -c "select public.recover_athena_monitor_jobs();"
psql_q -c "insert into public.monitor_integration_gate (step) values ('holder_recover_returned');"
wait "$HOLDER_SESSION"
psql_q -c "select public.recover_athena_monitor_jobs();"
psql_q -tA -c "select status from public.athena_monitor_jobs where id = '$HOLDER_JOB'" | grep -qx completed
psql_q -tA -c "select element->>'discoveryCoverageId' from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element where job.id = '$HOLDER_JOB'" | grep -qx 'browser:holder:bonobo'
psql_q -tA -c "select last_successful_job_id::text from public.athena_monitors where id = '$HOLDER_MONITOR'" | grep -qx "$HOLDER_JOB"

echo "Disposable multi-retailer recovery passed."
