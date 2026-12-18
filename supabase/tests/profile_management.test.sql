begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('71000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'profile-owner@test.local', '', now(), now(), now()),
  ('72000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'profile-other@test.local', '', now(), now(), now());
insert into public.businesses (id, slug, name, is_onboarding_complete)
overriding system value values (971001, 'profile-test', 'Profile Before', true);
insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values (972001, 971001, '71000000-0000-4000-8000-000000000001', 'Professional Before');
insert into public.payment_methods (business_id, code, label, is_active, sort_order)
values
  (971001, 'cash', 'Efectivo', true, 0),
  (971001, 'nequi', 'Nequi', true, 1),
  (971001, 'daviplata', 'Daviplata', true, 2),
  (971001, 'bancolombia', 'Bancolombia', true, 3),
  (971001, 'bre_b', 'Llave Bre-B', true, 4);

select ok(
  not has_function_privilege('anon', 'public.update_professional_profile(text,text,text,text,double precision,double precision,text,text,text,text[],jsonb)', 'execute'),
  'anonymous users cannot execute profile updates'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);
select lives_ok(
  $$select public.update_professional_profile(
    'Profile After', 'Professional After', 'A clear public bio.', 'Calle 10 # 5-20', 4.65, -74.05,
    'studio.profile', 'studio_profile', null, '{}',
    '[{"code":"cash","is_active":true},{"code":"nequi","is_active":true},{"code":"daviplata","is_active":false},{"code":"bancolombia","is_active":false},{"code":"bre_b","is_active":false}]'::jsonb
  )$$,
  'authenticated owner updates profile and payment settings atomically'
);
select is((select name from public.businesses where id = 971001), 'Profile After', 'business name updates');
select is((select bio from public.professionals where id = 972001), 'A clear public bio.', 'professional bio updates');
select ok((select lat = 4.65 and lng = -74.05 and instagram_handle = 'studio.profile' from public.businesses where id = 971001), 'location and social handle update');
select is((select count(*)::integer from public.payment_methods where business_id = 971001 and is_active), 2, 'payment methods update as one selection');

select throws_ok(
  $$select public.update_professional_profile(
    'Invalid Change', 'Professional After', null, null, null, null, null, null, null,
    array['00000000-0000-4000-8000-000000000000/gallery/outside.webp']::text[],
    '[{"code":"cash","is_active":true},{"code":"nequi","is_active":true},{"code":"daviplata","is_active":false},{"code":"bancolombia","is_active":false},{"code":"bre_b","is_active":false}]'::jsonb
  )$$,
  '22023', 'invalid_gallery_paths', 'owner cannot attach media from another business'
);
select throws_ok(
  $$select public.update_professional_profile(
    'Invalid Change', 'Professional After', null, null, null, null, null, null,
    (select uuid::text from public.businesses where id = 971001) || '/avatar/..',
    array[]::text[],
    '[{"code":"cash","is_active":true},{"code":"nequi","is_active":true},{"code":"daviplata","is_active":false},{"code":"bancolombia","is_active":false},{"code":"bre_b","is_active":false}]'::jsonb
  )$$,
  '22023', 'invalid_avatar_path', 'avatar path rejects dot-dot filename in SQL'
);
select throws_ok(
  $$select public.update_professional_profile(
    'Invalid Change', 'Professional After', null, null, null, null, null, null, null,
    array[(select uuid::text from public.businesses where id = 971001) || '/gallery/.']::text[],
    '[{"code":"cash","is_active":true},{"code":"nequi","is_active":true},{"code":"daviplata","is_active":false},{"code":"bancolombia","is_active":false},{"code":"bre_b","is_active":false}]'::jsonb
  )$$,
  '22023', 'invalid_gallery_paths', 'gallery path rejects dot filename in SQL'
);
select is((select name from public.businesses where id = 971001), 'Profile After', 'invalid media paths roll back the full profile update');
reset role;

set local role anon;
select ok(public.get_public_business('profile-test') ? 'payment_methods', 'public business response includes safe payment method projection');
select ok(public.get_public_business('profile-test')::text not like '%971001%', 'public profile does not expose sequential ids');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '72000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $$select public.update_professional_profile(
    'Unauthorized', 'Unauthorized', null, null, null, null, null, null, null, '{}',
    '[{"code":"cash","is_active":true},{"code":"nequi","is_active":true},{"code":"daviplata","is_active":true},{"code":"bancolombia","is_active":true},{"code":"bre_b","is_active":true}]'::jsonb
  )$$,
  '42501', 'professional_profile_not_found', 'user without a professional profile cannot update a business'
);
reset role;

select * from finish();
rollback;
