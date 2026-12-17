begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('89000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'hardening-p4@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (989201, '77777777-4444-4777-8777-777777777971', 'hardening-p4', 'Estudio Hardening P4', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (999201, '88888888-4444-4888-8888-888888888971', 989201, '89000000-0000-4000-8000-000000000001', 'Pro Hardening P4', 45, true);

insert into public.payment_methods (id, business_id, code, label, is_active, sort_order)
overriding system value values
  (959201, 989201, 'cash', 'Efectivo', true, 0);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (979201, '99999999-4444-4999-8999-999999999971', 989201, 999201, 'Servicio P4', 30000, 30, true, 0);

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (969201, 989201, 'Cliente P4', '+573004440491');

insert into public.sessions (
  id, uuid, business_id, professional_id, customer_id, started_at, ended_at, target_duration_min, duration_sec
) overriding system value values
  (939201, '33333333-4444-4555-8666-777777777971', 989201, 999201, 969201, now() - interval '10 minutes', null, 45, null),
  -- Day 0 completed at 20:00 Bogota (2026-10-06T01:00:00Z -> local date 2026-10-05)
  (939202, '33333333-4444-4555-8666-777777777972', 989201, 999201, 969201, timestamptz '2026-10-06 00:30:00+00', timestamptz '2026-10-06 01:00:00+00', 45, 1800);

insert into public.receipts (
  id, uuid, session_id, business_id, professional_id, customer_id, subtotal_cop, status
) overriding system value values
  (929201, '44444444-4444-4555-8666-777777777971', 939202, 989201, 999201, 969201, 30000, 'pendiente');

-- Week 4 (+28 local days = 2026-11-02) at 08:00 Bogota (13:00Z) via usage_events only (no week 4 session).
insert into public.usage_events (business_id, professional_id, event_type, origin, created_at)
values
  (989201, 999201, 'booking_created', 'manual', timestamptz '2026-11-02 13:00:00+00');

-- 1. Local-date boundary + usage_events-only retention in v_retention_week_4.
select ok(
  (select retained_week_4 and week_4_completed_sessions_count = 0 and week_4_activity_events_count = 1
   from public.v_retention_week_4
   where business_id = 989201),
  'v_retention_week_4 counts usage_events on local day +28 even before +28*24h exact timestamp'
);

-- 2. Authenticated retains SELECT (RLS) but has zero direct DML privileges on session_items/receipts/payments.
select ok(
  has_table_privilege('authenticated', 'public.session_items', 'select')
    and has_table_privilege('authenticated', 'public.receipts', 'select')
    and has_table_privilege('authenticated', 'public.payments', 'select')
    and not has_table_privilege('authenticated', 'public.session_items', 'insert')
    and not has_table_privilege('authenticated', 'public.receipts', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.payments', 'insert, update, delete'),
  'authenticated can only read accounting tables and has no direct DML privileges'
);

-- 3-9. Authenticated owner cannot mutate session_items, receipts, or payments directly via PostgREST.
set local role authenticated;
select set_config('request.jwt.claim.sub', '89000000-0000-4000-8000-000000000001', true);

select throws_ok(
  $$insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
    values (939201, 979201, 'Forjado', 0, 30, 1, false)$$,
  '42501',
  null,
  'authenticated cannot insert session_items directly outside RPCs'
);

select throws_ok(
  $$insert into public.receipts (session_id, business_id, professional_id, customer_id, subtotal_cop, status)
    values (939201, 989201, 999201, 969201, 0, 'pendiente')$$,
  '42501',
  null,
  'authenticated cannot insert receipts directly outside finish_professional_session'
);

select throws_ok(
  $$update public.receipts set status = 'confirmado_recibido' where id = 929201$$,
  '42501',
  null,
  'authenticated cannot confirm receipts directly without confirm_professional_payment'
);

select throws_ok(
  $$delete from public.receipts where id = 929201$$,
  '42501',
  null,
  'authenticated cannot delete receipts directly'
);

select throws_ok(
  $$insert into public.payments (receipt_id, business_id, payment_method_id, amount_cop, tip_cop, confirmed_by_professional_id)
    values (929201, 989201, 959201, 30000, 0, 999201)$$,
  '42501',
  null,
  'authenticated cannot insert payments directly outside confirm_professional_payment'
);

select is(
  public.confirm_professional_payment(
    '44444444-4444-4555-8666-777777777971'::uuid,
    'cash',
    30000,
    0
  ) ->> 'ok',
  'true',
  'confirm_professional_payment RPC still succeeds for authenticated owner'
);

select throws_ok(
  $$delete from public.payments where receipt_id = 929201$$,
  '42501',
  null,
  'authenticated cannot delete payments directly'
);

select * from finish();
rollback;
