-- Public media bucket for business avatars, galleries, and service photos.
-- Enforces <= 2 MB and allowed image MIME types at bucket level, and restricts
-- writes to the authenticated owner's `<business_uuid>/...` prefix.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'public-media',
  'public-media',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.owns_business_uuid(target_business_uuid text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.businesses b
    join public.professionals p on p.business_id = b.id
    where b.uuid::text = target_business_uuid
      and p.user_id = (select auth.uid())
  );
$$;

revoke all on function public.owns_business_uuid(text) from public, anon;
grant execute on function public.owns_business_uuid(text) to authenticated;

drop policy if exists public_media_read on storage.objects;
create policy public_media_read
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'public-media');

drop policy if exists public_media_tenant_insert on storage.objects;
create policy public_media_tenant_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'public-media'
    and public.owns_business_uuid(split_part(name, '/', 1))
  );

drop policy if exists public_media_tenant_update on storage.objects;
create policy public_media_tenant_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'public-media'
    and public.owns_business_uuid(split_part(name, '/', 1))
  )
  with check (
    bucket_id = 'public-media'
    and public.owns_business_uuid(split_part(name, '/', 1))
  );

drop policy if exists public_media_tenant_delete on storage.objects;
create policy public_media_tenant_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'public-media'
    and public.owns_business_uuid(split_part(name, '/', 1))
  );
