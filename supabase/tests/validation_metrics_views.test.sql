begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('88000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'metrics-a@test.local', '', now(), now(), now()),
  ('88000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'metrics-b@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (989101, '77777777-4444-4777-8777-777777777961', 'metrics-test-a', 'Estudio Métricas A', 'America/Bogota', true),
  (989102, '77777777-4444-4777-8777-777777777962', 'metrics-test-b', 'Estudio Métricas B', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (999101, '88888888-4444-4888-8888-888888888961', 989101, '88000000-0000-4000-8000-000000000001', 'Pro Métricas A', 45, true),
  (999102, '88888888-4444-4888-8888-888888888962', 989102, '88000000-0000-4000-8000-000000000002', 'Pro Métricas B', 45, true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (979101, '99999999-4444-4999-8999-999999999961', 989101, 999101, 'Servicio Métricas A', 30000, 30, true, 0);

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time)
select 989101, 999101, d, true, '00:00'::time, '23:59'::time
from generate_series(0, 6) as d;

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (969101, 989101, 'Cliente A1', '+573004440391'),
  (969102, 989101, 'Cliente A2', '+573004440392'),
  (969103, 989102, 'Cliente B1', '+573004440393');

-- 1-2. View privileges: anon is completely blocked, authenticated has SELECT.
select ok(
  not has_table_privilege('anon', 'public.v_weekly_active_professionals', 'select')
    and not has_table_privilege('anon', 'public.v_weekly_completed_sessions', 'select')
    and not has_table_privilege('anon', 'public.v_self_service_ratio', 'select')
    and not has_table_privilege('anon', 'public.v_no_show_rate', 'select')
    and not has_table_privilege('anon', 'public.v_retention_week_4', 'select'),
  'anon has no select privilege on any validation view'
);

select ok(
  has_table_privilege('authenticated', 'public.v_weekly_active_professionals', 'select')
    and has_table_privilege('authenticated', 'public.v_weekly_completed_sessions', 'select')
    and has_table_privilege('authenticated', 'public.v_self_service_ratio', 'select')
    and has_table_privilege('authenticated', 'public.v_no_show_rate', 'select')
    and has_table_privilege('authenticated', 'public.v_retention_week_4', 'select'),
  'authenticated can query all 5 validation views under security_invoker RLS'
);

-- 3-4. QR queue join records origin = 'qr' in both queue_entries and usage_events.
set local role anon;
select is(
  public.create_public_queue_entry(
    'metrics-test-a',
    '99999999-4444-4999-8999-999999999961'::uuid,
    'Cliente QR',
    '+573004440399',
    true,
    false,
    null,
    'qr'
  ) ->> 'ok',
  'true',
  'create_public_queue_entry accepts qr origin'
);
select is(
  public.create_public_queue_entry(
    'metrics-test-a',
    '99999999-4444-4999-8999-999999999961'::uuid,
    'Cliente Bad Origin',
    '+573004440398',
    true,
    false,
    null,
    'manual'
  ) ->> 'code',
  'invalid_input',
  'create_public_queue_entry rejects non-public origins'
);

reset role;
select is(
  (select count(*)::integer from public.usage_events
   where business_id = 989101 and event_type = 'queue_joined' and origin = 'qr'),
  1,
  'queue_joined usage event records qr origin'
);

-- Seed deterministic data for all 5 views:
-- Business A:
--   * Week 0 first completed session: 2026-10-05T15:00:00Z (10:00 Bogota, Monday)
--   * Week 0 second completed session: 2026-10-06T15:00:00Z
--   * Week 4 completed session (+30d): 2026-11-04T15:00:00Z (retained_week_4 = true)
--   * Appointments: 1 completada, 1 no_asistio, 1 cancelada (excluded from no_show denominator)
--   * Queue entries: 1 completado (the QR join above -> no, let's mark it completado), 1 ausente, 1 esperando (not called yet)
--   * usage_events: already 1 queue_joined (qr); add 1 booking_created (public_web) + 2 booking_created/queue_joined (manual) -> 2 self-service / 4 total = 50.00%
-- Business B:
--   * 1 completed session on 2026-10-05T15:00:00Z, nothing in week 4 (retained_week_4 = false)
insert into public.sessions (
  id, business_id, professional_id, customer_id, started_at, ended_at, target_duration_min, duration_sec
) overriding system value values
  (939101, 989101, 999101, 969101, timestamptz '2026-10-05 14:30:00+00', timestamptz '2026-10-05 15:00:00+00', 45, 1800),
  (939102, 989101, 999101, 969102, timestamptz '2026-10-06 14:30:00+00', timestamptz '2026-10-06 15:10:00+00', 45, 2400),
  (939103, 989101, 999101, 969101, timestamptz '2026-11-04 14:30:00+00', timestamptz '2026-11-04 15:05:00+00', 45, 2100),
  (939104, 989102, 999102, 969103, timestamptz '2026-10-05 14:30:00+00', timestamptz '2026-10-05 15:00:00+00', 45, 1800);

insert into public.appointments (
  id, business_id, professional_id, customer_id, starts_at, ends_at, total_price_cop, total_duration_min, status, origin
) overriding system value values
  (949101, 989101, 999101, 969101, timestamptz '2026-10-05 14:00:00+00', timestamptz '2026-10-05 14:30:00+00', 30000, 30, 'completada', 'public_web'),
  (949102, 989101, 999101, 969102, timestamptz '2026-10-06 16:00:00+00', timestamptz '2026-10-06 16:30:00+00', 30000, 30, 'no_asistio', 'manual'),
  (949103, 989101, 999101, 969101, timestamptz '2026-10-07 16:00:00+00', timestamptz '2026-10-07 16:30:00+00', 30000, 30, 'cancelada', 'public_web');

update public.queue_entries
set status = 'completado'
where business_id = 989101 and origin = 'qr';

insert into public.queue_entries (
  id, business_id, professional_id, customer_id, queue_date, position, status, origin
) overriding system value values
  (949111, 989101, 999101, 969101, date '2026-10-05', 1, 'ausente', 'manual'),
  (949112, 989101, 999101, 969102, date '2026-10-06', 1, 'esperando', 'manual');

insert into public.usage_events (business_id, professional_id, event_type, origin)
values
  (989101, 999101, 'booking_created', 'public_web'),
  (989101, 999101, 'booking_created', 'manual'),
  (989101, 999101, 'queue_joined', 'manual');

-- 6-13. Verify calculations for all 5 views on Business A and Business B.
select is(
  (select count(*)::integer from public.v_weekly_active_professionals where business_id = 989101),
  2,
  'v_weekly_active_professionals counts 2 active weeks for business A'
);

select is(
  (select completed_sessions_count::integer || ':' || unique_customers_count::integer || ':' || total_duration_sec::integer
   from public.v_weekly_completed_sessions
   where business_id = 989101 and week_start = date '2026-10-05'),
  '2:2:4200',
  'v_weekly_completed_sessions aggregates count, unique customers, and duration'
);

select is(
  (select self_service_count::integer || ':' || manual_count::integer || ':' || total_turns_created::integer || ':' || self_service_pct::text
   from public.v_self_service_ratio
   where business_id = 989101),
  '2:2:4:50.00',
  'v_self_service_ratio computes 50.00% across public_web + qr vs manual'
);

select is(
  (select self_service_pct::text from public.v_self_service_ratio where business_id = 989102),
  '0.00',
  'v_self_service_ratio returns 0.00 when business has zero turn events'
);

-- Eligible turns for business A: 2 appointments (completada + no_asistio; cancelada excluded)
-- + 2 queue entries (completado + ausente; esperando excluded) = 4 total; 2 no-shows = 50.00%.
select is(
  (select no_show_total_count::integer || ':' || eligible_turns_count::integer || ':' || no_show_rate_pct::text
   from public.v_no_show_rate
   where business_id = 989101),
  '2:4:50.00',
  'v_no_show_rate excludes cancelled appointments and waiting queue entries (2/4 = 50.00%)'
);

select is(
  (select no_show_rate_pct::text from public.v_no_show_rate where business_id = 989102),
  '0.00',
  'v_no_show_rate returns 0.00 when business has no eligible turns'
);

select ok(
  (select retained_week_4 and week_4_completed_sessions_count = 1
   from public.v_retention_week_4
   where business_id = 989101),
  'v_retention_week_4 marks business A as retained in week 4'
);

select ok(
  (select not retained_week_4 and week_4_completed_sessions_count = 0
   from public.v_retention_week_4
   where business_id = 989102),
  'v_retention_week_4 marks business B as not retained in week 4'
);

-- 14-18. Security invoker RLS isolation: authenticated A sees only business A across all 5 views.
set local role authenticated;
select set_config('request.jwt.claim.sub', '88000000-0000-4000-8000-000000000001', true);

select is(
  (select count(*)::integer from public.v_weekly_active_professionals where business_id <> 989101),
  0,
  'authenticated user A cannot see business B in v_weekly_active_professionals'
);
select is(
  (select count(*)::integer from public.v_weekly_completed_sessions where business_id <> 989101),
  0,
  'authenticated user A cannot see business B in v_weekly_completed_sessions'
);
select is(
  (select count(*)::integer from public.v_self_service_ratio where business_id <> 989101),
  0,
  'authenticated user A cannot see business B in v_self_service_ratio'
);
select is(
  (select count(*)::integer from public.v_no_show_rate where business_id <> 989101),
  0,
  'authenticated user A cannot see business B in v_no_show_rate'
);
select is(
  (select count(*)::integer from public.v_retention_week_4 where business_id <> 989101),
  0,
  'authenticated user A cannot see business B in v_retention_week_4'
);

select * from finish();
rollback;
