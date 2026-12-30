#!/bin/sh
# Disposable PostgreSQL validation for weekly organization scope.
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

# Application reads and writes pass the server organization. This does not connect anywhere.
grep -q "function withWeeklyOrganization" "$ROOT/services/monitor/monitorSupabaseStore.ts"
grep -q "organization_id: record.organizationId ?? null" "$ROOT/services/monitor/monitorSupabaseStore.ts"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is not available. Integration assets are prepared but were not executed." >&2
  exit 2
fi

psql_q() {
  psql "$URL" -v ON_ERROR_STOP=1 -X -q "$@"
}

psql_q -tA -c "select current_setting('server_version_num')::int >= 140000" | grep -qx t

echo "Resetting disposable weekly indicators and applying the weekly migration chain."
psql_q -f "$ROOT/tests/monitor/integration/00_prerequisites.sql"
if ! psql_q -tA -c "select to_regclass('public.athena_monitor_sources') is not null" | grep -qx t; then
  psql_q -f "$ROOT/supabase/migrations/20261124000001_create_athena_monitors.sql"
fi
psql_q <<'SQL'
drop table if exists public.athena_monitor_weekly_indicators cascade;
drop function if exists public.athena_monitor_weekly_payload_ok(text, text, text, jsonb);
drop function if exists public.reject_finalized_weekly_indicator_change();
SQL
psql_q -f "$ROOT/supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql"
psql_q -f "$ROOT/supabase/migrations/20261209201500_restrict_weekly_indicator_service_role.sql"
psql_q -f "$ROOT/supabase/migrations/20261209214500_weekly_indicator_category_identity.sql"
psql_q -f "$ROOT/supabase/migrations/20261230143000_increase_weekly_payload_limit.sql"

echo "Inserting synthetic public Toscane rows before the organization migration."
psql_q <<'SQL'
insert into public.organizations (id)
values
  ('20000000-0000-4000-8000-00000000000a'),
  ('20000000-0000-4000-8000-00000000000b')
on conflict (id) do nothing;

insert into public.athena_monitor_sources (
  id, normalized_host, canonical_url, registered_source_id,
  platform, adapter_id, adapter_version, extraction_config,
  discovery_status, access_status
) values
(
  '10000000-0000-4000-8000-000000000001',
  'toscane-boutique.fr',
  'https://toscane-boutique.fr/',
  'toscane',
  'solusquare',
  'solusquare',
  '2',
  '{"version":"1","registrableDomain":"toscane-boutique.fr","adapterId":"solusquare","adapterVersion":"2","platform":"solusquare"}'::jsonb,
  'pending',
  'feasible'
),
(
  '10000000-0000-4000-8000-000000000003',
  'bonoboplanet.com',
  'https://bonoboplanet.com/',
  'bonobo',
  'sfra',
  'sfra',
  '2',
  '{"version":"1","registrableDomain":"bonoboplanet.com","adapterId":"sfra","adapterVersion":"2","platform":"sfra"}'::jsonb,
  'pending',
  'feasible'
)
on conflict (id) do nothing;

insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values (
  'a1000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'toscane',
  'product',
  'family-public',
  'https://toscane-boutique.fr/fr/pantalons/modele-p-family-public-coul-1.htm',
  '2026-W50',
  '2026-12-10T08:00:00Z',
  'observed',
  'complete',
  array['pantalons'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T08:00:00Z"}'::jsonb,
  '2026-12-10T09:00:00Z'
);

insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind,
  cycle_key, coverage_status, category_keys, payload, finalized_at
) values (
  'a1000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  'toscane',
  'manifest',
  '2026-W50',
  'complete',
  array['pantalons'],
  '{"v":"1","kind":"manifest","status":"complete","scopeComplete":true}'::jsonb,
  '2026-12-10T09:00:00Z'
);

insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind,
  cycle_key, coverage_status, category_keys, payload
) values (
  'a1000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000001',
  'toscane',
  'manifest',
  '2026-W50',
  'open',
  array['manteaux'],
  '{"v":"1","kind":"manifest","status":"open"}'::jsonb
);
SQL

echo "Applying 20261210145000_weekly_indicator_organization_scope.sql."
psql_q -f "$ROOT/supabase/migrations/20261210145000_weekly_indicator_organization_scope.sql"
psql_q -f "$ROOT/tests/monitor/integration/weekly_organization_scope_public.sql"

echo "Checking client roles cannot read weekly indicators."
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role anon; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null 2>&1; then
  echo "anon was able to read weekly indicators." >&2
  exit 1
fi
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -c "set role authenticated; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null 2>&1; then
  echo "authenticated was able to read weekly indicators." >&2
  exit 1
fi
psql_q -c "set role service_role; select count(*) from public.athena_monitor_weekly_indicators;" >/dev/null

echo "Rolling back while the disposable database has public rows only."
psql_q -f "$ROOT/supabase/rollbacks/20261210145000_weekly_indicator_organization_scope_rollback.sql"
psql_q -tA -c "select payload->>'acquiredAt' from public.athena_monitor_weekly_indicators where id = 'a1000000-0000-4000-8000-000000000001'" | grep -qx '2026-12-10T08:00:00Z'
psql_q -tA -c "select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'athena_monitor_weekly_indicators' and column_name = 'organization_id'" | grep -qx 0
psql_q -tA -c "select count(*) from public.athena_monitor_weekly_indicators where id in ('a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003')" | grep -qx 3

echo "Reapplying the organization migration."
psql_q -f "$ROOT/supabase/migrations/20261210145000_weekly_indicator_organization_scope.sql"
psql_q -tA -c "select count(*) from public.athena_monitor_weekly_indicators where organization_id is null" | grep -qx 3

echo "Inserting synthetic private weekly evidence."
psql_q -f "$ROOT/tests/monitor/integration/weekly_organization_scope_private.sql"

echo "Checking concurrent private finalization cannot mix tenants or duplicate one tenant."
psql_q <<'SQL' >/dev/null &
insert into public.athena_monitor_weekly_indicators (
  organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values (
  '20000000-0000-4000-8000-00000000000a',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-concurrent',
  'https://bonoboplanet.com/robe-concurrent-36125282222021111.html',
  '2026-W50',
  '2026-12-10T11:10:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:10:00Z"}'::jsonb,
  '2026-12-10T12:10:00Z'
);
SQL
psql_q <<'SQL' >/dev/null &
insert into public.athena_monitor_weekly_indicators (
  organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values (
  '20000000-0000-4000-8000-00000000000b',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-concurrent',
  'https://bonoboplanet.com/robe-concurrent-36125282222021111.html',
  '2026-W50',
  '2026-12-10T11:11:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:11:00Z"}'::jsonb,
  '2026-12-10T12:11:00Z'
);
SQL
wait
psql_q -tA -c "select count(distinct organization_id) from public.athena_monitor_weekly_indicators where family_id = 'family-concurrent'" | grep -qx 2

psql_q <<'SQL' >/dev/null 2>&1 &
insert into public.athena_monitor_weekly_indicators (
  organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values (
  '20000000-0000-4000-8000-00000000000a',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-concurrent-dup',
  'https://bonoboplanet.com/robe-dup-36125282222031111.html',
  '2026-W50',
  '2026-12-10T11:20:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:20:00Z"}'::jsonb,
  '2026-12-10T12:20:00Z'
);
SQL
psql_q <<'SQL' >/dev/null 2>&1 &
insert into public.athena_monitor_weekly_indicators (
  organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values (
  '20000000-0000-4000-8000-00000000000a',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-concurrent-dup',
  'https://bonoboplanet.com/robe-dup-36125282222031111.html',
  '2026-W50',
  '2026-12-10T11:21:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:21:00Z"}'::jsonb,
  '2026-12-10T12:21:00Z'
);
SQL
wait || true
psql_q -tA -c "select count(*) from public.athena_monitor_weekly_indicators where family_id = 'family-concurrent-dup'" | grep -qx 1

echo "Rollback must refuse once private rows exist and must keep them."
if psql "$URL" -v ON_ERROR_STOP=1 -X -q -f "$ROOT/supabase/rollbacks/20261210145000_weekly_indicator_organization_scope_rollback.sql" >/dev/null 2>&1; then
  echo "Rollback executed despite private weekly rows." >&2
  exit 1
fi
psql_q -tA -c "select count(*) from public.athena_monitor_weekly_indicators where organization_id is not null" | grep -qx 5
psql_q -tA -c "select payload->>'acquiredAt' from public.athena_monitor_weekly_indicators where id = 'a1000000-0000-4000-8000-000000000001'" | grep -qx '2026-12-10T08:00:00Z'
psql_q -tA -c "select organization_id::text || ' ' || payload->>'acquiredAt' from public.athena_monitor_weekly_indicators where id = 'b1000000-0000-4000-8000-000000000001'" | grep -qx '20000000-0000-4000-8000-00000000000a 2026-12-10T11:00:00Z'

echo "Disposable weekly organization checks passed."
