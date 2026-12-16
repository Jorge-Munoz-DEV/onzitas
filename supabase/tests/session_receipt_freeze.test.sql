begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('86000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'receipt-owner@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (988001, '77777777-4444-4777-8777-777777777901', 'receipt-test-1', 'Estudio Recibo 1', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (998001, '88888888-4444-4888-8888-888888888901', 988001, '86000000-0000-4000-8000-000000000001', 'Pro Recibo 1', 45, true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (978001, '99999999-4444-4999-8999-999999999911', 988001, 998001, 'Servicio Original', 32000, 40, true, 0),
  (978002, '99999999-4444-4999-8999-999999999912', 988001, 998001, 'Adicional Original', 18000, 15, true, 1);

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (968001, 988001, 'Cliente Recibo', '+573004440191');

insert into public.appointments (
  id, uuid, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  948001,
  'aaaaaaaa-4444-4aaa-8aaa-aaaaaaaaaa11',
  988001,
  998001,
  968001,
  now() - interval '6 minutes',
  now() + interval '34 minutes',
  32000,
  40,
  'confirmada',
  'public_web'
);

insert into public.appointment_services (
  appointment_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values (948001, 978001, 'Servicio Original', 32000, 40);

-- 1. Trigger helper is not callable by authenticated.
select ok(
  not has_function_privilege('authenticated', 'public.enforce_receipt_lifecycle()', 'execute'),
  'receipt lifecycle trigger function is internal'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '86000000-0000-4000-8000-000000000001', true);

create temp table started_res as
select public.start_professional_session('appointment', 'aaaaaaaa-4444-4aaa-8aaa-aaaaaaaaaa11'::uuid) as res;
grant select on started_res to authenticated;

select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from started_res),
    '99999999-4444-4999-8999-999999999912'::uuid,
    true
  ) ->> 'subtotal_cop')::integer,
  50000,
  'adding extra freezes 18000 COP item before closing'
);

create temp table finished_res as
select public.finish_professional_session((select (res ->> 'session_uuid')::uuid from started_res)) as res;
grant select on finished_res to authenticated;

-- 3-5. Receipt created with pending status and exact subtotal, plus arrival_delay_sec.
select is(
  (select (res ->> 'subtotal_cop')::integer from finished_res),
  50000,
  'finish_professional_session returns exact subtotal 50000 COP'
);

reset role;
select is(
  (select r.status || ':' || r.subtotal_cop::text
   from public.receipts r
   where r.uuid = (select (res ->> 'receipt_uuid')::uuid from finished_res)),
  'pendiente:50000',
  'receipt persisted with pendiente status and 50000 COP subtotal'
);

select ok(
  (select s.arrival_delay_sec >= 300 and c.last_completed_session_at is not null
   from public.sessions s
   join public.customers c on c.id = s.customer_id
   where s.uuid = (select (res ->> 'session_uuid')::uuid from started_res)),
  'appointment session records arrival_delay_sec and updates customer last_completed_session_at'
);

-- 6-9. AC: Changing service prices/names and deactivating afterwards never alters session_items or receipt.
set local role authenticated;
select set_config('request.jwt.claim.sub', '86000000-0000-4000-8000-000000000001', true);

select is(
  public.save_professional_service(
    '99999999-4444-4999-8999-999999999911'::uuid,
    'Servicio Renombrado Caro',
    95000,
    60,
    null,
    true
  ),
  '99999999-4444-4999-8999-999999999911'::uuid,
  'catalog base service price and name updated via RPC'
);

reset role;
update public.services
set name = 'Adicional Desactivado Caro',
    price_cop = 75000,
    is_active = false
where id = 978002;

select is(
  (select si.service_name_snapshot || ':' || si.unit_price_cop::text
   from public.session_items si
   join public.sessions s on s.id = si.session_id
   where s.uuid = (select (res ->> 'session_uuid')::uuid from started_res)
     and si.is_extra = false),
  'Servicio Original:32000',
  'planned session_item keeps original name and unit_price_cop after catalog edit'
);

select is(
  (select si.service_name_snapshot || ':' || si.unit_price_cop::text
   from public.session_items si
   join public.sessions s on s.id = si.session_id
   where s.uuid = (select (res ->> 'session_uuid')::uuid from started_res)
     and si.is_extra = true),
  'Adicional Original:18000',
  'extra session_item keeps original name and unit_price_cop after catalog edit'
);

select is(
  (select r.subtotal_cop
   from public.receipts r
   where r.uuid = (select (res ->> 'receipt_uuid')::uuid from finished_res)),
  50000,
  'historical receipt subtotal_cop remains 50000 COP unchanged'
);

-- 10-13. Trigger blocks mutating subtotal_cop, reverting confirmed status, or deleting receipt directly.
select throws_ok(
  format(
    $$update public.receipts set subtotal_cop = 999 where uuid = %L$$,
    (select res ->> 'receipt_uuid' from finished_res)
  ),
  '23514',
  'immutable_receipt_fields',
  'trigger blocks altering receipt subtotal_cop'
);

select throws_ok(
  format(
    $$delete from public.receipts where uuid = %L$$,
    (select res ->> 'receipt_uuid' from finished_res)
  ),
  '23514',
  'immutable_receipt_record',
  'trigger blocks deleting receipt while parent session exists'
);

update public.receipts
set status = 'confirmado_recibido'
where uuid = (select (res ->> 'receipt_uuid')::uuid from finished_res);

select throws_ok(
  format(
    $$update public.receipts set status = 'pendiente' where uuid = %L$$,
    (select res ->> 'receipt_uuid' from finished_res)
  ),
  '23514',
  'receipt_already_confirmed',
  'trigger blocks reverting a confirmed receipt back to pendiente'
);

-- Deleting the parent session cascades cleanly to receipt.
delete from public.sessions
where uuid = (select (res ->> 'session_uuid')::uuid from started_res);

select is(
  (select count(*)::integer from public.receipts where uuid = (select (res ->> 'receipt_uuid')::uuid from finished_res)),
  0,
  'deleting parent session cascades cleanly to receipt'
);

select * from finish();
rollback;
