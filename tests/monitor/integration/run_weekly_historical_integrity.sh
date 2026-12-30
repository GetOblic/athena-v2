#!/bin/sh
# Disposable PostgreSQL contract for Monitor weekly historical integrity.
# Refuses production, staging hosts, and production credentials.
# Does not install a database server. Exits 2 when PostgreSQL cannot be executed.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname "$0")/../../.." && pwd)"
URL="${MONITOR_INTEGRATION_DATABASE_URL:-}"

if [ -z "$URL" ]; then
  echo "POSTGRESQL_TEST_EXECUTION=NOT_RUN"
  echo "MONITOR_INTEGRATION_DATABASE_URL is required and must name a disposable database." >&2
  exit 2
fi

case "$URL" in
  *xoueryfirdttowgglwtk*|*supabase.co*|*getoblic.com*|*athena-v2*|*staging*)
    echo "Refusing to run integration tests against production or staging." >&2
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
  echo "POSTGRESQL_TEST_EXECUTION=NOT_RUN"
  echo "psql is not available. The integration harness is prepared but was not executed." >&2
  exit 2
fi

psql_q() {
  psql "$URL" -v ON_ERROR_STOP=1 -X -q "$@"
}

psql_q -tA -c "select current_setting('server_version_num')::int >= 140000" | grep -qx t

echo "Preparing the disposable schema."
psql_q -f "$ROOT/tests/monitor/integration/00_prerequisites.sql"
if ! psql_q -tA -c "select to_regclass('public.athena_monitor_sources') is not null" | grep -qx t; then
  psql_q -f "$ROOT/supabase/migrations/20261124000001_create_athena_monitors.sql"
fi
if ! psql_q -tA -c "select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'athena_monitor_observations' and column_name = 'acquisition_channel'" | grep -qx 1; then
  psql_q -f "$ROOT/supabase/migrations/20261201180000_browser_companion.sql"
fi

psql_q <<'SQL'
drop table if exists public.athena_monitor_weekly_indicators cascade;
drop function if exists public.athena_monitor_weekly_payload_ok(text, text, text, jsonb);
drop function if exists public.reject_finalized_weekly_indicator_change();
SQL
psql_q -f "$ROOT/supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql"
psql_q -f "$ROOT/supabase/migrations/20261209201500_restrict_weekly_indicator_service_role.sql"
psql_q -f "$ROOT/supabase/migrations/20261209214500_weekly_indicator_category_identity.sql"
psql_q -f "$ROOT/supabase/migrations/20261210145000_weekly_indicator_organization_scope.sql"
psql_q -f "$ROOT/supabase/migrations/20261210191500_browser_observation_enrichment.sql"
psql_q -f "$ROOT/supabase/migrations/20261230143000_increase_weekly_payload_limit.sql"

shopify="$(psql_q -tA -c "select position('shopify' in pg_get_constraintdef(oid)) > 0 from pg_constraint where conname = 'athena_monitor_sources_identity_chk'")"
if [ "$shopify" != "t" ]; then
  psql_q -f "$ROOT/supabase/migrations/20261211011000_extend_athena_monitor_sources_identity.sql"
fi

echo "Checking role permissions."
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role anon; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null 2>&1; then
  echo "anon was able to read weekly indicators." >&2
  exit 1
fi
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role authenticated; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null 2>&1; then
  echo "authenticated was able to read weekly indicators." >&2
  exit 1
fi
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role service_role; delete from public.athena_monitor_weekly_indicators;" >/dev/null 2>&1; then
  echo "service_role was able to delete weekly indicators." >&2
  exit 1
fi
psql_q -c "set role service_role; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null

echo "Running the disposable integrity transaction."
psql_q -f "$ROOT/tests/monitor/integration/weekly_historical_integrity.sql"
psql_q -tA -c "select count(*) from public.athena_monitor_sources where registered_source_id like 'integrity-%'" | grep -qx 0

echo "POSTGRESQL_TEST_EXECUTION=PASS"
