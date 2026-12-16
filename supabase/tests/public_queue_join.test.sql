begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('86000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'queue-join-owner@test.local', '', now(), now(), now()),
  ('86000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'queue-join-draft@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (988501, '77777777-6666-4777-8777-777777777776', 'queue-join-test', 'Estudio Join', 'America/Bogota', true),
  (988502, '77777777-7777-4777-8777-777777777777', 'queue-join-draft', 'Estudio Join Borrador', 'America/Bogota', false);

insert into public.professionals (id, uuid, business_id, user_id, display_name, is_active)
overriding system value values
  (998501, '88888888-6666-4888-8888-888888888886', 988501, '86000000-0000-4000-8000-000000000006', 'Pro Join', true),
  (998502, '88888888-7777-4888-8888-888888888887', 988502, '86000000-0000-4000-8000-000000000007', 'Pro Borrador', true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (978501, '99999999-6666-4999-8999-999999999996', 988501, 998501, 'Servicio Join', 30000, 30, true, 0),
  (978502, '99999999-7777-4999-8999-999999999997', 988501, 998501, 'Servicio Inactivo', 20000, 20, false, 1);

insert into public.working_hours (business_id, professional_id, day_of_week, is_working, start_time, end_time)
select 988501, 998501, d, true, '00:00'::time, '23:59'::time
from generate_series(0, 6) as d;

set local role anon;

-- 1-4. Domain rejections.
select is(
  public.create_public_queue_entry('queue-join-draft', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Uno', '+573002220001', true, false, null) ->> 'code',
  'business_not_found',
  'draft business rejects queue join'
);
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Uno', '+573002220001', false, false, null) ->> 'code',
  'data_policy_required',
  'data policy acceptance is mandatory (Ley 1581)'
);
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-7777-4999-8999-999999999997'::uuid, 'Cliente Uno', '+573002220001', true, false, null) ->> 'code',
  'service_not_available',
  'inactive service is rejected'
);
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Uno', '3002220001', true, false, null) ->> 'code',
  'invalid_input',
  'phone must be E.164'
);

-- 5-8. Successful join returns uuid, token, position, and exposes no sequential ids.
create temp table join_result as
select public.create_public_queue_entry(
  'queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Uno', '+573002220001', true, true, null
) as result;
grant select on join_result to anon;

select is((select result ->> 'ok' from join_result), 'true', 'first customer joins the queue');
select is((select (result ->> 'position')::integer from join_result), 1, 'first customer gets position 1');
select ok(
  (select result ->> 'access_token' from join_result) ~ '^[0-9a-f]{32}$'
    and (select result::text from join_result) not like '%988501%'
    and (select result::text from join_result) not like '%998501%',
  'response carries a 128-bit token and no sequential ids'
);
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Uno', '+573002220001', true, false, null) ->> 'code',
  'already_in_queue',
  'same phone cannot duplicate an active queue entry the same day'
);

-- 9. Second customer gets the next position.
select is(
  (public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Dos', '+573002220002', true, false, null) ->> 'position')::integer,
  2,
  'second customer gets position 2'
);

-- 10. Rate limit by IP digest.
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Tres', '+573002220003', true, false, 'not-a-digest') ->> 'code',
  'invalid_input',
  'malformed client ip digest is rejected'
);

-- 10b. Closed day / outside working hours rejects without inserting.
reset role;
update public.working_hours
set is_working = false
where professional_id = 998501
  and day_of_week = extract(dow from (now() at time zone 'America/Bogota'))::smallint;
set local role anon;

select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Cerrado', '+573002220009', true, false, null) ->> 'code',
  'business_closed',
  'non-working day rejects the public queue join'
);

reset role;
do $$
declare
  v_minute integer := (
    extract(hour from (now() at time zone 'America/Bogota'))::integer * 60
    + extract(minute from (now() at time zone 'America/Bogota'))::integer
    + 720
  ) % 1439;
begin
  update public.working_hours
  set is_working = true,
      start_time = make_time(v_minute / 60, v_minute % 60, 0),
      end_time = make_time(v_minute / 60, v_minute % 60, 0) + interval '1 minute',
      break_start = null,
      break_end = null
  where professional_id = 998501
    and day_of_week = extract(dow from (now() at time zone 'America/Bogota'))::smallint;
end;
$$;
set local role anon;

select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Fuera', '+573002220010', true, false, null) ->> 'code',
  'business_closed',
  'outside working hours rejects the public queue join'
);

reset role;
update public.working_hours
set is_working = true, start_time = '00:00'::time, end_time = '23:59'::time, break_start = null, break_end = null
where professional_id = 998501;

insert into public.time_off (business_id, professional_id, starts_at, ends_at, reason)
values (988501, 998501, now() - interval '15 minutes', now() + interval '45 minutes', 'Bloqueo test');
set local role anon;

select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Bloqueado', '+573002220011', true, false, null) ->> 'code',
  'business_closed',
  'active time_off rejects the public queue join'
);

reset role;
delete from public.time_off where professional_id = 998501;

-- 11-12. Persisted effects: snapshot service, usage event and consent.
select is(
  (select count(*)::integer from public.queue_entry_services qes
    join public.queue_entries qe on qe.id = qes.queue_entry_id
    where qe.business_id = 988501 and qes.duration_min_snapshot = 30 and qes.price_cop_snapshot = 30000),
  2,
  'each queue entry stores the service snapshot'
);
select is(
  (select count(*)::integer from public.usage_events where business_id = 988501 and event_type = 'queue_joined' and origin = 'public_web'),
  2,
  'queue_joined usage events are recorded'
);

-- 13-14. Privileges: rate limits table stays closed and the internal projector is not callable.
select ok(
  not has_function_privilege('anon', 'public.get_queue_busy_ranges(bigint, bigint, text, timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.get_queue_busy_ranges(bigint, bigint, text, timestamptz)', 'execute'),
  'get_queue_busy_ranges is internal-only'
);
select ok(
  has_function_privilege('anon', 'public.create_public_queue_entry(text, uuid, text, text, boolean, boolean, text, text)', 'execute')
    and not has_table_privilege('anon', 'public.queue_entries', 'select'),
  'anon can join via RPC but cannot read queue_entries directly'
);

-- 15-16. Duplicate queue join never mutates customers, and BAJA opt-out stays irrevocable.
set local role anon;
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Nombre Alterado', '+573002220001', true, false, null) ->> 'code',
  'already_in_queue',
  'duplicate join attempt rejects cleanly'
);
reset role;
select is(
  (select full_name from public.customers where business_id = 988501 and phone_e164 = '+573002220001'),
  'Cliente Uno',
  'duplicate join attempt does not overwrite customer full_name'
);

insert into public.customers (
  business_id, full_name, phone_e164, whatsapp_opt_in, whatsapp_opted_out_at, data_policy_accepted_at
) values (
  988501, 'Cliente Baja', '+573002220099', false, now() - interval '1 day', now() - interval '2 days'
);
set local role anon;
select is(
  public.create_public_queue_entry('queue-join-test', '99999999-6666-4999-8999-999999999996'::uuid, 'Cliente Baja', '+573002220099', true, true, null) ->> 'ok',
  'true',
  'opted-out customer can still join the queue'
);
reset role;
select ok(
  exists (
    select 1
    from public.customers
    where business_id = 988501
      and phone_e164 = '+573002220099'
      and whatsapp_opt_in = false
      and whatsapp_opted_out_at is not null
  ),
  'public queue join never reverts a previous BAJA opt-out'
);

select * from finish();
rollback;
