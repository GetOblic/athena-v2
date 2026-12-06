#!/bin/sh
# Disposable PostgreSQL validation for intelligence coverage requests.
# Refuses production Supabase. Does not apply the migration outside this database.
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

wait_for_query() {
  label="$1"
  i=0
  while [ "$i" -lt 200 ]; do
    if psql_q -tA -c "select 1 from pg_stat_activity where pid <> pg_backend_pid() and state = 'active' and query ilike '%${label}%'" | grep -qx 1; then
      return 0
    fi
    i=$((i + 1))
    sleep 0.05
  done
  echo "Timed out waiting for ${label}." >&2
  return 1
}

psql_q -tA -c "select current_setting('server_version_num')::int >= 140000" | grep -qx t

echo "Resetting the disposable coverage inbox and applying the migration."
psql_q -f "$ROOT/tests/monitor/integration/00_prerequisites.sql"
psql_q <<'SQL'
drop table if exists public.athena_intelligence_coverage_requests cascade;
drop function if exists public.submit_athena_intelligence_coverage_request(uuid, text, uuid, text, text, text, text, text, text, text, text, text);
drop function if exists public.touch_athena_intelligence_coverage_request();
SQL
psql_q -f "$ROOT/supabase/migrations/20261206230000_create_athena_intelligence_coverage_requests.sql"
psql_q -f "$ROOT/tests/monitor/integration/coverage_requests.sql"

echo "Checking anon, authenticated, and service_role sessions."
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role anon; select count(*) from public.athena_intelligence_coverage_requests;" >/dev/null 2>&1; then
  echo "anon was able to read coverage requests." >&2
  exit 1
fi
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role authenticated; select count(*) from public.athena_intelligence_coverage_requests;" >/dev/null 2>&1; then
  echo "authenticated was able to read coverage requests." >&2
  exit 1
fi
psql_q -c "set role service_role; select count(*) from public.athena_intelligence_coverage_requests;" >/dev/null

ORG_C="66666666-6666-4666-8666-666666666666"
USER_C="55555555-5555-4555-8555-555555555555"
FP_A="$(python3 -c 'print(format(201, "064x"))')"
FP_B="$(python3 -c 'print(format(202, "064x"))')"

echo "Running a concurrent rate-limit pair."
psql_q <<SQL &
set statement_timeout = '20s';
begin;
select id from public.organizations where id = '$ORG_C' for update;
do \$\$
begin
  -- coverage_rate_locked
  if current_setting('server_version_num')::int >= 150000 then
    perform set_config('stats_fetch_consistency', 'none', true);
  end if;
  loop
    if current_setting('server_version_num')::int >= 150000 then
      perform pg_stat_clear_snapshot();
    end if;
    exit when exists (
      select 1
      from pg_stat_activity
      where pid <> pg_backend_pid()
        and wait_event_type = 'Lock'
        and query ilike '%submit_athena_intelligence_coverage_request%'
    );
    perform pg_sleep(0.05);
  end loop;
end
\$\$;
select public.submit_athena_intelligence_coverage_request(
  '$ORG_C',
  'Fabrikam',
  '$USER_C',
  null,
  'Concurrent A',
  'https://concurrent-a.example/',
  'https://concurrent-a.example/',
  'other',
  'Marine',
  'Concurrent coverage.',
  'en',
  '$FP_A'
);
commit;
SQL
HOLDER=$!

wait_for_query "coverage_rate_locked"

psql "$URL" -v ON_ERROR_STOP=1 -X -q >/tmp/athena-coverage-rate.out 2>/tmp/athena-coverage-rate.err <<SQL &
set statement_timeout = '20s';
select public.submit_athena_intelligence_coverage_request(
  '$ORG_C',
  'Fabrikam',
  '$USER_C',
  null,
  'Concurrent B',
  'https://concurrent-b.example/',
  'https://concurrent-b.example/',
  'other',
  'Marine',
  'Concurrent coverage.',
  'en',
  '$FP_B'
);
SQL
WAITER=$!

wait "$HOLDER"
set +e
wait "$WAITER"
WAITER_STATUS=$?
set -e

RECENT="$(psql_q -tA -c "select count(*) from public.athena_intelligence_coverage_requests where organization_id = '$ORG_C' and created_at > now() - interval '24 hours'")"
if [ "$RECENT" != "10" ]; then
  echo "Concurrent submissions produced $RECENT recent rows for the limited organization." >&2
  exit 1
fi
if [ "$WAITER_STATUS" -eq 0 ] || ! grep -q "ATHENA_INTELLIGENCE_COVERAGE_RATE_LIMIT" /tmp/athena-coverage-rate.err; then
  echo "The waiting submission bypassed the rate limit." >&2
  exit 1
fi

echo "Running a concurrent duplicate."
ORG_B="22222222-2222-4222-8222-222222222222"
USER_B="44444444-4444-4444-8444-444444444444"
FP_DUP="$(python3 -c 'print(format(301, "064x"))')"

psql_q <<SQL &
set statement_timeout = '20s';
begin;
select id from public.organizations where id = '$ORG_B' for update;
do \$\$
begin
  -- coverage_duplicate_locked
  if current_setting('server_version_num')::int >= 150000 then
    perform set_config('stats_fetch_consistency', 'none', true);
  end if;
  loop
    if current_setting('server_version_num')::int >= 150000 then
      perform pg_stat_clear_snapshot();
    end if;
    exit when exists (
      select 1
      from pg_stat_activity
      where pid <> pg_backend_pid()
        and wait_event_type = 'Lock'
        and query ilike '%submit_athena_intelligence_coverage_request%'
    );
    perform pg_sleep(0.05);
  end loop;
end
\$\$;
select public.submit_athena_intelligence_coverage_request(
  '$ORG_B',
  'Contoso',
  '$USER_B',
  'owner@contoso.test',
  'Same request',
  'https://same.example/',
  'https://same.example/',
  'furniture-interior',
  null,
  'Same coverage.',
  'en',
  '$FP_DUP'
);
commit;
SQL
DUP_HOLDER=$!

wait_for_query "coverage_duplicate_locked"
psql_q <<SQL
set statement_timeout = '20s';
select public.submit_athena_intelligence_coverage_request(
  '$ORG_B',
  'Contoso',
  '$USER_B',
  null,
  'Same request',
  'https://same.example/',
  'https://same.example/',
  'furniture-interior',
  null,
  'Same coverage.',
  'en',
  '$FP_DUP'
);
SQL
wait "$DUP_HOLDER"

DUP_COUNT="$(psql_q -tA -c "select count(*) from public.athena_intelligence_coverage_requests where organization_id = '$ORG_B' and fingerprint = '$FP_DUP'")"
if [ "$DUP_COUNT" != "1" ]; then
  echo "Concurrent duplicate created $DUP_COUNT rows." >&2
  exit 1
fi

echo "Disposable coverage request validation passed."
