begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('71000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'live-status@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, is_onboarding_complete)
overriding system value values
  (982001, '33333333-cccc-4333-8333-333333333333', 'live-status-biz', 'Negocio En Vivo', true),
  (982002, '44444444-dddd-4444-8444-444444444444', 'draft-status-biz', 'Negocio Borrador', false);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (992001, 982001, '71000000-0000-4000-8000-000000000001', 'Pro En Vivo');

insert into public.services (id, business_id, professional_id, name, price_cop, duration_min)
overriding system value values (972001, 982001, 992001, 'Servicio Base', 25000, 35);

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time)
select 982001, 992001, d, true, '00:00'::time, '23:59'::time
from generate_series(0, 6) as d;

insert into public.customers (id, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values (962001, 982001, 'Cliente Privado', '+573009998877', now());

insert into public.queue_entries (id, business_id, professional_id, customer_id, queue_date, position, status, origin)
overriding system value values (
  952001,
  982001,
  992001,
  962001,
  (now() at time zone 'America/Bogota')::date,
  1,
  'esperando',
  'qr'
);

insert into public.queue_entry_services (queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot)
values (952001, 972001, 'Servicio Base', 25000, 35);

set local role anon;

select is(
  public.get_public_business_live_context('draft-status-biz'),
  null,
  'unpublished business returns null live status'
);

select is(
  (public.get_public_business_live_context('live-status-biz') ->> 'waiting_queue_count')::integer,
  1,
  'live status reports active waiting queue count for today'
);

select is(
  (public.get_public_business_live_context('live-status-biz') -> 'queue_entries' -> 0 ->> 'duration_min')::integer,
  35,
  'live context exposes snapshot duration of the waiting turn for the pure prediction engine'
);

select ok(
  public.get_public_business_live_context('live-status-biz')::text not like '%Cliente Privado%'
    and public.get_public_business_live_context('live-status-biz')::text not like '%3009998877%',
  'live status never leaks customer PII'
);

reset role;

select * from finish();
rollback;
