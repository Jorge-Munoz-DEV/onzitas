begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('84000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'session-owner@test.local', '', now(), now(), now()),
  ('84000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'session-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (986001, '77777777-4444-4777-8777-777777777771', 'session-test-1', 'Estudio Sesión 1', 'America/Bogota', true),
  (986002, '77777777-4444-4777-8777-777777777772', 'session-test-2', 'Estudio Sesión 2', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (996001, '88888888-4444-4888-8888-888888888881', 986001, '84000000-0000-4000-8000-000000000001', 'Pro Sesión 1', 45, true),
  (996002, '88888888-4444-4888-8888-888888888882', 986002, '84000000-0000-4000-8000-000000000002', 'Pro Sesión 2', 45, true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (976001, '99999999-4444-4999-8999-999999999981', 986001, 996001, 'Servicio Sesión', 35000, 40, true, 0);

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (966001, 986001, 'Cliente Cola', '+573004440001'),
  (966002, 986001, 'Cliente Cita', '+573004440002');

insert into public.queue_entries (
  id, uuid, business_id, professional_id, customer_id, queue_date, position, status, origin
) overriding system value values (
  946001,
  'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbbb1',
  986001,
  996001,
  966001,
  (now() at time zone 'America/Bogota')::date,
  1,
  'llamado',
  'qr'
);

insert into public.queue_entry_services (
  queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values (946001, 976001, 'Servicio Sesión', 35000, 40);

insert into public.appointments (
  id, uuid, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  946002,
  'aaaaaaaa-4444-4aaa-8aaa-aaaaaaaaaaa1',
  986001,
  996001,
  966002,
  now() - interval '5 minutes',
  now() + interval '35 minutes',
  35000,
  40,
  'confirmada',
  'public_web'
);

insert into public.appointment_services (
  appointment_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values (946002, 976001, 'Servicio Sesión', 35000, 40);

-- 1. Privileges: anon cannot call session RPCs or the lifecycle trigger.
select ok(
  not has_function_privilege('anon', 'public.start_professional_session(text, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.finish_professional_session(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.start_professional_session(text, uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.finish_professional_session(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.enforce_session_lifecycle()', 'execute'),
  'session lifecycle RPCs are restricted to authenticated and trigger helper is internal'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '84000000-0000-4000-8000-000000000001', true);

-- 2-3. Invalid inputs rejected cleanly.
select is(
  public.start_professional_session('other', 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbbb1'::uuid) ->> 'code',
  'invalid_input',
  'invalid source type is rejected'
);
select is(
  public.start_professional_session('queue_entry', 'cccccccc-4444-4ccc-8ccc-ccccccccccc9'::uuid) ->> 'code',
  'not_found',
  'unknown source uuid returns not_found'
);

-- 4. Start session from queue entry.
create temp table first_session as
select public.start_professional_session('queue_entry', 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbbb1'::uuid) as res;
grant select on first_session to authenticated;

select is(
  (select res ->> 'ok' from first_session),
  'true',
  'starting session from called queue entry succeeds'
);
select is(
  (select (res ->> 'target_duration_min')::integer from first_session),
  45,
  'session uses target duration of 45 min'
);

-- 5. Cannot start a second active session while one is open.
select is(
  public.start_professional_session('appointment', 'aaaaaaaa-4444-4aaa-8aaa-aaaaaaaaaaa1'::uuid) ->> 'code',
  'session_already_active',
  'second active session is rejected while first is open'
);

-- 6-9. Verify queue transition, copied items, and Realtime notification.
reset role;
select is(
  (select status from public.queue_entries where id = 946001),
  'en_curso',
  'queue entry transitions to en_curso'
);
select is(
  (select count(*)::integer from public.session_items si
     join public.sessions s on s.id = si.session_id
    where s.uuid = (select (res ->> 'session_uuid')::uuid from first_session)
      and si.service_name_snapshot = 'Servicio Sesión'
      and si.unit_price_cop = 35000
      and si.is_extra = false),
  1,
  'session_items receives planned service snapshot'
);
select is(
  (select count(*)::integer from public.usage_events
    where business_id = 986001 and event_type = 'session_started' and origin = 'panel'),
  1,
  'session_started usage event recorded'
);
select ok(
  exists (
    select 1 from realtime.messages
    where topic = 'queue-entry:bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbbb1'
      and event = 'queue_updated'
  ),
  'starting queue session broadcasts Realtime update for the entry'
);

-- 10-11. Other tenant cannot finish this session.
set local role authenticated;
select set_config('request.jwt.claim.sub', '84000000-0000-4000-8000-000000000002', true);
select is(
  public.finish_professional_session((select (res ->> 'session_uuid')::uuid from first_session)) ->> 'code',
  'not_found',
  'other tenant cannot finish another professional session'
);

-- 12-13. Owner finishes the queue session, and cannot finish it twice.
select set_config('request.jwt.claim.sub', '84000000-0000-4000-8000-000000000001', true);
select is(
  public.finish_professional_session((select (res ->> 'session_uuid')::uuid from first_session)) ->> 'ok',
  'true',
  'owner finishes active queue session'
);
select is(
  public.finish_professional_session((select (res ->> 'session_uuid')::uuid from first_session)) ->> 'code',
  'session_already_ended',
  'finishing an already ended session returns session_already_ended'
);

-- 14-16. Queue entry is completado, customer timestamp updated, lifecycle trigger blocks direct tamper.
reset role;
select is(
  (select status from public.queue_entries where id = 946001),
  'completado',
  'queue entry transitions to completado on session finish'
);
select ok(
  (select last_completed_session_at is not null from public.customers where id = 966001),
  'customer last_completed_session_at is updated'
);
select throws_ok(
  format(
    $$update public.sessions set duration_sec = 999 where uuid = %L$$,
    (select res ->> 'session_uuid' from first_session)
  ),
  '23514',
  'session_already_ended',
  'enforce_session_lifecycle blocks tampering with completed sessions'
);

-- 17-20. Start and finish session from an appointment (with arrival_delay_sec).
set local role authenticated;
select set_config('request.jwt.claim.sub', '84000000-0000-4000-8000-000000000001', true);
create temp table appt_session as
select public.start_professional_session('appointment', 'aaaaaaaa-4444-4aaa-8aaa-aaaaaaaaaaa1'::uuid) as res;
grant select on appt_session to authenticated;

select is(
  (select res ->> 'ok' from appt_session),
  'true',
  'starting session from appointment succeeds once previous session ended'
);
select is(
  public.finish_professional_session((select (res ->> 'session_uuid')::uuid from appt_session)) ->> 'ok',
  'true',
  'finishing appointment session succeeds'
);

reset role;
select is(
  (select status from public.appointments where id = 946002),
  'completada',
  'appointment transitions to completada on session finish'
);
select ok(
  (select arrival_delay_sec >= 240 from public.sessions where appointment_id = 946002),
  'appointment session records arrival_delay_sec'
);

select * from finish();
rollback;
