begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('79000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'lifecycle-owner@test.local', '', now(), now(), now()),
  ('79000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'lifecycle-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (988001, '79999999-aaaa-4999-8999-999999999991', 'lifecycle-agenda-own', 'Estudio Ciclo Citas', 'America/Bogota', true),
  (988002, '79999999-bbbb-4999-8999-999999999992', 'lifecycle-agenda-other', 'Estudio Ciclo Ajeno', 'America/Bogota', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (998001, 988001, '79000000-0000-4000-8000-000000000001', 'Profesional Ciclo'),
  (998002, 988002, '79000000-0000-4000-8000-000000000002', 'Profesional Ajeno');

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end)
select 988001, 998001, d, true, '09:00'::time, '19:00'::time, '12:00'::time, '13:00'::time
from generate_series(0, 6) as d;

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end)
select 988002, 998002, d, true, '09:00'::time, '19:00'::time, null, null
from generate_series(0, 6) as d;

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (978001, '79999999-1111-4999-8999-999999999991', 988001, 998001, 'Servicio Ciclo', 28000, 40, true, 0);

insert into public.time_off (business_id, professional_id, starts_at, ends_at, reason)
values (
  988001,
  998001,
  ((((now() at time zone 'America/Bogota')::date + 1) + '16:00'::time) at time zone 'America/Bogota'),
  ((((now() at time zone 'America/Bogota')::date + 1) + '17:00'::time) at time zone 'America/Bogota'),
  'Diligencia'
);

-- Seed an already-started appointment (`starts_at <= now()`) to test valid `no_asistio`.
insert into public.customers (id, business_id, full_name, phone_e164, whatsapp_opt_in)
overriding system value values
  (968001, 988001, 'Cliente Tardío', '+573110009999', false);

insert into public.appointments (
  id,
  uuid,
  business_id,
  professional_id,
  customer_id,
  starts_at,
  ends_at,
  total_price_cop,
  total_duration_min,
  status,
  origin
)
overriding system value values (
  958001,
  '79999999-cccc-4999-8999-999999999993',
  988001,
  998001,
  968001,
  date_trunc('minute', now() - interval '20 minutes'),
  date_trunc('minute', now() - interval '20 minutes') + interval '40 minutes',
  28000,
  40,
  'programada',
  'manual'
);

-- 1-2. Anonymous callers cannot execute either lifecycle RPC.
select ok(
  not has_function_privilege(
    'anon',
    'public.transition_professional_appointment_status(uuid, text)',
    'execute'
  ),
  'anon cannot execute transition_professional_appointment_status'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.reschedule_professional_appointment(uuid, timestamptz)',
    'execute'
  ),
  'anon cannot execute reschedule_professional_appointment'
);

-- Seed two future manual appointments for tomorrow in America/Bogota:
-- appt_one at 10:00-10:40, appt_two at 14:00-14:40.
set local role authenticated;
select set_config('request.jwt.claim.sub', '79000000-0000-4000-8000-000000000001', true);

create temporary table seeded_appts as
select
  (public.create_manual_appointment(
    array['79999999-1111-4999-8999-999999999991'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '10:00'::time) at time zone 'America/Bogota'),
    'Cliente Uno',
    '+573110001111'
  ) ->> 'appointment_uuid')::uuid as appt_one,
  (public.create_manual_appointment(
    array['79999999-1111-4999-8999-999999999991'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '14:00'::time) at time zone 'America/Bogota'),
    'Cliente Dos',
    '+573110002222'
  ) ->> 'appointment_uuid')::uuid as appt_two;

-- 3-4. Cross-tenant isolation: another authenticated professional receives not_found.
select set_config('request.jwt.claim.sub', '79000000-0000-4000-8000-000000000002', true);

select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'cancelada'
  ) ->> 'code',
  'not_found',
  'another professional cannot transition an appointment from business 988001'
);

select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '11:00'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'not_found',
  'another professional cannot reschedule an appointment from business 988001'
);

-- Switch back to owner.
select set_config('request.jwt.claim.sub', '79000000-0000-4000-8000-000000000001', true);

-- 5. Valid transition programada -> confirmada.
select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'confirmada'
  ) ->> 'status',
  'confirmada',
  'owner confirms a programada appointment'
);

-- 6. Duplicate confirmada -> confirmada is rejected by strict transition check.
select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'confirmada'
  ) ->> 'code',
  'invalid_transition',
  'confirmada -> confirmada is rejected as invalid_transition'
);

-- 7. Direct panel transition to session-only statuses (en_curso / completada) is rejected.
select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'en_curso'
  ) ->> 'code',
  'invalid_transition',
  'panel RPC rejects direct transition to en_curso without atomic session start'
);

-- 8-9. Rescheduling confirmada appt_one across its own previous slot (10:00-10:40 -> 10:20-11:00) succeeds and preserves status.
create temporary table reschedule_ok as
select public.reschedule_professional_appointment(
  (select appt_one from seeded_appts),
  ((((now() at time zone 'America/Bogota')::date + 1) + '10:20'::time) at time zone 'America/Bogota')
) as body;

select is(
  (select (body ->> 'ok')::boolean from reschedule_ok),
  true,
  'rescheduling across own previous time window succeeds'
);

select is(
  (select body ->> 'status' from reschedule_ok),
  'confirmada',
  'rescheduling preserves confirmada status'
);

-- 10. Rescheduling appt_one into appt_two (13:30-14:10 overlaps 14:00-14:40) hits btree_gist EXCLUDE -> slot_taken.
select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '13:30'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'slot_taken',
  'rescheduling into another active appointment returns slot_taken'
);

-- 11. Rescheduling into break (11:30-12:10 overlaps 12:00-13:00) returns break_conflict.
select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '11:30'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'break_conflict',
  'rescheduling into scheduled break returns break_conflict'
);

-- 12. Rescheduling into time_off (15:30-16:10 overlaps 16:00-17:00) returns time_off_conflict.
select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '15:30'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'time_off_conflict',
  'rescheduling into time_off returns time_off_conflict'
);

-- 13. Rescheduling past closing (18:30-19:10 past 19:00) returns outside_working_hours.
select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '18:30'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'outside_working_hours',
  'rescheduling beyond closing hour returns outside_working_hours'
);

-- 14. Rescheduling into past returns slot_in_past.
select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    date_trunc('hour', now() - interval '2 hours')
  ) ->> 'code',
  'slot_in_past',
  'rescheduling into past returns slot_in_past'
);

-- 15. Valid transition confirmada -> cancelada records professional source and usage_event.
select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'cancelada'
  ) ->> 'status',
  'cancelada',
  'owner cancels confirmada appointment from panel'
);

reset role;

select ok(
  exists (
    select 1
    from public.appointments a
    where a.uuid = (select appt_one from seeded_appts)
      and a.status = 'cancelada'
      and a.cancelled_at is not null
      and a.cancellation_source = 'professional'
  ),
  'cancelled appointment stores cancelled_at and cancellation_source = professional'
);

select ok(
  exists (
    select 1
    from public.usage_events ue
    where ue.business_id = 988001
      and ue.professional_id = 998001
      and ue.event_type = 'appointment_cancelled'
      and ue.origin = 'panel'
      and (ue.metadata ->> 'appointment_uuid')::uuid = (select appt_one from seeded_appts)
  ),
  'usage_events logs appointment_cancelled with origin = panel'
);

-- 18-20. Terminal cancelada appointment rejects further transitions and rescheduling, and frees its slot.
set local role authenticated;
select set_config('request.jwt.claim.sub', '79000000-0000-4000-8000-000000000001', true);

select is(
  public.transition_professional_appointment_status(
    (select appt_one from seeded_appts),
    'no_asistio'
  ) ->> 'code',
  'invalid_transition',
  'cancelled appointment cannot transition to no_asistio'
);

select is(
  public.reschedule_professional_appointment(
    (select appt_one from seeded_appts),
    ((((now() at time zone 'America/Bogota')::date + 1) + '11:00'::time) at time zone 'America/Bogota')
  ) ->> 'code',
  'invalid_transition',
  'cancelled appointment cannot be rescheduled'
);

select is(
  (public.create_manual_appointment(
    array['79999999-1111-4999-8999-999999999991'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 1) + '10:20'::time) at time zone 'America/Bogota'),
    'Cliente Reemplazo',
    '+573110003333'
  ) ->> 'ok')::boolean,
  true,
  'cancelling appt_one frees 10:20-11:00 for a new booking'
);

-- 21. Audit M-3: future appointment (appt_two tomorrow 14:00) cannot be marked no_asistio before starts_at.
select is(
  public.transition_professional_appointment_status(
    (select appt_two from seeded_appts),
    'no_asistio'
  ) ->> 'code',
  'no_show_before_start',
  'future appointment rejects no_asistio with no_show_before_start'
);

-- 22-24. Valid transition programada -> no_asistio once starts_at <= now() logs appointment_no_show and locks terminal state.
select is(
  public.transition_professional_appointment_status(
    '79999999-cccc-4999-8999-999999999993'::uuid,
    'no_asistio'
  ) ->> 'status',
  'no_asistio',
  'owner marks already-started appointment as no_asistio'
);

select is(
  public.transition_professional_appointment_status(
    '79999999-cccc-4999-8999-999999999993'::uuid,
    'cancelada'
  ) ->> 'code',
  'invalid_transition',
  'no_asistio appointment cannot subsequently be cancelled'
);

reset role;

select ok(
  exists (
    select 1
    from public.usage_events ue
    where ue.business_id = 988001
      and ue.professional_id = 998001
      and ue.event_type = 'appointment_no_show'
      and ue.origin = 'panel'
      and (ue.metadata ->> 'appointment_uuid')::uuid = '79999999-cccc-4999-8999-999999999993'::uuid
  ),
  'usage_events logs appointment_no_show with origin = panel'
);

-- 25-26. Trigger defense-in-depth (B-1): direct SQL/RLS UPDATE attempting illegal state rollback or total_price_cop tampering raises 23514.
set local role authenticated;
select set_config('request.jwt.claim.sub', '79000000-0000-4000-8000-000000000001', true);

select throws_ok(
  'update public.appointments set status = ''programada'' where uuid = ''79999999-cccc-4999-8999-999999999993''::uuid',
  '23514',
  null,
  'BEFORE UPDATE trigger blocks direct table rollback from terminal no_asistio to programada'
);

select throws_ok(
  format(
    'update public.appointments set total_price_cop = 999999 where uuid = %L::uuid',
    (select appt_two from seeded_appts)
  ),
  '23514',
  null,
  'BEFORE UPDATE trigger blocks direct table mutation of total_price_cop'
);

reset role;

-- 27. Audit A-1: get_public_booking_context supports active session multi-item summed durations > 480 min bounded to <= 9600.
insert into public.sessions (id, business_id, professional_id, customer_id, started_at, target_duration_min)
overriding system value values
  (948001, 988001, 998001, 968001, now() - interval '10 minutes', 45);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
values
  (948001, 978001, 'Combo Largo', 120000, 300, 2, false);

set local role anon;

select is(
  (public.get_public_booking_context('lifecycle-agenda-own') #>> '{active_session,estimated_duration_min}')::integer,
  600,
  'get_public_booking_context preserves summed multi-item session duration > 480 min within [5, 9600]'
);

-- 28-29. Audit M-2: repeat public booking with p_whatsapp_opt_in = false preserves previously granted whatsapp_opt_in = true.
select is(
  (public.create_public_appointment(
    'lifecycle-agenda-own',
    array['79999999-1111-4999-8999-999999999991'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 2) + '10:00'::time) at time zone 'America/Bogota'),
    'Mariana Consentimiento',
    '+573201112233',
    true,
    true,
    null
  ) ->> 'ok')::boolean,
  true,
  'first public booking with whatsapp_opt_in = true succeeds'
);

select is(
  (public.create_public_appointment(
    'lifecycle-agenda-own',
    array['79999999-1111-4999-8999-999999999991'::uuid],
    ((((now() at time zone 'America/Bogota')::date + 2) + '11:00'::time) at time zone 'America/Bogota'),
    'Mariana Consentimiento',
    '+573201112233',
    true,
    false,
    null
  ) ->> 'ok')::boolean,
  true,
  'second public booking with unchecked optional WhatsApp checkbox succeeds'
);

reset role;

select ok(
  exists (
    select 1
    from public.customers c
    where c.business_id = 988001
      and c.phone_e164 = '+573201112233'
      and c.whatsapp_opt_in = true
      and c.whatsapp_opt_in_at is not null
      and c.whatsapp_opted_out_at is null
  ),
  'repeat public booking with unchecked optional WhatsApp checkbox does not revoke prior opt-in'
);

select * from finish();
rollback;
