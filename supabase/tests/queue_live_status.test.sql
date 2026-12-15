begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('85000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'queue-live-owner@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, address, lat, lng, is_onboarding_complete)
overriding system value values (
  987001,
  '77777777-5555-4777-8777-777777777775',
  'queue-live-test',
  'Estudio Queue Live',
  'America/Bogota',
  'Calle 11 # 21-31',
  4.60971,
  -74.08175,
  true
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
    where topic = 'queue-entry:44444444-5555-4555-8555-555555555551'
      and payload::text like '%Titular Queue%'
  ),
  'Realtime payload never carries customer names'
);

select ok(
  has_function_privilege('anon', 'public.get_queue_day_context(text)', 'execute'),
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

select * from finish();
rollback;
