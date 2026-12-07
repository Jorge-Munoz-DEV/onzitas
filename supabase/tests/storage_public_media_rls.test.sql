begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('30000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'media-a@test.local', '', now(), now(), now()),
  ('40000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'media-b@test.local', '', now(), now(), now());

insert into public.businesses (id, uuid, slug, name, is_onboarding_complete)
overriding system value values
  (960001, 'aaaaaaaa-1111-4111-8111-111111111111', 'media-tenant-a', 'Media Tenant A', true),
  (960002, 'bbbbbbbb-2222-4222-8222-222222222222', 'media-tenant-b', 'Media Tenant B', true);

insert into public.professionals (id, business_id, user_id, display_name)
overriding system value values
  (970001, 960001, '30000000-0000-4000-8000-000000000001', 'Media Owner A'),
  (970002, 960002, '40000000-0000-4000-8000-000000000002', 'Media Owner B');

insert into storage.objects (bucket_id, name)
values ('public-media', 'aaaaaaaa-1111-4111-8111-111111111111/invalid/stray.png');

select is(
  (select file_size_limit from storage.buckets where id = 'public-media'),
  2097152::bigint,
  'public-media bucket enforces 2 MB file size limit'
);

select is(
  (select allowed_mime_types from storage.buckets where id = 'public-media'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'public-media bucket allows only JPEG, PNG, and WebP'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000001', true);

select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('public-media', 'aaaaaaaa-1111-4111-8111-111111111111/avatar/photo.png', '30000000-0000-4000-8000-000000000001')$$,
  'tenant A can upload under its own business UUID prefix'
);

select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner) values ('public-media', 'bbbbbbbb-2222-4222-8222-222222222222/avatar/photo.png', '30000000-0000-4000-8000-000000000001')$$,
  null,
  null,
  'tenant A cannot upload under tenant B business UUID prefix'
);

select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000002', true);
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'public-media' and name = 'aaaaaaaa-1111-4111-8111-111111111111/avatar/photo.png';
reset role;

select is(
  (select count(*)::integer from storage.objects where bucket_id = 'public-media' and name = 'aaaaaaaa-1111-4111-8111-111111111111/avatar/photo.png'),
  1,
  'tenant B cannot delete tenant A media objects'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000001', true);
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'public-media' and name = 'aaaaaaaa-1111-4111-8111-111111111111/invalid/stray.png';
reset role;

select is(
  (select count(*)::integer from storage.objects where bucket_id = 'public-media' and name = 'aaaaaaaa-1111-4111-8111-111111111111/invalid/stray.png'),
  1,
  'tenant owner cannot delete an object with an invalid media path'
);

set local role anon;
select is(
  (select count(*)::integer from storage.objects where bucket_id = 'public-media' and name = 'aaaaaaaa-1111-4111-8111-111111111111/avatar/photo.png'),
  1,
  'anon can read public media objects'
);
reset role;

select * from finish();
rollback;
