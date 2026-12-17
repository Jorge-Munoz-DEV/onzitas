begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

-- 1. Dispatcher function exists.
select ok(
  to_regprocedure('public.invoke_messaging_cron_dispatch()') is not null,
  'invoke_messaging_cron_dispatch() exists'
);

-- 2. Web roles cannot execute the SECURITY DEFINER dispatcher.
select ok(
  not has_function_privilege('anon', 'public.invoke_messaging_cron_dispatch()', 'execute')
    and not has_function_privilege('authenticated', 'public.invoke_messaging_cron_dispatch()', 'execute'),
  'anon and authenticated cannot execute the cron dispatcher'
);

-- 3. pg_cron job exists with the required */5 * * * * cadence.
select ok(
  exists (
    select 1 from cron.job
    where jobname = 'onzitas-messaging-dispatch'
      and schedule = '*/5 * * * *'
      and command like '%invoke_messaging_cron_dispatch%'
  ),
  'pg_cron schedules onzitas-messaging-dispatch every 5 minutes'
);

-- 4. Dispatcher uses pg_net and requires configured secret/url (skips safely).
select ok(
  position('net.http_post' in pg_get_functiondef('public.invoke_messaging_cron_dispatch()'::regprocedure)) > 0
    and position('app.settings.cron_dispatch_url' in pg_get_functiondef('public.invoke_messaging_cron_dispatch()'::regprocedure)) > 0
    and position('vault.decrypted_secrets' in pg_get_functiondef('public.invoke_messaging_cron_dispatch()'::regprocedure)) > 0,
  'dispatcher reads URL/secret from Vault or database settings and posts via pg_net'
);

select * from finish();
rollback;
