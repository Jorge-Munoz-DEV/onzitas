begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('85000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'queue-live-owner@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, address, lat, lng, is_onboarding_complete, late_tolerance_min)
overriding system value values (
  987001,
  '77777777-5555-4777-8777-777777777775',
  'queue-live-test',
  'Estudio Queue Live',
  'America/Bogota',
  'Calle 11 # 21-31',
  4.60971,
  -74.08175,
  true,
  15
);

insert into public.professionals (id, uuid, business_id, user_id, display_name, is_active)
overriding system value values (
  997001,
  '88888888-5555-4888-8888-888888888885',
  987001,
  '85000000-0000-4000-8000-000000000005',
  'Profesional Queue Live',
  true
);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values (
  977001,
  '99999999-5555-4999-8999-999999999995',
  987001,
  997001,
  'Servicio Queue Live',
  30000,
  30,
  true,
  0
);

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end)
select 987001, 997001, day, true, '09:00', '18:00', '12:00', '13:00'
from generate_series(0, 6) as day;

insert into public.customers (id, uuid, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values
  (967001, '55555555-5555-4555-8555-555555555555', 987001, 'Titular Queue', '+573001110001', now()),
  (967002, '55555555-6666-4555-8555-555555555556', 987001, 'Tercero Secreto', '+573001110002', now());

insert into public.queue_entries (
  id, uuid, access_token, business_id, professional_id, customer_id, queue_date,
  position, manual_offset_min, status, origin
) overriding system value values
  (
    947001,
    '44444444-5555-4555-8555-555555555551',
    '11111111111111111111111111111111',
    987001,
    997001,
    967001,
    (now() at time zone 'America/Bogota')::date,
    1,
    0,
    'esperando',
    'qr'
  ),
  (
    947002,
    '44444444-6666-4555-8555-555555555552',
    '22222222222222222222222222222222',
    987001,
    997001,
    967002,
    (now() at time zone 'America/Bogota')::date,
    2,
    5,
    'esperando',
    'qr'
  );

insert into public.queue_entry_services (
  queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values
  (947001, 977001, 'Servicio Queue Live', 30000, 30),
  (947002, 977001, 'Servicio Queue Live', 30000, 30);

-- Cancelled appointment today must be excluded from get_queue_day_context.
insert into public.appointments (
  id, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  947099, 987001, 997001, 967002,
  now() + interval '30 minutes', now() + interval '60 minutes',
  30000, 30, 'cancelada', 'manual'
);

-- A single-service completed session feeds the moving average without
-- exposing its sequential id through the public projection.
insert into public.sessions (
  id, uuid, business_id, professional_id, customer_id, started_at, ended_at,
  target_duration_min, duration_sec
) overriding system value values (
  937001,
  '33333333-5555-4555-8555-555555555553',
  987001,
  997001,
  967001,
  now() - interval '90 minutes',
  now() - interval '60 minutes',
  45,
  1800
);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, is_extra)
values (937001, 977001, 'Servicio Queue Live', 30000, 30, false);

-- Two more single-item quantity=1 samples (1800s and 2400s), one quantity=2
-- session that must never count as a sample, and the active single-service
-- session whose historical mean is (1800 + 1800 + 2400) / 3 / 60 = 33 min.
insert into public.sessions (
  id, uuid, business_id, professional_id, customer_id, started_at, ended_at,
  target_duration_min, duration_sec
) overriding system value values
  (937002, '33333333-5555-4555-8555-555555555554', 987001, 997001, 967001, now() - interval '80 minutes', now() - interval '50 minutes', 30, 1800),
  (937003, '33333333-5555-4555-8555-555555555555', 987001, 997001, 967001, now() - interval '70 minutes', now() - interval '40 minutes', 40, 2400),
  (937004, '33333333-5555-4555-8555-555555555556', 987001, 997001, 967001, now() - interval '15 minutes', now() - interval '5 minutes', 60, 9999),
  (937005, '33333333-5555-4555-8555-555555555557', 987001, 997001, 967001, now() - interval '10 minutes', null, 30, null);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
values
  (937002, 977001, 'Servicio Queue Live', 30000, 30, 1, false),
  (937003, 977001, 'Servicio Queue Live', 30000, 40, 1, false),
  (937004, 977001, 'Servicio Queue Live', 30000, 30, 2, false),
  (937005, 977001, 'Servicio Queue Live', 30000, 30, 1, false);

select ok(
  exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'queue_entries'
  ),
  'queue_entries is part of the supabase_realtime publication'
);

select ok(
  exists (
    select 1
    from realtime.messages
    where topic = 'queue-entry:44444444-5555-4555-8555-555555555551'
  ),
  'queue inserts emit a public Realtime broadcast for their token view'
);

select ok(
  not exists (
    select 1
    from realtime.messages
    where topic = 'queue-entry:44444444-5555-4555-8555-555555555551'
      and payload::text like '%+573001110001%'
  ),
  'Realtime payload never carries customer phones'
);

select ok(
  not exists (
    select 1
    from realtime.messages
    where topic like 'queue-day:queue-live-test:%'
  ),
  'queue inserts never emit the day-wide topic'
);

select ok(
  not exists (
    select 1
    from realtime.messages
    where topic = 'queue-entry:44444444-5555-4555-8555-555555555551'
      and payload::text like '%Titular Queue%'
  ),
  'Realtime payload never carries customer names'
);

select ok(
  has_function_privilege('anon', 'public.get_queue_day_context(text, text)', 'execute'),
  'anon may execute the token-scoped queue context'
);

set local role anon;

select is(
  public.get_queue_day_context('11111111111111111111111111111111') ->> 'type',
  'queue',
  'token resolves the queue day context'
);

select is(
  public.get_queue_day_context('11111111111111111111111111111111') -> 'entry' ->> 'position',
  '1',
  'the token holder receives its own position'
);

select is(
  jsonb_array_length(public.get_queue_day_context('11111111111111111111111111111111') -> 'queue_entries'),
  2,
  'the context lists the active queue composition'
);

select is(
  jsonb_array_length(public.get_queue_day_context('11111111111111111111111111111111') -> 'working_hours'),
  7,
  'the context includes the full weekly schedule'
);

select ok(
  public.get_queue_day_context('11111111111111111111111111111111')::text not like '%Tercero Secreto%',
  'third-party names never leave Postgres'
);

select ok(
  public.get_queue_day_context('11111111111111111111111111111111')::text not like '%+573001110002%',
  'third-party phones never leave Postgres'
);

select ok(
  public.get_queue_day_context('11111111111111111111111111111111')::text not like '%947001%'
  and public.get_queue_day_context('11111111111111111111111111111111')::text not like '%977001%',
  'the public projection never exposes sequential ids'
);

select is(
  public.get_queue_day_context('11111111111111111111111111111111') -> 'history' -> 0 ->> 'service_uuid',
  '99999999-5555-4999-8999-999999999995',
  'service history is keyed by public uuid'
);

select is(
  (public.get_queue_day_context('11111111111111111111111111111111') -> 'business' ->> 'late_tolerance_min')::integer,
  15,
  'queue context exposes the business late tolerance'
);

select is(
  (public.get_queue_day_context('11111111111111111111111111111111') -> 'active_session' ->> 'historical_mean_min')::integer,
  33,
  'active session exposes the historical mean of its single service'
);

select ok(
  not exists (
    select 1
    from jsonb_array_elements(public.get_queue_day_context('11111111111111111111111111111111') -> 'history') as h
    where h ->> 'duration_sec' = '9999'
  ),
  'sessions with quantity > 1 never count as history samples'
);

select is(
  public.get_queue_day_context('0123456789abcdef0123456789abcdef'),
  null,
  'unknown tokens never resolve a context'
);

select throws_ok(
  $$select * from public.queue_entries$$,
  '42501',
  'permission denied for table queue_entries',
  'anon still cannot read queue_entries directly'
);

-- With fewer than 3 valid samples the historical mean is JSON null (key present).
reset role;
delete from public.sessions where id in (937002, 937003);
set local role anon;

select ok(
  (public.get_queue_day_context('11111111111111111111111111111111') -> 'active_session' ->> 'historical_mean_min') is null
    and (public.get_queue_day_context('11111111111111111111111111111111') -> 'active_session') ? 'historical_mean_min',
  'historical mean is null when fewer than 3 valid samples exist'
);

select is(
  public.get_queue_day_context('11111111111111111111111111111111') -> 'code',
  null,
  'active token context resolves without rate limit error'
);

-- Cancelled appointment never appears in public queue context.
select is(
  jsonb_array_length(public.get_queue_day_context('11111111111111111111111111111111') -> 'appointments'),
  0,
  'cancelled appointments are filtered out of queue day context'
);

-- Leaving turn 1 fans out a queue_changed signal to waiting peer turn 2 without PII or turn 1 UUID.
select ok(
  public.leave_queue('11111111111111111111111111111111')
);
reset role;
select ok(
  exists (
    select 1
    from realtime.messages m
    where m.topic = 'queue-entry:44444444-6666-4555-8555-555555555552'
      and m.event = 'queue_updated'
      and m.payload ->> 'reason' = 'queue_changed'
      and m.payload::text not like '%44444444-5555-4555-8555-555555555551%'
      and m.payload::text not like '%Cliente Uno%'
      and m.payload::text not like '%+573001110001%'
  ),
  'updating turn 1 notifies active peer turn 2 on its own topic without PII'
);

-- Token bucket exhausted: the context resolves to rate_limited.
reset role;
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values (
  'queue_context:' || encode(extensions.digest('11111111111111111111111111111111', 'sha256'), 'hex'),
  now(), 120, now() + interval '600 seconds'
)
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select is(
  public.get_queue_day_context('11111111111111111111111111111111') ->> 'code',
  'rate_limited',
  'exhausted token context bucket returns rate_limited'
);

-- IP bucket exhausted: rate_limited with that IP digest, normal without it.
reset role;
delete from public.public_rate_limits
where bucket_key = 'queue_context:' || encode(extensions.digest('11111111111111111111111111111111', 'sha256'), 'hex');
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values ('queue_context_ip:' || repeat('a', 64), now(), 300, now() + interval '600 seconds')
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select is(
  public.get_queue_day_context('11111111111111111111111111111111', repeat('a', 64)) ->> 'code',
  'rate_limited',
  'exhausted IP context bucket returns rate_limited'
);

select is(
  public.get_queue_day_context('22222222222222222222222222222222') ->> 'type',
  'queue',
  'under the token limit and without IP digest the context resolves normally'
);

reset role;

select * from finish();
rollback;
