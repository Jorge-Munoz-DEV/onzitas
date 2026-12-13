begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner-a@test.local', '', now(), now(), now()),
  ('20000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'owner-b@test.local', '', now(), now(), now());

insert into public.businesses (id, slug, name, is_onboarding_complete)
overriding system value values (910001, 'tenant-a-test', 'Tenant A', true), (910002, 'tenant-b-test', 'Tenant B', true);
insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (920001, 910001, '10000000-0000-4000-8000-000000000001', 'Owner A'),
  (920002, 910002, '20000000-0000-4000-8000-000000000002', 'Owner B');
insert into public.services (business_id, professional_id, name, price_cop, duration_min)
values (910001, 920001, 'Service A', 10000, 30), (910002, 920002, 'Service B', 20000, 45);
insert into public.customers (id, business_id, full_name, phone_e164, data_policy_accepted_at)
overriding system value values (930001, 910001, 'Customer A', '+573001234567', now());
insert into public.appointments (
  id, access_token, business_id, professional_id, customer_id, starts_at, ends_at,
  total_price_cop, total_duration_min, status, origin
) overriding system value values (
  940001, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 910001, 920001, 930001,
  now() + interval '3 hours', now() + interval '3 hours 30 minutes',
  10000, 30, 'programada', 'public_web'
);
insert into public.queue_entries (
  id, access_token, business_id, professional_id, customer_id, queue_date,
  position, status, origin
) overriding system value values (
  950001, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 910001, 920001, 930001,
  (now() at time zone 'America/Bogota')::date, 1, 'esperando', 'public_web'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select is((select count(*)::integer from public.businesses), 1, 'owner sees only own business');
select is((select count(*)::integer from public.services), 1, 'owner sees only own services');
select is((select count(*)::integer from public.businesses where id = 910002), 0, 'owner cannot read another business');
update public.services set price_cop = 1 where business_id = 910002;
reset role;
select is((select price_cop from public.services where business_id = 910002), 20000, 'owner cannot update another business');

set local role anon;
select ok(not has_table_privilege('anon', 'public.customers', 'select'), 'anon has no direct customer read grant');
select ok(not has_table_privilege('anon', 'public.appointments', 'select'), 'anon has no direct appointment read grant');
select ok(not has_table_privilege('anon', 'public.queue_entries', 'select'), 'anon has no direct queue read grant');
select ok(public.get_public_business('tenant-a-test') ? 'professional', 'public slug RPC returns projected profile');
select ok(public.get_public_business('tenant-a-test')::text not like '%910001%', 'public slug RPC does not expose sequential ids');
select is(public.get_token_status('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') ->> 'type', 'appointment', 'access token resolves appointment');
select is(public.get_token_status('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb') ->> 'type', 'queue', 'access token resolves queue entry');
select ok((public.cancel_appointment('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') ->> 'ok')::boolean, 'access token cancels eligible appointment');
select ok(public.leave_queue('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), 'access token leaves active queue entry');
select ok(public.get_token_status('invalid-token') is null, 'invalid token format returns no private data');
reset role;

select * from finish();
rollback;
