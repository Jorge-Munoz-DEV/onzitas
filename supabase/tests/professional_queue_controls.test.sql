begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('87000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'qc-owner@test.local', '', now(), now(), now()),
  ('87000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'qc-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (989001, '77777777-8888-4777-8777-777777777781', 'queue-ctrl-own', 'Estudio Control', 'America/Bogota', true),
  (989002, '77777777-9999-4777-8777-777777777782', 'queue-ctrl-other', 'Estudio Ajeno', 'America/Bogota', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (999001, 989001, '87000000-0000-4000-8000-000000000001', 'Pro Control'),
  (999002, 989002, '87000000-0000-4000-8000-000000000002', 'Pro Ajeno');

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time)
select 989001, 999001, d, true, '00:00'::time, '23:59'::time from generate_series(0, 6) d
union all
select 989002, 999002, d, true, '00:00'::time, '23:59'::time from generate_series(0, 6) d;

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (979001, '99999999-8888-4999-8999-999999999981', 989001, 999001, 'Servicio Control', 25000, 30, true, 0),
  (979002, '99999999-9999-4999-8999-999999999982', 989001, 999001, 'Servicio Inactivo', 20000, 20, false, 1),
  (979003, '99999999-aaaa-4999-8999-999999999983', 989002, 999002, 'Servicio Ajeno', 30000, 30, true, 0);

-- Late appointment (started 40 min ago; tolerance is 10) and a future one.
insert into public.customers (id, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values
  (969001, 989001, 'Cliente Tarde', '+573004440001', now()),
  (969002, 989001, 'Cliente Tarde Dos', '+573004440002', now()),
  (969003, 989001, 'Cliente Futuro', '+573004440003', now());

insert into public.appointments (id, uuid, business_id, professional_id, customer_id, starts_at, ends_at, total_price_cop, total_duration_min, status, origin)
overriding system value values
  (949001, 'aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaa1', 989001, 999001, 969001, date_trunc('minute', now()) - interval '40 minutes', date_trunc('minute', now()) - interval '10 minutes', 25000, 30, 'programada', 'manual'),
  (949002, 'aaaaaaaa-0002-4aaa-8aaa-aaaaaaaaaaa2', 989001, 999001, 969002, date_trunc('minute', now()) - interval '100 minutes', date_trunc('minute', now()) - interval '70 minutes', 25000, 30, 'confirmada', 'manual'),
  (949004, 'aaaaaaaa-0004-4aaa-8aaa-aaaaaaaaaaa4', 989001, 999001, 969003, date_trunc('minute', now()) - interval '140 minutes', date_trunc('minute', now()) - interval '110 minutes', 25000, 30, 'programada', 'manual'),
  (949003, 'aaaaaaaa-0003-4aaa-8aaa-aaaaaaaaaaa3', 989001, 999001, 969003, date_trunc('minute', now()) + interval '5 hours', date_trunc('minute', now()) + interval '5 hours 30 minutes', 25000, 30, 'programada', 'manual');

insert into public.appointment_services (appointment_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot)
values (949002, 979001, 'Servicio Control', 25000, 30);

-- Completed sessions feeding get_professional_service_history: two valid
-- quantity=1 samples and one quantity=2 session that must be excluded.
insert into public.sessions (
  id, business_id, professional_id, customer_id, started_at, ended_at, target_duration_min, duration_sec
) overriding system value values
  (939001, 989001, 999001, 969001, now() - interval '4 hours', now() - interval '3 hours', 30, 1800),
  (939002, 989001, 999001, 969001, now() - interval '3 hours', now() - interval '2 hours', 25, 1500),
  (939003, 989001, 999001, 969001, now() - interval '2 hours', now() - interval '1 hour', 60, 9999);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
values
  (939001, 979001, 'Servicio Control', 25000, 30, 1, false),
  (939002, 979001, 'Servicio Control', 25000, 25, 1, false),
  (939003, 979001, 'Servicio Control', 25000, 30, 2, false);

-- anon cannot call any of them.
select ok(
  not has_function_privilege('anon', 'public.create_manual_queue_entry(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.adjust_queue_entry_offset(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.set_queue_entry_status(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'public.resolve_late_appointment(uuid, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.current_professional_scope()', 'execute')
    and not has_function_privilege('anon', 'public.get_professional_service_history()', 'execute')
    and has_function_privilege('authenticated', 'public.get_professional_service_history()', 'execute'),
  'queue control RPCs are closed to anon and the scope helper is internal'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000001', true);

-- Per-service history RPC: only quantity=1 single-item completed sessions.
select is(
  (select count(*)::integer from public.get_professional_service_history() where service_id = 979001),
  2,
  'service history returns the valid quantity=1 samples of the own service'
);
select ok(
  not exists (
    select 1 from public.get_professional_service_history() where duration_sec = 9999
  ),
  'quantity > 1 sessions never count as service history samples'
);

-- T-025 quick add.
select is(
  public.create_manual_queue_entry('99999999-8888-4999-8999-999999999981'::uuid, 'Cliente Presencial', '+573005550001') ->> 'ok',
  'true',
  'professional adds an in-person customer'
);
select is(
  public.create_manual_queue_entry('99999999-8888-4999-8999-999999999981'::uuid, 'Nombre Sobrescrito', '+573005550001') ->> 'code',
  'already_in_queue',
  'same active phone the same day returns a clean duplicate notice'
);
select is(
  public.create_manual_queue_entry('99999999-9999-4999-8999-999999999982'::uuid, 'Otro Cliente', '+573005550002') ->> 'code',
  'service_not_available',
  'inactive service is rejected'
);
select is(
  public.create_manual_queue_entry('99999999-aaaa-4999-8999-999999999983'::uuid, 'Otro Cliente', '+573005550002') ->> 'code',
  'service_not_available',
  'service from another business is rejected'
);
select is(
  public.create_manual_queue_entry('99999999-8888-4999-8999-999999999981'::uuid, 'X', '3005550002') ->> 'code',
  'invalid_input',
  'invalid name/phone is rejected'
);

reset role;
select is(
  (select count(*)::integer from public.queue_entries where business_id = 989001),
  1,
  'duplicate attempt did not create a second row'
);
select is(
  (select c.whatsapp_opt_in::text || ':' || coalesce(c.data_policy_accepted_at::text, 'null')
     from public.customers c where c.business_id = 989001 and c.phone_e164 = '+573005550001'),
  'false:null',
  'manual entry never fabricates consent (D-020)'
);
select is(
  (select c.full_name from public.customers c where c.business_id = 989001 and c.phone_e164 = '+573005550001'),
  'Cliente Presencial',
  'duplicate manual entry attempt does not overwrite customer full_name'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000001', true);

-- T-027 offsets.
create temp table qc_entry as
  select uuid from public.queue_entries where business_id = 989001 limit 1;
grant select on qc_entry to authenticated;

select is(
  (public.adjust_queue_entry_offset((select uuid from qc_entry), 5) ->> 'manual_offset_min')::integer,
  5,
  '+5 min stored'
);
select is(
  (public.adjust_queue_entry_offset((select uuid from qc_entry), -10) ->> 'manual_offset_min')::integer,
  -5,
  'offsets accumulate and may go negative'
);
select is(
  public.adjust_queue_entry_offset((select uuid from qc_entry), 500) ->> 'code',
  'invalid_input',
  'oversized delta rejected'
);
select is(
  public.adjust_queue_entry_offset((select uuid from qc_entry), 7) ->> 'code',
  'invalid_input',
  'delta outside 5-minute steps is rejected'
);
select is(
  (public.adjust_queue_entry_offset((select uuid from qc_entry), 5) ->> 'manual_offset_min')::integer,
  0,
  'multiple-of-5 delta is accepted and accumulates from -5'
);

-- T-026 queue status.
select is(
  public.set_queue_entry_status((select uuid from qc_entry), 'completado') ->> 'code',
  'invalid_input',
  'only llamado/ausente are allowed from the panel'
);
select is(
  public.set_queue_entry_status((select uuid from qc_entry), 'llamado') ->> 'status',
  'llamado',
  'waiting turn can be called'
);
select is(
  public.set_queue_entry_status((select uuid from qc_entry), 'llamado') ->> 'code',
  'invalid_transition',
  'calling twice is rejected'
);

-- Tenant isolation.
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000002', true);
select is(
  public.adjust_queue_entry_offset((select uuid from qc_entry), 5) ->> 'code',
  'not_found',
  'other tenant cannot touch the turn'
);
select is(
  (select count(*)::integer from public.get_professional_service_history() where service_id = 979001),
  0,
  'service history is scoped to the authenticated professional'
);
select is(
  public.resolve_late_appointment('aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaa1'::uuid, 'no_show') ->> 'code',
  'not_found',
  'other tenant cannot resolve the late appointment'
);
select set_config('request.jwt.claim.sub', '87000000-0000-4000-8000-000000000001', true);

-- Late appointments.
select is(
  public.resolve_late_appointment('aaaaaaaa-0003-4aaa-8aaa-aaaaaaaaaaa3'::uuid, 'no_show') ->> 'code',
  'not_late',
  'future appointment is not late'
);
select is(
  public.resolve_late_appointment('aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaa1'::uuid, 'no_show') ->> 'status',
  'no_asistio',
  'late appointment can be marked no_asistio'
);
select is(
  public.resolve_late_appointment('aaaaaaaa-0002-4aaa-8aaa-aaaaaaaaaaa2'::uuid, 'move_to_queue') ->> 'ok',
  'true',
  'late appointment moves to the queue'
);

select is(
  public.resolve_late_appointment('aaaaaaaa-0004-4aaa-8aaa-aaaaaaaaaaa4'::uuid, 'wait') ->> 'ok',
  'true',
  'waiting reschedules the late appointment to the next 5-minute mark'
);

reset role;
select is(
  (select a.status from public.appointments a where a.id = 949002),
  'cancelada',
  'moved appointment is cancelled by the professional'
);
select is(
  (select count(*)::integer from public.queue_entries qe
     join public.queue_entry_services qes on qes.queue_entry_id = qe.id
    where qe.customer_id = 969002 and qes.service_name_snapshot = 'Servicio Control'),
  1,
  'queue entry keeps the appointment service snapshot'
);

select * from finish();
rollback;
