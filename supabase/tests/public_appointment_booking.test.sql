begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('81000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'booking-owner-a@test.local', '', now(), now(), now()),
  ('82000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'booking-owner-b@test.local', '', now(), now(), now()),
  ('83000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'booking-draft@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (985001, '77777777-1111-4777-8777-777777777771', 'booking-test-a', 'Estudio A', 'America/Bogota', true),
  (985002, '77777777-2222-4777-8777-777777777772', 'booking-test-b', 'Estudio B', 'America/Bogota', true),
  (985003, '77777777-3333-4777-8777-777777777773', 'booking-draft-c', 'Estudio Borrador', 'America/Bogota', false);

insert into public.professionals (id, uuid, business_id, user_id, display_name, is_active)
overriding system value values
  (995001, '88888888-1111-4888-8888-888888888881', 985001, '81000000-0000-4000-8000-000000000001', 'Profesional A', true),
  (995002, '88888888-2222-4888-8888-888888888882', 985002, '82000000-0000-4000-8000-000000000002', 'Profesional B', true),
  (995003, '88888888-3333-4888-8888-888888888883', 985003, '83000000-0000-4000-8000-000000000003', 'Profesional C', true);

insert into public.working_hours (
  business_id, professional_id, day_of_week, is_working, start_time, end_time, break_start, break_end
)
select 985001, 995001, d, true, '09:00'::time, '19:00'::time, '13:00'::time, '14:00'::time
from generate_series(0, 6) as d
union all
select 985002, 995002, d, true, '09:00'::time, '19:00'::time, null, null
from generate_series(0, 6) as d;

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (975001, '99999999-1111-4999-8999-999999999991', 985001, 995001, 'Servicio Principal', 25000, 30, true, 0),
  (975002, '99999999-2222-4999-8999-999999999992', 985001, 995001, 'Servicio Adicional', 15000, 15, true, 1),
  (975003, '99999999-3333-4999-8999-999999999993', 985001, 995001, 'Servicio Inactivo', 10000, 20, false, 2),
  (975004, '99999999-4444-4999-8999-999999999994', 985002, 995002, 'Servicio Otro Negocio', 30000, 30, true, 0);

-- Punctual time_off tomorrow 16:00-17:00 America/Bogota on Estudio A.
insert into public.time_off (business_id, professional_id, starts_at, ends_at, reason)
values (
  985001,
  995001,
  (((now() at time zone 'America/Bogota')::date + 1) + time '16:00') at time zone 'America/Bogota',
  (((now() at time zone 'America/Bogota')::date + 1) + time '17:00') at time zone 'America/Bogota',
  'Nota privada interna'
);

-- 1-5. RLS and privilege hardening on public_rate_limits and internal helpers.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.public_rate_limits'::regclass),
  'public_rate_limits has RLS enabled'
);
select ok(
  not has_table_privilege('anon', 'public.public_rate_limits', 'select')
  and not has_table_privilege('anon', 'public.public_rate_limits', 'insert'),
  'anon has no direct table privileges on public_rate_limits'
);
select ok(
  not has_table_privilege('authenticated', 'public.public_rate_limits', 'select')
  and not has_table_privilege('authenticated', 'public.public_rate_limits', 'insert'),
  'authenticated has no direct table privileges on public_rate_limits'
);
select ok(
  not has_function_privilege('anon', 'public.consume_public_rate_limit(text, integer, integer, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.consume_public_rate_limit(text, integer, integer, timestamptz)', 'execute'),
  'consume_public_rate_limit is internal-only'
);
select ok(
  not has_function_privilege('anon', 'public.get_provisional_queue_busy_ranges(bigint, bigint, text, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.get_provisional_queue_busy_ranges(bigint, bigint, text, timestamptz)', 'execute'),
  'get_provisional_queue_busy_ranges is internal-only'
);

-- 6. Deterministic check of provisional queue projection helper with fixed timestamp.
insert into public.customers (id, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values (965001, 985002, 'Cliente Cola', '+573009998877', now());

insert into public.queue_entries (
  id, business_id, professional_id, customer_id, queue_date, position, status, origin
) overriding system value values (
  955001, 985002, 995002, 965001, date '2026-12-14', 1, 'esperando', 'qr'
);

select is(
  (
    select count(*)::integer
    from public.get_provisional_queue_busy_ranges(
      995002, 985002, 'America/Bogota', timestamptz '2026-12-14 15:00:00+00'
    ) as r
    where r.starts_at = timestamptz '2026-12-14 15:00:00+00'
      and r.ends_at = timestamptz '2026-12-14 15:30:00+00'
  ),
  1,
  'provisional queue projector blocks today waiting queue interval deterministically'
);

set local role anon;

-- 7-9. get_public_booking_context privacy and draft filtering.
select is(
  public.get_public_booking_context('booking-draft-c'),
  null,
  'unpublished draft business exposes no booking context'
);
select ok(
  public.get_public_booking_context('booking-test-a')::text not like '%985001%'
  and public.get_public_booking_context('booking-test-a')::text not like '%995001%'
  and public.get_public_booking_context('booking-test-a')::text not like '%Nota privada interna%',
  'public booking context never leaks sequential IDs or private time_off reasons'
);
select is(
  jsonb_array_length(public.get_public_booking_context('booking-test-a') -> 'services'),
  2,
  'public booking context exposes only active services of the business'
);

-- 10-15. Domain rejections (draft, Ley 1581, inactive/foreign service, window, lunch break, time_off).
select is(
  public.create_public_appointment(
    'booking-draft-c',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '10:00') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110001',
    true,
    false,
    null
  ) ->> 'code',
  'business_not_found',
  'draft business rejects public booking'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '10:00') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110002',
    false,
    false,
    null
  ) ->> 'code',
  'data_policy_required',
  'missing Ley 1581 acceptance is rejected'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-3333-4999-8999-999999999993'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '10:00') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110003',
    true,
    false,
    null
  ) ->> 'code',
  'service_not_available',
  'inactive service cannot be booked'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-4444-4999-8999-999999999994'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '10:00') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110004',
    true,
    false,
    null
  ) ->> 'code',
  'service_not_available',
  'cross-tenant service UUID is rejected'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '13:15') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110005',
    true,
    false,
    null
  ) ->> 'code',
  'slot_unavailable',
  'slot overlapping lunch break is rejected'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '16:15') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110006',
    true,
    false,
    null
  ) ->> 'code',
  'slot_unavailable',
  'slot overlapping punctual time_off is rejected'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 20) + time '10:00') at time zone 'America/Bogota',
    'Cliente Uno',
    '+573001110007',
    true,
    false,
    null
  ) ->> 'code',
  'slot_outside_window',
  'slot beyond the +14 days horizon is rejected with slot_outside_window'
);

-- 16-18. Valid multi-service booking + snapshot verification + btree_gist EXCLUDE conflict.
select is(
  (
    public.create_public_appointment(
      'booking-test-a',
      array[
        '99999999-1111-4999-8999-999999999991'::uuid,
        '99999999-2222-4999-8999-999999999992'::uuid
      ],
      (((now() at time zone 'America/Bogota')::date + 1) + time '10:00') at time zone 'America/Bogota',
      '  Valeria Gómez  ',
      '+573001112233',
      true,
      true,
      null
    ) ->> 'total_price_cop'
  )::integer,
  40000,
  'multi-service booking computes total price and duration on server'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 1) + time '10:30') at time zone 'America/Bogota',
    'Otro Cliente',
    '+573004445566',
    true,
    false,
    null
  ) ->> 'code',
  'slot_taken',
  'overlapping slot (10:30 inside 10:00-10:45) hits EXCLUDE and returns slot_taken cleanly'
);

-- 19-23. Cap of 3 future active appointments per (business_id, phone_e164) + cancellation recovery + cross-tenant independence.
select ok(
  (
    public.create_public_appointment(
      'booking-test-a',
      array['99999999-1111-4999-8999-999999999991'::uuid],
      (((now() at time zone 'America/Bogota')::date + 2) + time '10:00') at time zone 'America/Bogota',
      'Valeria Gómez',
      '+573001112233',
      true,
      true,
      null
    ) ->> 'ok'
  )::boolean
  and (
    select coalesce((r ->> 'ok')::boolean, false)
      and (public.cancel_appointment(r ->> 'access_token') ->> 'ok')::boolean
    from (
      select public.create_public_appointment(
        'booking-test-a',
        array['99999999-1111-4999-8999-999999999991'::uuid],
        (((now() at time zone 'America/Bogota')::date + 3) + time '10:00') at time zone 'America/Bogota',
        'Valeria Gómez',
        '+573001112233',
        true,
        true,
        null
      ) as r
    ) as third_booking
  ),
  'second and third future bookings succeed and cancelling one frees capacity'
);

-- Re-fill 3rd active slot after cancellation, then confirm 4th active slot is blocked.
select is(
  (
    public.create_public_appointment(
      'booking-test-a',
      array['99999999-1111-4999-8999-999999999991'::uuid],
      (((now() at time zone 'America/Bogota')::date + 3) + time '11:00') at time zone 'America/Bogota',
      'Valeria Gómez',
      '+573001112233',
      true,
      true,
      null
    ) ->> 'ok'
  )::boolean,
  true,
  'customer can book again after cancelling one of their 3 active appointments'
);

select is(
  public.create_public_appointment(
    'booking-test-a',
    array['99999999-1111-4999-8999-999999999991'::uuid],
    (((now() at time zone 'America/Bogota')::date + 4) + time '10:00') at time zone 'America/Bogota',
    'Valeria Gómez',
    '+573001112233',
    true,
    true,
    null
  ) ->> 'code',
  'customer_appointment_limit',
  'fourth future active appointment for the same phone and business is rejected'
);

select is(
  (
    public.create_public_appointment(
      'booking-test-b',
      array['99999999-4444-4999-8999-999999999994'::uuid],
      (((now() at time zone 'America/Bogota')::date + 4) + time '10:00') at time zone 'America/Bogota',
      'Valeria Gómez',
      '+573001112233',
      true,
      false,
      null
    ) ->> 'ok'
  )::boolean,
  true,
  'the 3-appointment cap is scoped per business so another business still accepts bookings'
);

-- 24-25. Phone and IP rate limits trigger cleanly without leaking PII.
select is(
  (
    with calls as materialized (
      select
        attempt,
        public.create_public_appointment(
          'booking-test-a',
          array['99999999-1111-4999-8999-999999999991'::uuid],
          (((now() at time zone 'America/Bogota')::date + 20) + time '10:00') at time zone 'America/Bogota',
          'Spam Teléfono',
          '+573007770001',
          true,
          false,
          null
        ) as res
      from generate_series(1, 9) as attempt
    )
    select res ->> 'code'
    from calls
    where attempt = 9
  ),
  'rate_limited',
  '9th rapid booking attempt from the same phone within 10 minutes is rate_limited'
);

select is(
  (
    with calls as materialized (
      select
        attempt,
        public.create_public_appointment(
          'booking-test-a',
          array['99999999-1111-4999-8999-999999999991'::uuid],
          (((now() at time zone 'America/Bogota')::date + 20) + time '10:00') at time zone 'America/Bogota',
          'Spam IP',
          '+57300888' || lpad(attempt::text, 4, '0'),
          true,
          false,
          repeat('a', 64)
        ) as res
      from generate_series(1, 16) as attempt
    )
    select res ->> 'code'
    from calls
    where attempt = 16
  ),
  'rate_limited',
  '16th rapid booking attempt from the same client IP hash within 10 minutes is rate_limited'
);

reset role;

-- Final assertions as superuser verifying snapshots, consent timestamps, and zero raw PII in rate limits.
select is(
  (
    select count(*)::integer
    from public.appointment_services aps
    join public.appointments a on a.id = aps.appointment_id
    where a.business_id = 985001 and a.status = 'programada'
  ),
  4,
  'appointment_services persists exact service snapshots for the 3 active appointments (2 + 1 + 1)'
);

select ok(
  not exists (
    select 1
    from public.public_rate_limits r
    where r.bucket_key like '%+57%'
  ),
  'public_rate_limits stores only hashed keys and never raw phone numbers'
);

select * from finish();
rollback;
