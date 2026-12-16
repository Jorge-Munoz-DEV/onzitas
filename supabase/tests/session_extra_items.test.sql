begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('85000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'extras-owner@test.local', '', now(), now(), now()),
  ('85000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'extras-other@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, timezone, is_onboarding_complete)
overriding system value values
  (987001, '77777777-4444-4777-8777-777777777801', 'extras-test-1', 'Estudio Extras 1', 'America/Bogota', true),
  (987002, '77777777-4444-4777-8777-777777777802', 'extras-test-2', 'Estudio Extras 2', 'America/Bogota', true);

insert into public.professionals (id, uuid, business_id, user_id, display_name, session_target_min, is_active)
overriding system value values
  (997001, '88888888-4444-4888-8888-888888888801', 987001, '85000000-0000-4000-8000-000000000001', 'Pro Extras 1', 45, true),
  (997002, '88888888-4444-4888-8888-888888888802', 987002, '85000000-0000-4000-8000-000000000002', 'Pro Extras 2', 45, true);

insert into public.services (id, uuid, business_id, professional_id, name, price_cop, duration_min, is_active, sort_order)
overriding system value values
  (977001, '99999999-4444-4999-8999-999999999901', 987001, 997001, 'Servicio Base', 30000, 40, true, 0),
  (977002, '99999999-4444-4999-8999-999999999902', 987001, 997001, 'Servicio Extra Activo', 15000, 15, true, 1),
  (977003, '99999999-4444-4999-8999-999999999903', 987001, 997001, 'Servicio Extra Pausado', 12000, 10, false, 2),
  (977004, '99999999-4444-4999-8999-999999999904', 987002, 997002, 'Servicio Ajeno', 20000, 20, true, 0);

insert into public.customers (id, business_id, full_name, phone_e164)
overriding system value values
  (967001, 987001, 'Cliente Extras', '+573004440091'),
  (967002, 987001, 'Cliente En Espera', '+573004440092');

insert into public.queue_entries (
  id, uuid, business_id, professional_id, customer_id, queue_date, position, status, origin
) overriding system value values
  (947001, 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb11', 987001, 997001, 967001, (now() at time zone 'America/Bogota')::date, 1, 'llamado', 'qr'),
  (947002, 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb12', 987001, 997001, 967002, (now() at time zone 'America/Bogota')::date, 2, 'esperando', 'qr');

insert into public.queue_entry_services (
  queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
) values (947001, 977001, 'Servicio Base', 30000, 40);

-- 1. Privileges: anon cannot call extra toggle RPC or triggers.
select ok(
  not has_function_privilege('anon', 'public.set_professional_session_extra(uuid, uuid, boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.set_professional_session_extra(uuid, uuid, boolean)', 'execute')
    and not has_function_privilege('authenticated', 'public.enforce_session_items_mutability()', 'execute')
    and not has_function_privilege('authenticated', 'public.notify_queue_session_item_change()', 'execute'),
  'extra session item RPC is restricted to authenticated and triggers are internal'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '85000000-0000-4000-8000-000000000001', true);

create temp table active_sess as
select public.start_professional_session('queue_entry', 'bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb11'::uuid) as res;
grant select on active_sess to authenticated;

-- 2-4. Rejects planned service, inactive service, and cross-tenant service.
select is(
  public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999901'::uuid,
    true
  ) ->> 'code',
  'service_already_planned',
  'planned base service cannot be re-added as extra'
);

select is(
  public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999903'::uuid,
    true
  ) ->> 'code',
  'service_not_available',
  'inactive service cannot be added as extra'
);

select is(
  public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999904'::uuid,
    true
  ) ->> 'code',
  'service_not_available',
  'other business service cannot be added as extra'
);

-- 5-6. Adding extra succeeds, computes exact subtotal, and is idempotent.
select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    true
  ) ->> 'subtotal_cop')::integer,
  45000,
  'adding active extra computes subtotal 45000 COP'
);

select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    true
  ) ->> 'subtotal_cop')::integer,
  45000,
  're-adding same extra is idempotent without duplicate row'
);

-- 7-9. Verify single extra row, trigger blocks direct UPDATE and deleting planned item, Realtime broadcast emitted.
reset role;
select is(
  (select count(*)::integer from public.session_items si
     join public.sessions s on s.id = si.session_id
    where s.uuid = (select (res ->> 'session_uuid')::uuid from active_sess)
      and si.is_extra = true),
  1,
  'exactly one extra row persisted'
);

select ok(
  exists (
    select 1 from realtime.messages
    where topic = 'queue-entry:bbbbbbbb-4444-4bbb-8bbb-bbbbbbbbbb12'
      and event = 'queue_updated'
  ),
  'adding extra item notifies waiting queue entries via Realtime'
);

select throws_ok(
  format(
    $$update public.session_items set unit_price_cop = 0 where session_id = (select id from public.sessions where uuid = %L)$$,
    (select res ->> 'session_uuid' from active_sess)
  ),
  '23514',
  'immutable_session_item',
  'trigger blocks updating session_items rows directly'
);

select throws_ok(
  format(
    $$delete from public.session_items where session_id = (select id from public.sessions where uuid = %L) and is_extra = false$$,
    (select res ->> 'session_uuid' from active_sess)
  ),
  '23514',
  'cannot_remove_planned_session_item',
  'trigger blocks deleting planned session_items'
);

-- 10. Other tenant cannot toggle extras on another professional session.
set local role authenticated;
select set_config('request.jwt.claim.sub', '85000000-0000-4000-8000-000000000002', true);
select is(
  public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    false
  ) ->> 'code',
  'not_found',
  'other tenant cannot mutate another professional session items'
);

-- 11-12. Owner removes extra and subtotal restores cleanly; removal is idempotent.
select set_config('request.jwt.claim.sub', '85000000-0000-4000-8000-000000000001', true);
select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    false
  ) ->> 'subtotal_cop')::integer,
  30000,
  'removing extra restores subtotal 30000 COP'
);

select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    false
  ) ->> 'ok'),
  'true',
  'removing already-absent extra stays idempotent'
);

-- 13-14. Re-add extra, finish session, then verify ended session rejects extra toggles and direct SQL mutations.
select is(
  (public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    true
  ) ->> 'subtotal_cop')::integer,
  45000,
  're-adding extra before session finish succeeds'
);

select is(
  public.finish_professional_session((select (res ->> 'session_uuid')::uuid from active_sess)) ->> 'ok',
  'true',
  'finishing session with extra succeeds'
);

select is(
  public.set_professional_session_extra(
    (select (res ->> 'session_uuid')::uuid from active_sess),
    '99999999-4444-4999-8999-999999999902'::uuid,
    false
  ) ->> 'code',
  'session_already_ended',
  'extra toggle is rejected once session has ended'
);

reset role;
select throws_ok(
  format(
    $$delete from public.session_items where session_id = (select id from public.sessions where uuid = %L) and is_extra = true$$,
    (select res ->> 'session_uuid' from active_sess)
  ),
  '23514',
  'session_already_ended',
  'trigger blocks deleting extra items after session ends'
);

select * from finish();
rollback;
