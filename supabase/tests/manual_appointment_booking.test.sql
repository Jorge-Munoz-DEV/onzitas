begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('77000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'manual-owner@test.local', '', now(), now(), now()),
  ('78000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'manual-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (987001, '77777777-aaaa-4777-8777-777777777771', 'manual-agenda-own', 'Estudio Agenda Propia', 'America/Bogota', true),
  (987002, '77777777-bbbb-4777-8777-777777777772', 'manual-agenda-other', 'Estudio Agenda Ajena', 'America/Bogota', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (997001, 987001, '77000000-0000-4000-8000-000000000001', 'Profesional Agenda'),
  (997002, 987002, '78000000-0000-4000-8000-000000000002', 'Profesional Ajeno');

-- Open all 7 days 09:00-19:00 with break 12:00-13:00 so any calendar day works deterministically.
insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end)
select 987001, 997001, d, true, '09:00'::time, '19:00'::time, '12:00'::time, '13:00'::time
from generate_series(0, 6) as d;

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end)
select 987002, 997002, d, true, '09:00'::time, '19:00'::time, null, null
from generate_series(0, 6) as d;

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (977001, '77777777-1111-4777-8777-777777777771', 987001, 997001, 'Servicio Base', 25000, 40, true, 0),
  (977002, '77777777-2222-4777-8777-777777777772', 987001, 997001, 'Servicio Extra', 15000, 20, true, 1),
  (977003, '77777777-3333-4777-8777-777777777773', 987001, 997001, 'Servicio Inactivo', 18000, 30, false, 2),
  (977004, '77777777-4444-4777-8777-777777777774', 987002, 997002, 'Servicio Ajeno', 30000, 30, true, 0);

-- Existing customer who had previously opted in to WhatsApp on public web: manual booking must preserve consent.
insert into public.customers (id, business_id, full_name, phone_e164, whatsapp_opt_in, whatsapp_opt_in_at, data_policy_accepted_at)
overriding system value values
  (967001, 987001, 'Cliente Recurrente', '+573009998877', true, now() - interval '5 days', now() - interval '5 days');

-- Punctual time_off tomorrow 16:00-17:00 America/Bogota.
insert into public.time_off (business_id, professional_id, starts_at, ends_at, reason)
values (
  987001,
  997001,
  ((((now() at time zone 'America/Bogota')::date + 1) + '16:00'::time) at time zone 'America/Bogota'),
  ((((now() at time zone 'America/Bogota')::date + 1) + '17:00'::time) at time zone 'America/Bogota'),
  'Trámite'
);

-- 1. Anonymous callers have no execute privilege on create_manual_appointment.
select ok(
  not has_function_privilege('anon', 'public.create_manual_appointment(uuid[], timestamptz, text, text)', 'execute'),
  'anonymous callers cannot execute create_manual_appointment'
);

-- 2. Authenticated professional books a manual appointment for a new customer tomorrow at 10:00 Bogotá.
set local role authenticated;
select set_config('request.jwt.claim.sub', '77000000-0000-4000-8000-000000000001', true);

create temporary table manual_first_res as
select public.create_manual_appointment(
  array[
    '77777777-1111-4777-8777-777777777771'::uuid,
    '77777777-2222-4777-8777-777777777772'::uuid
  ],
  ((((now() at time zone 'America/Bogota')::date + 1) + '10:00'::time) at time zone 'America/Bogota'),
  '  Andrés Gómez  ',
  '+573105554433'
) as body;

select is(
  (select (body ->> 'ok')::boolean from manual_first_res),
  true,
  'owner creates a multi-service manual appointment'
);

select is(
  (select (body ->> 'total_price_cop')::integer from manual_first_res),
  40000,
  'manual appointment sums service snapshot prices (25000 + 15000)'
);

select is(
  (select (body ->> 'total_duration_min')::integer from manual_first_res),
  60,
  'manual appointment sums service snapshot durations (40 + 20)'
);

reset role;

-- 3. Stored appointment has origin = 'manual', status = 'programada', two snapshots, usage_event, and unfabricated consent.
select ok(
  exists (
    select 1
    from public.appointments a
    join public.customers c on c.id = a.customer_id
    where a.business_id = 987001
      and a.professional_id = 997001
      and a.origin = 'manual'
      and a.status = 'programada'
      and c.full_name = 'Andrés Gómez'
      and c.whatsapp_opt_in = false
      and c.data_policy_accepted_at is null
  ),
  'new manual customer keeps whatsapp_opt_in = false and null data_policy_accepted_at'
);

select is(
  (select count(*)::integer
   from public.appointment_services aps
   join public.appointments a on a.id = aps.appointment_id
   where a.business_id = 987001),
  2,
  'both service snapshots are persisted in appointment_services'
);

select ok(
  exists (
    select 1
    from public.usage_events ue
    where ue.business_id = 987001
      and ue.professional_id = 997001
      and ue.event_type = 'booking_created'
      and ue.origin = 'manual'
  ),
  'usage_events records booking_created with origin = manual'
);

-- 4. Overlapping manual booking on [10:30, 11:10) hits btree_gist EXCLUDE -> slot_taken.
set local role authenticated;
select set_config('request.jwt.claim.sub', '77000000-0000-4000-8000-000000000001', true);

select is(
  public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '10:30'::time) at time zone 'America/Bogota'),
    'Otro Cliente',
    '+573109990000'
  ) ->> 'code',
  'slot_taken',
  'overlapping slot is rejected cleanly by btree_gist EXCLUDE as slot_taken'
);

-- 5. Break conflict (11:30 + 40 min -> 12:10 overlaps 12:00-13:00 break).
select is(
  public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '11:30'::time) at time zone 'America/Bogota'),
    'Cliente Almuerzo',
    '+573109990001'
  ) ->> 'code',
  'break_conflict',
  'slot overlapping scheduled break returns break_conflict'
);

-- 6. Time-off conflict (15:30 + 40 min -> 16:10 overlaps 16:00-17:00 time_off).
select is(
  public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '15:30'::time) at time zone 'America/Bogota'),
    'Cliente Bloqueo',
    '+573109990002'
  ) ->> 'code',
  'time_off_conflict',
  'slot overlapping time_off returns time_off_conflict'
);

-- 7. Outside working hours (18:30 + 40 min -> 19:10 exceeds 19:00 closing).
select is(
  public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '18:30'::time) at time zone 'America/Bogota'),
    'Cliente Cierre',
    '+573109990003'
  ) ->> 'code',
  'outside_working_hours',
  'slot exceeding shift closing returns outside_working_hours'
);

-- 8. Past slot is rejected with slot_in_past.
select is(
  public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    date_trunc('hour', now() - interval '2 hours'),
    'Cliente Pasado',
    '+573109990004'
  ) ->> 'code',
  'slot_in_past',
  'past timestamp returns slot_in_past'
);

-- 9. Inactive or cross-tenant service UUIDs return service_not_available.
select is(
  public.create_manual_appointment(
    array['77777777-3333-4777-8777-777777777773'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '14:00'::time) at time zone 'America/Bogota'),
    'Cliente Inactivo',
    '+573109990005'
  ) ->> 'code',
  'service_not_available',
  'inactive service is rejected as service_not_available'
);

select is(
  public.create_manual_appointment(
    array['77777777-4444-4777-8777-777777777774'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '14:00'::time) at time zone 'America/Bogota'),
    'Cliente Ajeno',
    '+573109990006'
  ) ->> 'code',
  'service_not_available',
  'another tenant service uuid is rejected as service_not_available'
);

-- 10. Manual booking for an existing opted-in customer preserves their WhatsApp and data-policy consent.
select is(
  (public.create_manual_appointment(
    array['77777777-1111-4777-8777-777777777771'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '14:00'::time) at time zone 'America/Bogota'),
    'Cliente Recurrente Actualizado',
    '+573009998877'
  ) ->> 'ok')::boolean,
  true,
  'existing customer can be booked manually in a free afternoon slot'
);

reset role;

select ok(
  (select full_name = 'Cliente Recurrente Actualizado'
      and whatsapp_opt_in = true
      and data_policy_accepted_at is not null
   from public.customers
   where id = 967001),
  'existing customer WhatsApp opt-in and Ley 1581 timestamp are preserved on manual upsert'
);

-- 11. Cross-tenant RLS check: another authenticated professional cannot read these appointments.
set local role authenticated;
select set_config('request.jwt.claim.sub', '78000000-0000-4000-8000-000000000002', true);
select is(
  (select count(*)::integer from public.appointments where business_id = 987001),
  0,
  'another professional cannot read appointments of business 987001 under RLS'
);
reset role;

select * from finish();
rollback;
