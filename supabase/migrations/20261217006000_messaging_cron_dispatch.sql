-- T-036: single pg_cron + pg_net dispatcher for messaging (SPEC §11).
-- Every 5 minutes it POSTs to /api/internal/cron/dispatch with CRON_SECRET.
--
-- Configuration (never committed here):
--   Vault secrets `onzitas_cron_dispatch_url` and `onzitas_cron_secret`, or
--   database settings `app.settings.cron_dispatch_url` / `app.settings.cron_secret`.
--
-- The function is SECURITY DEFINER and revoked from anon/authenticated so web
-- clients can never trigger the internal endpoint or read the secret.

create or replace function public.invoke_messaging_cron_dispatch()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  select nullif(trim(decrypted_secret), '')
    into v_url
  from vault.decrypted_secrets
  where name = 'onzitas_cron_dispatch_url'
  limit 1;

  if v_url is null then
    v_url := nullif(trim(current_setting('app.settings.cron_dispatch_url', true)), '');
  end if;

  select nullif(trim(decrypted_secret), '')
    into v_secret
  from vault.decrypted_secrets
  where name = 'onzitas_cron_secret'
  limit 1;

  if v_secret is null then
    v_secret := nullif(trim(current_setting('app.settings.cron_secret', true)), '');
  end if;

  if v_url is null or v_secret is null then
    raise notice 'OnZitas cron dispatch skipped: dispatch URL or CRON_SECRET not configured';
    return null;
  end if;

  select net.http_post(
    url := v_url,
    body := jsonb_build_object('source', 'pg_cron'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 5000
  )
    into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.invoke_messaging_cron_dispatch() from public, anon, authenticated;
grant execute on function public.invoke_messaging_cron_dispatch() to postgres;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id
  from cron.job
  where jobname = 'onzitas-messaging-dispatch';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
end;
$$;

select cron.schedule(
  'onzitas-messaging-dispatch',
  '*/5 * * * *',
  'select public.invoke_messaging_cron_dispatch();'
);
