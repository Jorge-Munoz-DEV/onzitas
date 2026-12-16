begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('88000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'queue-hardening-owner@test.local', '', now(), now(), now()),
  ('88000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'queue-hardening-busy@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, late_tolerance_min, is_onboarding_complete)
overriding system value values
  (989501, '77777777-aaaa-4777-8777-777777777781', 'queue-hardening-test', 'Estudio Hardening', 'America/Bogota', 30, true),
  (989502, '77777777-bbbb-4777-8777-777777777782', 'queue-hardening-busy', 'Estudio Busy', 'America/Bogota', 30, true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, is_active)
overriding system value values
  (999501, '88888888-aaaa-4888-8888-888888888885', 989501, '88000000-0000-4000-8000-000000000001', 'Pro Hardening', true),
  (999502, '88888888-bbbb-4888-8888-888888888886', 989502, '88000000-0000-4000-8000-000000000002', 'Pro Busy', true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (979501, '99999999-aaaa-4999-8999-999999999981', 989501, 999501, 'Servicio Hardening', 30000, 30, true, 0),
  (979502, '99999999-bbbb-4999-8999-999999999982', 989502, 999502, 'Servicio Busy', 30000, 30, true, 0);

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time)
select 989501, 999501, d, true, '00:00'::time, '23:59'::time from generate_series(0, 6) d
union all
select 989502, 999502, d, true, '09:00'::time, '19:00'::time from generate_series(0, 6) d;

insert into public.customers (id, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values
  (969501, 989501, 'Cliente Hardening', '+573006660001', now()),
  (969502, 989501, 'Cliente Salida', '+573006660002', now()),
  (969503, 989501, 'Cliente Tope Token', '+573006660003', now()),
  (969504, 989501, 'Cliente Tope Ip', '+573006660004', now()),
  (969505, 989501, 'Cliente Ip Mala', '+573006660005', now()),
  (969506, 989502, 'Cliente Busy', '+573006660006', now());

insert into public.queue_entries (
  id, business_id, professional_id, customer_id, access_token, queue_date, position, status, origin
) overriding system value values
  (949501, 989501, 999501, 969501, repeat('3', 32), (now() at time zone 'America/Bogota')::date, 1, 'esperando', 'qr'),
  (949502, 989501, 999501, 969502, repeat('4', 32), (now() at time zone 'America/Bogota')::date, 2, 'esperando', 'qr'),
  (949503, 989501, 999501, 969503, repeat('5', 32), (now() at time zone 'America/Bogota')::date, 3, 'esperando', 'qr'),
  (949504, 989501, 999501, 969504, repeat('6', 32), (now() at time zone 'America/Bogota')::date, 4, 'esperando', 'qr'),
  (949505, 989501, 999501, 969505, repeat('7', 32), (now() at time zone 'America/Bogota')::date, 5, 'esperando', 'qr'),
  (949506, 989502, 999502, 969506, repeat('8', 32), date '2026-12-14', 1, 'esperando', 'qr');

insert into public.queue_entry_services (queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot)
values
  (949501, 979501, 'Servicio Hardening', 30000, 30),
  (949506, 979502, 'Servicio Busy', 30000, 30);

-- Active single-service session plus three quantity=1 samples of 1800s and a
-- quantity=2 session of 7200s that must never count as a sample.
insert into public.sessions (
  id, uuid, business_id, professional_id, customer_id, started_at, ended_at, target_duration_min, duration_sec
) overriding system value values
  (939501, '33333333-aaaa-4555-8555-555555555551', 989501, 999501, 969501, now() - interval '10 minutes', null, 30, null),
  (939502, '33333333-aaaa-4555-8555-555555555552', 989501, 999501, 969501, now() - interval '90 minutes', now() - interval '60 minutes', 30, 1800),
  (939503, '33333333-aaaa-4555-8555-555555555553', 989501, 999501, 969501, now() - interval '80 minutes', now() - interval '50 minutes', 30, 1800),
  (939504, '33333333-aaaa-4555-8555-555555555554', 989501, 999501, 969501, now() - interval '70 minutes', now() - interval '40 minutes', 30, 1800),
  (939505, '33333333-aaaa-4555-8555-555555555555', 989501, 999501, 969501, now() - interval '15 minutes', now() - interval '5 minutes', 60, 7200);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
values
  (939501, 979501, 'Servicio Hardening', 30000, 30, 1, false),
  (939502, 979501, 'Servicio Hardening', 30000, 30, 1, false),
  (939503, 979501, 'Servicio Hardening', 30000, 30, 1, false),
  (939504, 979501, 'Servicio Hardening', 30000, 30, 1, false),
  (939505, 979501, 'Servicio Hardening', 30000, 30, 2, false);

-- Late appointment for the busy-range business: starts 20 min before the
-- deterministic p_now, so only a 30 min business tolerance keeps it blocking.
insert into public.appointments (
  id, business_id, professional_id, customer_id, starts_at, ends_at, total_price_cop, total_duration_min, status, origin
) overriding system value values
  (949507, 989502, 999502, 969506, timestamptz '2026-12-14 14:40:00+00', timestamptz '2026-12-14 15:10:00+00', 30000, 30, 'programada', 'manual');

-- 1-5. Public booking/live contexts expose tolerance and historical mean.
select is(
  (public.get_public_booking_context('queue-hardening-test') -> 'business' ->> 'late_tolerance_min')::integer,
  30,
  'booking context exposes the business late tolerance'
);
select is(
  (public.get_public_booking_context('queue-hardening-test') -> 'active_session' ->> 'historical_mean_min')::integer,
  30,
  'booking context exposes the active session historical mean'
);
select is(
  (public.get_public_business_live_context('queue-hardening-test') -> 'business' ->> 'late_tolerance_min')::integer,
  30,
  'live context exposes the business late tolerance'
);
select is(
  (public.get_public_business_live_context('queue-hardening-test') -> 'active_session' ->> 'historical_mean_min')::integer,
  30,
  'live context exposes the active session historical mean'
);
select ok(
  not exists (
    select 1
    from jsonb_array_elements(public.get_public_booking_context('queue-hardening-test') -> 'history') as h
    where h ->> 'duration_sec' = '7200'
  ),
  'quantity > 1 sessions never count as booking history samples'
);

-- 6. Busy ranges honour the business late tolerance (30, not the old 10).
select is(
  (
    select count(*)::integer
    from public.get_queue_busy_ranges(
      999502, 989502, 'America/Bogota', timestamptz '2026-12-14 15:00:00+00'
    ) as r
    where r.starts_at = timestamptz '2026-12-14 15:10:00+00'
      and r.ends_at = timestamptz '2026-12-14 15:40:00+00'
  ),
  1,
  'business late tolerance shifts the busy range past the late appointment'
);

-- 7. Booking serializes against queued entries via the shared advisory lock
--    key before the busy-range check. No real concurrency test exists: the
--    lock itself guarantees the check-then-insert serialization.
select ok(
  position('pg_advisory_xact_lock' in src.prosrc) > 0
    and position('pg_advisory_xact_lock' in src.prosrc) < position('get_queue_busy_ranges' in src.prosrc)
    and position('pg_advisory_xact_lock' in src.prosrc) < position('insert into public.appointments' in src.prosrc)
    and position(chr(39) || 'queue:' || chr(39) in src.prosrc) > 0,
  'create_public_appointment takes the queue advisory lock before busy check and insert'
)
from (
  select p.prosrc
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_public_appointment'
  limit 1
) src;

-- 8. Hardened token RPC signatures are executable by anon.
select ok(
  has_function_privilege('anon', 'public.leave_queue(text, text)', 'execute')
    and has_function_privilege('anon', 'public.get_queue_day_context(text, text)', 'execute'),
  'anon may execute the rate limited token RPCs'
);

set local role anon;

-- 9-12. Under-limit and malformed-input behaviour.
select is(
  public.get_queue_day_context(repeat('3', 32)) ->> 'type',
  'queue',
  'context under the token limit resolves normally'
);
select is(
  public.get_queue_day_context(repeat('3', 32), 'not-a-digest'),
  null,
  'malformed IP digest returns null context'
);
select ok(
  public.leave_queue(repeat('4', 32), repeat('a', 64)),
  'leave under both limits succeeds with the two-argument signature'
);
select ok(
  not public.leave_queue(repeat('7', 32), 'not-a-digest'),
  'malformed IP digest makes leave return false'
);

-- 13. Token context bucket exhausted.
reset role;
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values (
  'queue_context:' || encode(extensions.digest(repeat('3', 32), 'sha256'), 'hex'),
  now(), 120, now() + interval '600 seconds'
)
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select is(
  public.get_queue_day_context(repeat('3', 32)) ->> 'code',
  'rate_limited',
  'exhausted token context bucket returns rate_limited'
);

-- 14-15. IP context bucket exhausted, then normal without IP digest.
reset role;
delete from public.public_rate_limits
where bucket_key = 'queue_context:' || encode(extensions.digest(repeat('3', 32), 'sha256'), 'hex');
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values ('queue_context_ip:' || repeat('b', 64), now(), 300, now() + interval '600 seconds')
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select is(
  public.get_queue_day_context(repeat('3', 32), repeat('b', 64)) ->> 'code',
  'rate_limited',
  'exhausted IP context bucket returns rate_limited'
);
select is(
  public.get_queue_day_context(repeat('3', 32)) ->> 'type',
  'queue',
  'context resolves normally under the token limit without IP digest'
);

-- 16. Token leave bucket exhausted.
reset role;
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values (
  'queue_leave:' || encode(extensions.digest(repeat('5', 32), 'sha256'), 'hex'),
  now(), 10, now() + interval '600 seconds'
)
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select ok(
  not public.leave_queue(repeat('5', 32)),
  'exhausted token leave bucket returns false'
);

-- 17. IP leave bucket exhausted.
reset role;
insert into public.public_rate_limits (bucket_key, window_started_at, hit_count, expires_at)
values ('queue_leave_ip:' || repeat('c', 64), now(), 20, now() + interval '600 seconds')
on conflict (bucket_key) do update
  set window_started_at = excluded.window_started_at,
      hit_count = excluded.hit_count,
      expires_at = excluded.expires_at;
set local role anon;

select ok(
  not public.leave_queue(repeat('6', 32), repeat('c', 64)),
  'exhausted IP leave bucket returns false'
);

reset role;

-- 18-19. Persisted effects of the leave attempts.
select is(
  (select status from public.queue_entries where id = 949502),
  'cancelado',
  'successful leave cancels the queue entry'
);
select is(
  (select count(*)::integer from public.queue_entries where id in (949503, 949504, 949505) and status = 'esperando'),
  3,
  'denied or malformed leave attempts keep their entries waiting'
);

-- 20. Active session with quantity > 1 exposes historical_mean_min as null.
update public.session_items
set quantity = 2
where session_id = 939501;

select ok(
  (public.get_public_booking_context('queue-hardening-test') -> 'active_session' ->> 'historical_mean_min') is null
    and (public.get_public_booking_context('queue-hardening-test') -> 'active_session') ? 'historical_mean_min',
  'active session with quantity > 1 leaves historical_mean_min as null'
);

-- 21. get_queue_busy_ranges uses historical_mean_min when it exceeds planned duration.
delete from public.sessions where id = 939501;

insert into public.sessions (
  id, uuid, business_id, professional_id, customer_id, started_at, ended_at, target_duration_min, duration_sec
) overriding system value values
  (939501, '33333333-aaaa-4555-8555-555555555551', 989501, 999501, 969501, timestamptz '2026-12-14 14:50:00+00', null, 10, null);

insert into public.session_items (session_id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra)
values
  (939501, 979501, 'Servicio Hardening', 30000, 10, 1, false);

select is(
  (
    select count(*)::integer
    from public.get_queue_busy_ranges(
      999501, 989501, 'America/Bogota', timestamptz '2026-12-14 15:00:00+00'
    ) as r
    where r.starts_at = timestamptz '2026-12-14 15:00:00+00'
      and r.ends_at = timestamptz '2026-12-14 15:20:00+00'
  ),
  1,
  'get_queue_busy_ranges extends the active session end using historical_mean_min'
);

select * from finish();
rollback;
