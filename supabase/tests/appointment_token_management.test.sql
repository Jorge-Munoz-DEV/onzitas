begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('84000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'token-owner@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, address, lat, lng, is_onboarding_complete)
overriding system value values (
  986001,
  '77777777-4444-4777-8777-777777777774',
  'token-test-a',
  'Estudio Token',
  'America/Bogota',
  'Calle 10 # 20-30',
  4.60971,
  -74.08175,
  true
);

insert into public.professionals (id, uuid, business_id, user_id, display_name, is_active)
overriding system value values (
  996001,
  '88888888-4444-4888-8888-888888888884',
  986001,
  '84000000-0000-4000-8000-000000000004',
  'Profesional Token',
  true
);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values (
  976001,
  '99999999-4444-4999-8999-999999999994',
  986001,
  996001,
  'Servicio Token',
  28000,
  30,
  true,
  0
);

insert into public.customers (id, uuid, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values (
  966001,
  '55555555-4444-4555-8555-555555555554',
  986001,
  'Cliente Token',
  '+573009990000',
  now()
);

-- A: cancellable (> 60 minutes ahead) and confirmed later in the suite.
insert into public.appointments (
  id, uuid, access_token, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  946001, '44444444-1111-4444-8444-444444444441', 'cccccccccccccccccccccccccccccccc',
  986001, 996001, 966001, now() + interval '3 hours', now() + interval '3 hours 30 minutes',
  28000, 30, 'programada', 'public_web'
);

-- B: inside the 60-minute cancellation window.
insert into public.appointments (
  id, uuid, access_token, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  946002, '44444444-2222-4444-8444-444444444442', 'dddddddddddddddddddddddddddddddd',
  986001, 996001, 966001, now() + interval '30 minutes', now() + interval '60 minutes',
  28000, 30, 'programada', 'public_web'
);

-- C: already completed, cannot be confirmed nor cancelled.
insert into public.appointments (
  id, uuid, access_token, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  946003, '44444444-3333-4444-8444-444444444443', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
  986001, 996001, 966001, now() - interval '2 hours', now() - interval '90 minutes',
  28000, 30, 'completada', 'public_web'
);

-- D: scheduled appointment used for attendance confirmation.
insert into public.appointments (
  id, uuid, access_token, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  946004, '44444444-4444-4444-8444-444444444444', 'ffffffffffffffffffffffffffffffff',
  986001, 996001, 966001, now() + interval '6 hours', now() + interval '6 hours 30 minutes',
  28000, 30, 'programada', 'public_web'
);

insert into public.appointment_services (
  appointment_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
)
select a.id, 976001, 'Servicio Token', 28000, 30
from public.appointments a
where a.id in (946001, 946002, 946003, 946004);

set local role anon;

-- 1-2. Unknown and malformed tokens never resolve.
select is(public.get_token_status('0123456789abcdef0123456789abcdef'), null, 'unknown token returns null');
select is(public.get_token_status('invalid-token'), null, 'malformed token returns null');

-- 3-8. Enriched, PII-minimal appointment read model.
select is(public.get_token_status('cccccccccccccccccccccccccccccccc') ->> 'type', 'appointment', 'token resolves appointment');
select is(
  public.get_token_status('cccccccccccccccccccccccccccccccc') -> 'business' ->> 'vertical',
  'barber',
  'token view exposes the business vertical for theming'
);
select is(
  public.get_token_status('cccccccccccccccccccccccccccccccc') -> 'business' ->> 'address',
  'Calle 10 # 20-30',
  'token view exposes the public address only'
);
select is(
  jsonb_array_length(public.get_token_status('cccccccccccccccccccccccccccccccc') -> 'services'),
  1,
  'token view lists appointment service snapshots'
);
select ok(
  public.get_token_status('cccccccccccccccccccccccccccccccc')::text not like '%+573009990000%',
  'token view never exposes the customer phone number'
);
select ok(
  public.get_token_status('cccccccccccccccccccccccccccccccc')::text not like '%946001%'
  and public.get_token_status('cccccccccccccccccccccccccccccccc')::text not like '%966001%',
  'token view never exposes sequential ids'
);

-- 9-12. Privilege hardening for the new RPCs.
select ok(
  has_function_privilege('anon', 'public.get_token_status(text)', 'execute'),
  'anon may execute get_token_status'
);
select ok(
  has_function_privilege('anon', 'public.confirm_appointment(text)', 'execute'),
  'anon may execute confirm_appointment'
);
select ok(
  has_function_privilege('anon', 'public.cancel_appointment(text)', 'execute'),
  'anon may execute cancel_appointment'
);
select ok(
  not has_table_privilege('anon', 'public.appointments', 'update'),
  'anon still has no direct update grant on appointments'
);

-- 13-15. Attendance confirmation rules.
select is(
  public.confirm_appointment('ffffffffffffffffffffffffffffffff') ->> 'ok',
  'true',
  'future scheduled appointment can be confirmed'
);
select is(
  public.confirm_appointment('ffffffffffffffffffffffffffffffff') ->> 'already_applied',
  'true',
  'confirming twice is idempotent'
);
select is(
  public.confirm_appointment('eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') ->> 'code',
  'not_confirmable',
  'completed appointments cannot be confirmed'
);

-- 16-17. Cancellation window.
select is(
  public.cancel_appointment('dddddddddddddddddddddddddddddddd') ->> 'code',
  'cancellation_window_closed',
  'cancellation 30 minutes ahead is refused'
);
select is(
  public.get_token_status('dddddddddddddddddddddddddddddddd') ->> 'status',
  'programada',
  'refused cancellation leaves the appointment untouched'
);

-- 18-21. Successful cancellation and terminal-state rejection.
select is(
  public.cancel_appointment('cccccccccccccccccccccccccccccccc') ->> 'status',
  'cancelada',
  'cancellation more than 60 minutes ahead succeeds'
);
select is(
  public.cancel_appointment('cccccccccccccccccccccccccccccccc') ->> 'already_applied',
  'true',
  'cancelling twice is idempotent'
);
select is(
  public.cancel_appointment('eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') ->> 'code',
  'not_cancellable',
  'completed appointments cannot be cancelled'
);
select is(
  public.confirm_appointment('cccccccccccccccccccccccccccccccc') ->> 'code',
  'not_confirmable',
  'cancelled appointments cannot be confirmed'
);

reset role;

-- 22-24. Persisted side effects.
select is(
  (select a.cancellation_source from public.appointments a where a.id = 946001),
  'customer',
  'cancellation records the customer as source'
);
select ok(
  (select a.cancelled_at is not null from public.appointments a where a.id = 946001),
  'cancellation timestamp is persisted'
);
select is(
  (select count(*)::integer from public.usage_events e where e.business_id = 986001 and e.event_type = 'appointment_cancelled'),
  1,
  'customer cancellation records exactly one usage event'
);

select * from finish();
rollback;
