begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select ok(
  has_function_privilege('anon', 'public.consume_public_read_rate_limit(text,text)', 'execute'),
  'anonymous public read client can call the read rate limiter'
);

select ok(
  not has_function_privilege('authenticated', 'public.consume_public_read_rate_limit(text,text)', 'execute'),
  'authenticated role cannot call the read rate limiter'
);

set local role anon;

select is(
  public.consume_public_read_rate_limit('slugs', null),
  '{"allowed": true, "retry_after_sec": 0}'::jsonb,
  'missing IP hash fails open without consuming a bucket'
);

select throws_ok(
  $$select public.consume_public_read_rate_limit('unknown', repeat('a', 64))$$,
  '22023',
  'invalid_rate_limit_route',
  'unknown route keys are rejected'
);

with calls as materialized (
  select attempt, public.consume_public_read_rate_limit('availability', repeat('b', 64)) as result
  from generate_series(1, 61) as attempt
)
select ok(
  (select count(*)::integer from calls where (result ->> 'allowed')::boolean) = 60
  and (
    select (result ->> 'allowed')::boolean = false
      and (result ->> 'retry_after_sec')::integer >= 1
    from calls
    where attempt = 61
  ),
  '61st availability probe in the same minute is rate limited with retry guidance'
);

select is(
  public.consume_public_read_rate_limit('slugs', repeat('b', 64)) ->> 'allowed',
  'true',
  'route buckets are independent for the same IP hash'
);

reset role;

select * from finish();
rollback;
