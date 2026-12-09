-- Athena Monitor WSI-6C.
-- Records the service_role privilege correction already applied manually
-- on public.athena_monitor_weekly_indicators.
-- The original weekly-indicator migration is unchanged.
-- Source record only. Do not execute this file again.

REVOKE ALL PRIVILEGES
ON TABLE public.athena_monitor_weekly_indicators
FROM service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.athena_monitor_weekly_indicators
TO service_role;
