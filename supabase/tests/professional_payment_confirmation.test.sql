begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('87000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'pay-owner@test.local', '', now(), now(), now()),
  ('87000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'pay-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (989001, '77777777-4444-4777-8777-777777777951', 'pay-test-1', 'Estudio Pago 1', 'America/Bogota', true),
  (989002, '77777777-4444-4777-8777-777777777952', 'pay-test-2', 'Estudio Pago 2', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (999001, '88888888-4444-4888-8888-888888888951', 989001, '87000000-0000-4000-8000-000000000001', 'Pro Pago 1', 45, true),
  (999002, '88888888-4444-4888-8888-888888888952', 989002, '87000000-0000-4000-8000-000000000002', 'Pro Pago 2', 45, true);

insert into public.payment_methods (id, business_id, code, label, is_active, sort_order)
overriding system value values
  (959001, 989001, 'cash', 'Efectivo', true, 0),
  (959002, 989001, 'nequi', 'Nequi', true, 1),
  (959003, 989001, 'bre_b', 'Llave Bre-B', false, 4),
  (959004, 989002, 'daviplata', 'Daviplata', true, 0);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (979001, '99999999-4444-4999-8999-999999999951', 989001, 999001, 'Servicio Pago', 35000, 40, true, 0);

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (969001, 989001, 'Cliente Pago', '+573004440291');

insert into public.queue_entries (
  id, uuid, business_id, professional_id, customer_id, queue_date, position, status, origin
) overriding system value values (
  949001, 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb51', 989001, 999001, 969001,
  (now() at time zone 'America/Bogota')::date, 1, 'llamado', 'qr'
);

insert into public.queue_entry_services (
  queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values (949001, 979001, 'Servicio Pago', 35000, 40);

-- 1. Privileges: anon cannot call confirm_professional_payment or immutability trigger.
select ok(
  not has_function_privilege('anon', 'public.confirm_professional_payment(uuid, text, integer, integer)', 'execute')
    and has_function_privilege('authenticated', 'public.confirm_professional_payment(uuid, text, integer, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.enforce_payment_immutability()', 'execute'),
  'confirm_professional_payment is restricted to authenticated and trigger is internal'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000001', true);

create temp table started_pay_sess as
select public.start_professional_session('queue_entry', 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb51'::uuid) as res;
grant select on started_pay_sess to authenticated;

create temp table finished_pay_sess as
select public.finish_professional_session((select (res ->> 'session_uuid')::uuid from started_pay_sess)) as res;
grant select on finished_pay_sess to authenticated;

-- 2-5. Invalid inputs, inactive method, and cross-tenant isolation.
select is(
  public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'nequi',
    -500,
    0
  ) ->> 'code',
  'invalid_input',
  'negative payment amount is rejected'
);

select is(
  public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'bre_b',
    35000,
    0
  ) ->> 'code',
  'payment_method_unavailable',
  'inactive payment method is rejected'
);

select is(
  public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'daviplata',
    35000,
    0
  ) ->> 'code',
  'payment_method_unavailable',
  'other business payment method code cannot be used'
);

select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000002', true);
select is(
  public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'daviplata',
    35000,
    0
  ) ->> 'code',
  'not_found',
  'other tenant cannot confirm payment on another professional receipt'
);

-- 6-7. Owner confirms payment with tip, and duplicate confirmation is blocked.
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000001', true);
select is(
  (public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'nequi',
    35000,
    5000
  ) ->> 'total_paid_cop')::integer,
  40000,
  'owner confirms payment with 5000 COP tip totaling 40000 COP'
);

select is(
  public.confirm_professional_payment(
    (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess),
    'cash',
    35000,
    0
  ) ->> 'code',
  'payment_already_confirmed',
  'confirming payment twice is rejected cleanly'
);

-- 8-13. Verify persisted receipt status, payment row, usage_event, and immutability triggers.
reset role;
select is(
  (select status from public.receipts where uuid = (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess)),
  'confirmado_recibido',
  'receipt transitions to confirmado_recibido'
);

select is(
  (select p.amount_cop::text || ':' || p.tip_cop::text || ':' || p.confirmed_by_professional_id::text
   from public.payments p
   join public.receipts r on r.id = p.receipt_id
   where r.uuid = (select (res ->> 'receipt_uuid')::uuid from finished_pay_sess)),
  '35000:5000:999001',
  'payment row persists exact amount, tip, and confirming professional'
);

select is(
  (select count(*)::integer from public.usage_events
   where business_id = 989001
     and event_type = 'payment_recorded'
     and origin = 'panel'
     and metadata ->> 'payment_method_code' = 'nequi'),
  1,
  'payment_recorded usage event persisted with panel origin'
);

select throws_ok(
  format(
    $$update public.payments set amount_cop = 0 where receipt_id = (select id from public.receipts where uuid = %L)$$,
    (select res ->> 'receipt_uuid' from finished_pay_sess)
  ),
  '23514',
  'immutable_payment_record',
  'trigger blocks updating confirmed payment records'
);

select throws_ok(
  format(
    $$delete from public.payments where receipt_id = (select id from public.receipts where uuid = %L)$$,
    (select res ->> 'receipt_uuid' from finished_pay_sess)
  ),
  '23514',
  'immutable_payment_record',
  'trigger blocks deleting payment while parent receipt exists'
);

-- Deleting parent session cascades cleanly through receipts to payments.
delete from public.sessions
where uuid = (select (res ->> 'session_uuid')::uuid from started_pay_sess);

select is(
  (select count(*)::integer from public.payments where business_id = 989001),
  0,
  'deleting parent session cascades cleanly to payments'
);

select * from finish();
rollback;
