-- Athena V3 MONITOR-7 M7.4C.
-- Extends public.athena_monitor_sources_identity_chk so platform vtex is
-- permitted when adapter_id equals platform.
-- The registered_source_id, adapter_version, adapter_id, solusquare, sfra,
-- and shopify predicates from 20261211011000_extend_athena_monitor_sources_identity.sql
-- stay in this constraint.
-- Host, status, extraction-config, nullability, and unique safeguards stay
-- on their existing constraints and columns. This file does not alter them.
-- Replaces only athena_monitor_sources_identity_chk.
-- Adding the constraint checks every existing source row before commit.
-- Any error aborts the transaction. The following COMMIT then rolls back,
-- so a failed statement cannot leave the old constraint dropped.
-- No row changes, category seeds, source rows, tables, or privileges.
-- Source migration only. Do not apply this file to production from application code.
-- The guard below refuses a constraint that already lists vtex.
-- Do not run this script again. This file does not change the production migration ledger.
-- Run this file as one script.
--
-- Previous constraint, preserved except for the additive vtex membership:
--   registered_source_id ~ '^[a-z0-9-]{1,64}$'
--   and platform in ('solusquare', 'sfra', 'shopify')
--   and adapter_id = platform
--   and char_length(adapter_version) between 1 and 32
--
-- Rollback restores that previous check. Rollback is refused while any
-- athena_monitor_sources row still has platform vtex. Existing rows stay.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '15s';

lock table public.athena_monitor_sources in access exclusive mode;

do $identity_guard$
declare
  definition text;
  flat text;
  compact text;
  body text;
  words text[];
  word text;
  quote_count integer;
begin
  select pg_get_constraintdef(con.oid)
    into definition
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'athena_monitor_sources'
    and con.conname = 'athena_monitor_sources_identity_chk'
    and con.contype = 'c'
    and con.convalidated;

  if definition is null then
    raise exception 'athena_monitor_sources_identity_chk is missing or not a validated check';
  end if;

  flat := lower(regexp_replace(definition, '[[:space:]]+', ' ', 'g'));
  compact := replace(flat, ' ', '');
  quote_count := length(definition) - length(replace(definition, '''', ''));

  if position('^[a-z0-9-]{1,64}$' in flat) = 0
     or position('registered_source_id' in flat) = 0
     or position('adapter_id=platform' in compact) = 0
     or position('adapter_version' in flat) = 0
     or position('solusquare' in flat) = 0
     or position('sfra' in flat) = 0
     or position('shopify' in flat) = 0
     or position('vtex' in flat) > 0
     or quote_count <> 8
     or position('solusquare' in flat) > position('sfra' in flat)
     or position('sfra' in flat) > position('shopify' in flat)
     or (
       position('between1and32' in compact) = 0
       and not (
         position('>=1' in compact) > 0
         and position('<=32' in compact) > 0
         and (
           position('char_length' in flat) > 0
           or position('character_length' in flat) > 0
         )
       )
     ) then
    raise exception 'refusing to replace athena_monitor_sources_identity_chk because its predicates are not the preserved identity check';
  end if;

  body := regexp_replace(definition, '''[^'']*''', '', 'g');
  body := regexp_replace(body, '::[[:space:]]*[A-Za-z_][A-Za-z0-9_]*', '', 'g');
  words := regexp_split_to_array(lower(regexp_replace(body, '[^a-zA-Z_]+', ' ', 'g')), ' ');

  foreach word in array words loop
    if word is null or word = '' then
      continue;
    end if;
    if word = any (array[
      'check',
      'registered_source_id',
      'platform',
      'adapter_id',
      'adapter_version',
      'char_length',
      'character_length',
      'and',
      'in',
      'any',
      'array',
      'between'
    ]) then
      continue;
    end if;
    raise exception 'athena_monitor_sources_identity_chk has an unexpected token: %', word;
  end loop;
end
$identity_guard$;

alter table public.athena_monitor_sources
  drop constraint athena_monitor_sources_identity_chk;

alter table public.athena_monitor_sources
  add constraint athena_monitor_sources_identity_chk
  check (
    registered_source_id ~ '^[a-z0-9-]{1,64}$'
    and platform in ('solusquare', 'sfra', 'shopify', 'vtex')
    and adapter_id = platform
    and char_length(adapter_version) between 1 and 32
  );

do $identity_replaced$
declare
  definition text;
  validated boolean;
  flat text;
  compact text;
  body text;
  words text[];
  word text;
  quote_count integer;
begin
  select pg_get_constraintdef(con.oid), con.convalidated
    into definition, validated
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'athena_monitor_sources'
    and con.conname = 'athena_monitor_sources_identity_chk'
    and con.contype = 'c';

  flat := lower(regexp_replace(coalesce(definition, ''), '[[:space:]]+', ' ', 'g'));
  compact := replace(flat, ' ', '');
  quote_count := length(coalesce(definition, '')) - length(replace(coalesce(definition, ''), '''', ''));

  if validated is not true
     or position('^[a-z0-9-]{1,64}$' in flat) = 0
     or position('adapter_id=platform' in compact) = 0
     or position('solusquare' in flat) = 0
     or position('sfra' in flat) = 0
     or position('shopify' in flat) = 0
     or position('vtex' in flat) = 0
     or quote_count <> 10
     or position('solusquare' in flat) > position('sfra' in flat)
     or position('sfra' in flat) > position('shopify' in flat)
     or position('shopify' in flat) > position('vtex' in flat)
     or (
       position('between1and32' in compact) = 0
       and not (
         position('>=1' in compact) > 0
         and position('<=32' in compact) > 0
       )
     ) then
    raise exception 'athena_monitor_sources_identity_chk was not replaced by a validated vtex identity check';
  end if;

  body := regexp_replace(definition, '''[^'']*''', '', 'g');
  body := regexp_replace(body, '::[[:space:]]*[A-Za-z_][A-Za-z0-9_]*', '', 'g');
  words := regexp_split_to_array(lower(regexp_replace(body, '[^a-zA-Z_]+', ' ', 'g')), ' ');

  foreach word in array words loop
    if word is null or word = '' then
      continue;
    end if;
    if word = any (array[
      'check',
      'registered_source_id',
      'platform',
      'adapter_id',
      'adapter_version',
      'char_length',
      'character_length',
      'and',
      'in',
      'any',
      'array',
      'between'
    ]) then
      continue;
    end if;
    raise exception 'replacement athena_monitor_sources_identity_chk has an unexpected token: %', word;
  end loop;
end
$identity_replaced$;

commit;
