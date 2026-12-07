-- Athena V3 MONITOR-3 Gate M3.8J.1.
-- Additive replacement of recover_athena_monitor_jobs.
-- Do not apply this file from application code.
-- Do not apply this file to production from the local validation session.
--
-- The previous function rewrote every source_coverage element to partial.
-- Expiration now keeps completed, partial, failed, blocked, and cancelled
-- retailer rows and interrupts only pending, discovering, and extracting rows.
-- retailerOutcomes is rebuilt from that coverage. Observations and
-- last_successful_job_id are not modified. The signature and grants stay the same.
-- A row locked by finalization is skipped. The terminal status is decided by the lock holder.

create or replace function public.recover_athena_monitor_jobs()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_cancelled integer := 0;
  v_browser integer := 0;
  v_deadline integer := 0;
begin
  update public.athena_monitor_jobs
  set
    status = 'cancelled',
    completed_at = coalesce(completed_at, v_now),
    updated_at = v_now,
    claim_expires_at = null,
    error_code = coalesce(error_code, 'CANCELLED'),
    error_message = coalesce(
      error_message,
      'Cancellation was requested and the processing lease expired.'
    )
  where status = 'processing'
    and cancellation_requested_at is not null
    and claim_expires_at is not null
    and claim_expires_at < v_now;
  get diagnostics v_cancelled = row_count;

  with expired_browser as (
    select
      candidate.id,
      coalesce((
        select jsonb_agg(
          case
            when coverage.element->>'status' in ('completed', 'partial', 'failed', 'blocked', 'cancelled')
              then coverage.element
            else coverage.element || jsonb_build_object(
              'status', 'partial',
              'discoveryStatus', 'partial',
              'discoveryCoverageId', null,
              'errorCode', 'COLLECTION_INTERRUPTED'
            )
          end
          order by coverage.ordinality
        )
        from jsonb_array_elements(coalesce(candidate.source_coverage, '[]'::jsonb))
          with ordinality as coverage(element, ordinality)
      ), '[]'::jsonb) as coverage,
      coalesce((
        select jsonb_object_agg(
          coverage.element->>'sourceId',
          case
            when coverage.element->>'status' = 'completed' then 'completed'
            when coverage.element->>'status' = 'blocked' then 'blocked'
            when coverage.element->>'status' = 'failed' then 'failed'
            when coverage.element->>'status' = 'cancelled' then 'cancelled'
            else 'partial'
          end
        ) filter (where nullif(coverage.element->>'sourceId', '') is not null)
        from jsonb_array_elements(coalesce(candidate.source_coverage, '[]'::jsonb))
          with ordinality as coverage(element, ordinality)
      ), '{}'::jsonb) as outcomes
    from public.athena_monitor_jobs as candidate
    where candidate.status = 'processing'
      and candidate.cancellation_requested_at is null
      and candidate.execution_deadline_at is not null
      and candidate.execution_deadline_at <= v_now
      and candidate.claim_expires_at is not null
      and candidate.claim_expires_at < v_now
      and (
        candidate.progress->>'acquisitionMode' = 'BROWSER_COMPANION'
        or candidate.claimed_by = 'browser-companion'
      )
    for update of candidate skip locked
  )
  update public.athena_monitor_jobs as job
  set
    status = 'partial',
    completed_at = coalesce(job.completed_at, v_now),
    updated_at = v_now,
    claim_expires_at = null,
    error_code = coalesce(job.error_code, 'COLLECTION_INTERRUPTED'),
    error_message = coalesce(
      job.error_message,
      case
        when coalesce(job.progress->>'companionPhase', '') = 'awaiting'
          and coalesce(job.progress->>'familiesPersisted', '0') = '0'
        then 'The companion did not start before the waiting deadline. Accepted observations were kept. Coverage is partial.'
        else 'The companion collection expired before finalization. Accepted observations were kept. Coverage is partial.'
      end
    ),
    progress = job.progress || jsonb_build_object(
      'coverageClass', 'partial_sample',
      'companionPhase', null,
      'updatedAt', v_now,
      'retailerOutcomes', expired_browser.outcomes
    ),
    source_coverage = expired_browser.coverage
  from expired_browser
  where job.id = expired_browser.id;
  get diagnostics v_browser = row_count;

  update public.athena_monitor_jobs
  set
    status = 'failed',
    completed_at = coalesce(completed_at, v_now),
    updated_at = v_now,
    claim_expires_at = null,
    error_code = coalesce(error_code, 'EXECUTION_DEADLINE'),
    error_message = coalesce(
      error_message,
      'Execution deadline passed before the job finished.'
    )
  where status = 'processing'
    and cancellation_requested_at is null
    and execution_deadline_at is not null
    and execution_deadline_at <= v_now
    and claim_expires_at is not null
    and claim_expires_at < v_now
    and coalesce(progress->>'acquisitionMode', '') <> 'BROWSER_COMPANION'
    and coalesce(claimed_by, '') <> 'browser-companion';
  get diagnostics v_deadline = row_count;

  return v_cancelled + v_browser + v_deadline;
end;
$$;

comment on function public.recover_athena_monitor_jobs() is
  'Idempotent recovery. Cancelled leases become cancelled. Expired browser executions become partial, keep finished retailer coverage, interrupt only open retailers, and do not move last_successful_job_id. Other expired executions become failed. A row locked by finalization is left to that transaction.';

revoke all on function public.recover_athena_monitor_jobs() from public;
revoke all on function public.recover_athena_monitor_jobs() from anon;
revoke all on function public.recover_athena_monitor_jobs() from authenticated;
grant execute on function public.recover_athena_monitor_jobs() to service_role;
