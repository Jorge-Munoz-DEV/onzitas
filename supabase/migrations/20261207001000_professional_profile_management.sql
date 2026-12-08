-- Profile updates stay atomic across business, professional, and payment data.
create or replace function public.update_professional_profile(
  p_business_name text,
  p_professional_name text,
  p_bio text,
  p_address text,
  p_lat double precision,
  p_lng double precision,
  p_instagram_handle text,
  p_tiktok_handle text,
  p_avatar_storage_path text,
  p_gallery_storage_paths text[],
  p_payment_methods jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_business_uuid uuid;
  target_professional_id bigint;
  method_count integer;
  distinct_method_count integer;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select b.id, b.uuid, p.id
    into target_business_id, target_business_uuid, target_professional_id
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = actor_id and b.is_onboarding_complete;
  if target_professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_business_name is null or char_length(btrim(p_business_name)) not between 2 and 80
    or p_professional_name is null or char_length(btrim(p_professional_name)) not between 2 and 80
    or (p_bio is not null and char_length(p_bio) > 500)
    or (p_address is not null and char_length(p_address) > 200)
    or (p_lat is not null and p_lat not between -90 and 90)
    or (p_lng is not null and p_lng not between -180 and 180)
    or (p_instagram_handle is not null and p_instagram_handle !~ '^[A-Za-z0-9._]{1,30}$')
    or (p_tiktok_handle is not null and p_tiktok_handle !~ '^[A-Za-z0-9._]{1,24}$') then
    raise exception using errcode = '22023', message = 'invalid_profile_data';
  end if;

  if p_avatar_storage_path is not null and p_avatar_storage_path !~ (
    '^' || target_business_uuid::text || '/avatar/[A-Za-z0-9._-]+$'
  ) then
    raise exception using errcode = '22023', message = 'invalid_avatar_path';
  end if;
  if p_gallery_storage_paths is null or cardinality(p_gallery_storage_paths) > 8
    or exists (
      select 1 from unnest(p_gallery_storage_paths) as gallery_paths(path)
      where path !~ ('^' || target_business_uuid::text || '/gallery/[A-Za-z0-9._-]+$')
    )
    or cardinality(p_gallery_storage_paths) <> (
      select count(distinct path) from unnest(p_gallery_storage_paths) as gallery_paths(path)
    ) then
    raise exception using errcode = '22023', message = 'invalid_gallery_paths';
  end if;

  if p_payment_methods is null or jsonb_typeof(p_payment_methods) <> 'array'
    or jsonb_array_length(p_payment_methods) <> 5 then
    raise exception using errcode = '22023', message = 'invalid_payment_methods';
  end if;
  select count(*), count(distinct item ->> 'code')
    into method_count, distinct_method_count
  from jsonb_array_elements(p_payment_methods) as methods(item)
  where item ->> 'code' in ('cash', 'nequi', 'daviplata', 'bancolombia', 'bre_b')
    and jsonb_typeof(item -> 'is_active') = 'boolean';
  if method_count <> 5 or distinct_method_count <> 5 then
    raise exception using errcode = '22023', message = 'invalid_payment_methods';
  end if;

  update public.businesses
  set name = btrim(p_business_name),
      address = nullif(btrim(p_address), ''),
      lat = p_lat,
      lng = p_lng,
      instagram_handle = nullif(p_instagram_handle, ''),
      tiktok_handle = nullif(p_tiktok_handle, '')
  where id = target_business_id;

  update public.professionals
  set display_name = btrim(p_professional_name),
      bio = nullif(btrim(p_bio), ''),
      avatar_storage_path = p_avatar_storage_path,
      gallery_storage_paths = p_gallery_storage_paths
  where id = target_professional_id;

  update public.payment_methods pm
  set is_active = methods.is_active
  from jsonb_to_recordset(p_payment_methods) as methods(code text, is_active boolean)
  where pm.business_id = target_business_id and pm.code = methods.code;
end;
$$;

revoke all on function public.update_professional_profile(
  text, text, text, text, double precision, double precision, text, text, text, text[], jsonb
) from public, anon;
grant execute on function public.update_professional_profile(
  text, text, text, text, double precision, double precision, text, text, text, text[], jsonb
) to authenticated;

-- Expose only active, non-sensitive payment method labels/codes to public pages.
create or replace function public.get_public_business(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'uuid', b.uuid,
    'slug', b.slug,
    'name', b.name,
    'vertical', b.vertical,
    'timezone', b.timezone,
    'address', b.address,
    'lat', b.lat,
    'lng', b.lng,
    'instagram_handle', b.instagram_handle,
    'tiktok_handle', b.tiktok_handle,
    'professional', jsonb_build_object(
      'uuid', p.uuid,
      'display_name', p.display_name,
      'bio', p.bio,
      'avatar_storage_path', p.avatar_storage_path,
      'gallery_storage_paths', p.gallery_storage_paths
    ),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'uuid', s.uuid,
        'name', s.name,
        'price_cop', s.price_cop,
        'duration_min', s.duration_min,
        'photo_storage_path', s.photo_storage_path,
        'sort_order', s.sort_order
      ) order by s.sort_order, s.id)
      from public.services s
      where s.business_id = b.id and s.is_active
    ), '[]'::jsonb),
    'working_hours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week', wh.day_of_week,
        'is_working', wh.is_working,
        'start_time', wh.start_time,
        'end_time', wh.end_time,
        'break_start', wh.break_start,
        'break_end', wh.break_end
      ) order by wh.day_of_week)
      from public.working_hours wh
      where wh.professional_id = p.id
    ), '[]'::jsonb),
    'payment_methods', coalesce((
      select jsonb_agg(jsonb_build_object('code', pm.code, 'label', pm.label) order by pm.sort_order)
      from public.payment_methods pm
      where pm.business_id = b.id and pm.is_active
    ), '[]'::jsonb)
  )
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;
$$;
