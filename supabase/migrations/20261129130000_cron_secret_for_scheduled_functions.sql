-- The two scheduled Edge Functions (daily-report, daily-ticket-update) were
-- callable by anyone on the internet (no login, no secret): anyone could make
-- the portal send the daily report email or post auto-comments on tickets.
--
-- They are now protected by a shared secret that is generated INSIDE the
-- database and never leaves it:
--   * stored in private.app_secrets (not reachable through the API),
--   * sent by the pg_cron jobs in the x-cron-secret header,
--   * checked by the functions through verify_cron_secret() (service_role only).
-- Manual "Run now" buttons keep working: they call with an admin login instead.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.app_secrets FROM PUBLIC, anon, authenticated;

INSERT INTO private.app_secrets (key, value)
VALUES ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.verify_cron_secret(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT COALESCE(p_secret IS NOT NULL AND p_secret = (SELECT value FROM private.app_secrets WHERE key = 'cron_secret'), false);
$$;

REVOKE EXECUTE ON FUNCTION public.verify_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cron_secret(text) TO service_role;

-- Existing cron jobs now send the secret.
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'auto-comment-tickets'),
  command := $c$select net.http_post(
    url:='https://ybacrvdkbgljdykdogpz.supabase.co/functions/v1/daily-ticket-update',
    headers:=jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where key = 'cron_secret')),
    body:='{}'::jsonb
  );$c$
);

SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'daily-ticket-report'),
  command := $c$select net.http_post(
    url:='https://ybacrvdkbgljdykdogpz.supabase.co/functions/v1/daily-report',
    headers:=jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where key = 'cron_secret')),
    body:='{}'::jsonb
  );$c$
);

-- The admin "schedule" screen re-creates the daily report job: keep the secret there too.
CREATE OR REPLACE FUNCTION public.set_daily_report_schedule(p_hour_utc integer, p_minute_utc integer, p_days text DEFAULT '*'::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'daily-ticket-report';

  PERFORM cron.schedule(
    'daily-ticket-report',
    format('%s %s * * %s', p_minute_utc, p_hour_utc, p_days),
    $c$select net.http_post(
      url:='https://ybacrvdkbgljdykdogpz.supabase.co/functions/v1/daily-report',
      headers:=jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.app_secrets where key = 'cron_secret')),
      body:='{}'::jsonb
    );$c$
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_daily_report_schedule(p_hour_utc integer, p_minute_utc integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  PERFORM public.set_daily_report_schedule(p_hour_utc, p_minute_utc, '*');
END;
$function$;
