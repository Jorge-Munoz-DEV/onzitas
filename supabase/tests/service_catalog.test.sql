begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('70000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'svc-owner-a@test.local', '', now(), now(), now()),
  ('70000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'svc-owner-b@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, is_onboarding_complete)
overriding system value values
  (981001, '11111111-aaaa-4111-8111-111111111111', 'svc-catalog-a', 'Catalogo A', true),
  (981002, '22222222-bbbb-4222-8222-222222222222', 'svc-catalog-b', 'Catalogo B', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (991001, 981001, '70000000-0000-4000-8000-000000000001', 'Owner Catalogo A'),
  (991002, 981002, '70000000-0000-4000-8000-000000000002', 'Owner Catalogo B');

insert into public.services (uuid, business_id, professional_id, name, price_cop, duration_min, sort_order)
values
  ('aaaa0000-0000-4000-8000-000000000001', 981001, 991001, 'Servicio Inicial', 25000, 40, 0),
  ('bbbb0000-0000-4000-8000-000000000001', 981002, 991002, 'Servicio Ajeno', 30000, 45, 0);

set local role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000001', true);

select lives_ok(
  $$select public.save_professional_service(
      null,
      'Servicio Premium',
      42000,
      60,
      '11111111-aaaa-4111-8111-111111111111/services/premium.webp',
      true
    )$$,
  'owner creates new service with valid COP price, duration, and owned photo path'
);

select throws_ok(
  $$select public.save_professional_service(
      null,
      'Foto Cruzada',
      20000,
      30,
      '22222222-bbbb-4222-8222-222222222222/services/hijack.webp',
      true
    )$$,
  '22023',
  'invalid_service_photo_path',
  'rejects service photo path outside the owner business UUID prefix'
);

select throws_ok(
  $$select public.save_professional_service(
      null,
      'Foto Traversal',
      20000,
      30,
      '11111111-aaaa-4111-8111-111111111111/services/..',
      true
    )$$,
  '22023',
  'invalid_service_photo_path',
  'rejects dot-dot service photo filename in SQL'
);

select throws_ok(
  $$select public.save_professional_service(
      'bbbb0000-0000-4000-8000-000000000001',
      'Intento Edicion Ajena',
      15000,
      30,
      null,
      true
    )$$,
  'P0002',
  'service_not_found',
  'owner A cannot edit a service belonging to business B'
);

select throws_ok(
  $$select public.set_professional_service_active('bbbb0000-0000-4000-8000-000000000001', false)$$,
  'P0002',
  'service_not_found',
  'owner A cannot deactivate a service belonging to business B'
);

select lives_ok(
  $$select public.reorder_professional_services(
      array[
        (select uuid from public.services where business_id = 981001 and name = 'Servicio Premium'),
        'aaaa0000-0000-4000-8000-000000000001'::uuid
      ]
    )$$,
  'owner reorders all services atomically'
);

select is(
  (select public.get_public_business('svc-catalog-a') -> 'services' -> 0 ->> 'name'),
  'Servicio Premium',
  'public business RPC reflects updated sort_order immediately'
);

select lives_ok(
  $$select public.set_professional_service_active('aaaa0000-0000-4000-8000-000000000001', false)$$,
  'owner toggles service inactive in one call'
);

select is(
  jsonb_array_length(public.get_public_business('svc-catalog-a') -> 'services'),
  1,
  'deactivated services are hidden from public business projection'
);

select throws_ok(
  $$select public.reorder_professional_services(array['aaaa0000-0000-4000-8000-000000000001'::uuid])$$,
  '22023',
  'invalid_service_order',
  'reorder rejects partial service lists'
);

reset role;

select * from finish();
rollback;
