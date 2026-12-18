-- T-041: hardening after the independent Fase 1/6 review.
-- 1) Onboarding reads the vertical's session target instead of hard-coding 45.
-- 2) Media paths cannot contain "." / ".." file names accepted by the old regex.
-- 3) Shared per-IP rate limit for public GET endpoints (slugs, live, availability).

drop function if exists public.complete_professional_onboarding(
  text, text, text, text, jsonb, jsonb
);

create or replace function public.complete_professional_onboarding(
  p_business_name text,
  p_professional_name text,
  p_slug text,
  p_vertical text,
  p_session_target_min integer,
  p_schedule jsonb,
  p_service jsonb
)
returns table (business_uuid uuid, business_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  new_business_id bigint;
  new_business_uuid uuid;
  schedule_item jsonb;
  violated_constraint text;
  service_name text;
  service_price integer;
  service_duration integer;
  professional_id bigint;
  schedule_days integer;
  distinct_schedule_days integer;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  if exists (select 1 from public.professionals p where p.user_id = actor_id) then
    raise exception using errcode = 'P0001', message = 'onboarding_already_completed';
  end if;

  if p_business_name is null
    or p_professional_name is null
    or char_length(btrim(p_business_name)) not between 2 and 80
    or char_length(btrim(p_professional_name)) not between 2 and 80 then
    raise exception using errcode = '22023', message = 'invalid_profile_name';
  end if;

  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    raise exception using errcode = '22023', message = 'invalid_slug';
  end if;

  if exists (select 1 from public.businesses b where b.slug = p_slug) then
    raise exception using errcode = 'P0001', message = 'slug_unavailable';
  end if;

  if p_vertical is null or p_vertical not in ('barber', 'demo_minimal') then
    raise exception using errcode = '22023', message = 'invalid_vertical';
  end if;

  if p_session_target_min is null or p_session_target_min not between 5 and 480 then
    raise exception using errcode = '22023', message = 'invalid_session_target';
  end if;

  if p_schedule is null or jsonb_typeof(p_schedule) <> 'array' then
    raise exception using errcode = '22023', message = 'invalid_schedule';
  end if;
  if jsonb_array_length(p_schedule) <> 7 then
    raise exception using errcode = '22023', message = 'invalid_schedule';
  end if;

  select count(*), count(distinct item ->> 'dayOfWeek')
    into schedule_days, distinct_schedule_days
  from jsonb_array_elements(p_schedule) as schedule_entries(item)
  where item ?& array['dayOfWeek', 'isWorking', 'startTime', 'endTime', 'breakStart', 'breakEnd']
    and (item ->> 'dayOfWeek') ~ '^[0-6]$'
    and jsonb_typeof(item -> 'isWorking') = 'boolean';

  if schedule_days <> 7 or distinct_schedule_days <> 7 then
    raise exception using errcode = '22023', message = 'invalid_schedule';
  end if;

  -- Validate time strings and ranges before writing any row.
  for schedule_item in select item from jsonb_array_elements(p_schedule) as schedule_entries(item)
  loop
    if (schedule_item ->> 'startTime') is null
      or (schedule_item ->> 'endTime') is null
      or (schedule_item ->> 'startTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or (schedule_item ->> 'endTime') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or ((schedule_item ->> 'breakStart') is not null and (schedule_item ->> 'breakStart') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
      or ((schedule_item ->> 'breakEnd') is not null and (schedule_item ->> 'breakEnd') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      raise exception using errcode = '22023', message = 'invalid_schedule';
    end if;

    if (schedule_item ->> 'isWorking')::boolean then
      if (schedule_item ->> 'endTime')::time <= (schedule_item ->> 'startTime')::time
        or ((schedule_item ->> 'breakStart') is null) <> ((schedule_item ->> 'breakEnd') is null)
        or ((schedule_item ->> 'breakStart') is not null and (
          (schedule_item ->> 'breakStart')::time < (schedule_item ->> 'startTime')::time
          or (schedule_item ->> 'breakEnd')::time > (schedule_item ->> 'endTime')::time
          or (schedule_item ->> 'breakEnd')::time <= (schedule_item ->> 'breakStart')::time
        )) then
        raise exception using errcode = '22023', message = 'invalid_schedule';
      end if;
    end if;
  end loop;

  if p_service is null or jsonb_typeof(p_service) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;
  if not (p_service ?& array['name', 'priceCop', 'durationMin']) then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;

  service_name := btrim(p_service ->> 'name');
  if service_name is null
    or char_length(service_name) not between 2 and 80
    or (p_service ->> 'priceCop') is null
    or (p_service ->> 'priceCop') !~ '^[0-9]{1,9}$'
    or (p_service ->> 'durationMin') is null
    or (p_service ->> 'durationMin') !~ '^[0-9]{1,3}$' then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;
  service_price := (p_service ->> 'priceCop')::integer;
  service_duration := (p_service ->> 'durationMin')::integer;
  if service_duration not between 5 and 480 then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;

  insert into public.businesses (name, slug, vertical, timezone)
  values (btrim(p_business_name), p_slug, p_vertical, 'America/Bogota')
  returning id, uuid into new_business_id, new_business_uuid;

  insert into public.professionals (business_id, user_id, display_name, session_target_min)
  values (
    new_business_id,
    actor_id,
    btrim(p_professional_name),
    p_session_target_min
  )
  returning id into professional_id;

  insert into public.working_hours (
    business_id, professional_id, day_of_week, is_working,
    start_time, end_time, break_start, break_end
  )
  select
    new_business_id,
    professional_id,
    (item ->> 'dayOfWeek')::smallint,
    (item ->> 'isWorking')::boolean,
    (item ->> 'startTime')::time,
    (item ->> 'endTime')::time,
    nullif(item ->> 'breakStart', '')::time,
    nullif(item ->> 'breakEnd', '')::time
  from jsonb_array_elements(p_schedule) as schedule_entries(item);

  insert into public.services (
    business_id, professional_id, name, price_cop, duration_min, sort_order
  ) values (new_business_id, professional_id, service_name, service_price, service_duration, 0);

  insert into public.payment_methods (business_id, code, label, is_active, sort_order)
  values
    (new_business_id, 'cash', 'Efectivo', true, 0),
    (new_business_id, 'nequi', 'Nequi', true, 1),
    (new_business_id, 'daviplata', 'Daviplata', true, 2),
    (new_business_id, 'bancolombia', 'Bancolombia', true, 3),
    (new_business_id, 'bre_b', 'Llave Bre-B', true, 4);

  insert into public.usage_events (business_id, professional_id, event_type, origin, metadata)
  values (new_business_id, professional_id, 'onboarding_completed', 'panel', jsonb_build_object('vertical', p_vertical));

  update public.businesses
  set is_onboarding_complete = true
  where id = new_business_id;

  return query select new_business_uuid, p_slug;
exception
  when unique_violation then
    get stacked diagnostics violated_constraint = constraint_name;
    if violated_constraint = 'professionals_user_id_key' then
      raise exception using errcode = 'P0001', message = 'onboarding_already_completed';
    elsif violated_constraint = 'businesses_slug_key' then
      raise exception using errcode = 'P0001', message = 'slug_unavailable';
    else
      raise;
    end if;
end;
$$;

revoke all on function public.complete_professional_onboarding(
  text, text, text, text, integer, jsonb, jsonb
) from public, anon;
grant execute on function public.complete_professional_onboarding(
  text, text, text, text, integer, jsonb, jsonb
) to authenticated;

-- Tighter path validation: the first filename character cannot be "." so "."
-- and ".." are rejected in SQL as defense in depth (mirrors core FileStorage).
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
    '^' || target_business_uuid::text || '/avatar/[A-Za-z0-9_-][A-Za-z0-9._-]*$'
  ) then
    raise exception using errcode = '22023', message = 'invalid_avatar_path';
  end if;
  if p_gallery_storage_paths is null or cardinality(p_gallery_storage_paths) > 8
    or exists (
      select 1 from unnest(p_gallery_storage_paths) as gallery_paths(path)
      where path !~ ('^' || target_business_uuid::text || '/gallery/[A-Za-z0-9_-][A-Za-z0-9._-]*$')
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

create or replace function public.save_professional_service(
  p_service_uuid uuid,
  p_name text,
  p_price_cop integer,
  p_duration_min integer,
  p_photo_storage_path text,
  p_is_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_business_uuid uuid;
  target_professional_id bigint;
  clean_name text := btrim(p_name);
  next_sort_order integer;
  saved_uuid uuid;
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

  if clean_name is null or char_length(clean_name) not between 2 and 80 then
    raise exception using errcode = '22023', message = 'invalid_service_name';
  end if;

  if p_price_cop is null or p_price_cop < 0 or p_price_cop > 100000000 then
    raise exception using errcode = '22023', message = 'invalid_service_price';
  end if;

  if p_duration_min is null or p_duration_min not between 5 and 480 then
    raise exception using errcode = '22023', message = 'invalid_service_duration';
  end if;

  if p_is_active is null then
    raise exception using errcode = '22023', message = 'invalid_service_status';
  end if;

  if p_photo_storage_path is not null and p_photo_storage_path !~ (
    '^' || target_business_uuid::text || '/services/[A-Za-z0-9_-][A-Za-z0-9._-]*$'
  ) then
    raise exception using errcode = '22023', message = 'invalid_service_photo_path';
  end if;

  if p_service_uuid is null then
    select coalesce(max(s.sort_order) + 1, 0)
      into next_sort_order
    from public.services s
    where s.business_id = target_business_id;

    insert into public.services (
      business_id,
      professional_id,
      name,
      price_cop,
      duration_min,
      photo_storage_path,
      is_active,
      sort_order
    )
    values (
      target_business_id,
      target_professional_id,
      clean_name,
      p_price_cop,
      p_duration_min,
      p_photo_storage_path,
      p_is_active,
      next_sort_order
    )
    returning uuid into saved_uuid;
  else
    update public.services
    set name = clean_name,
        price_cop = p_price_cop,
        duration_min = p_duration_min,
        photo_storage_path = p_photo_storage_path,
        is_active = p_is_active
    where business_id = target_business_id
      and professional_id = target_professional_id
      and uuid = p_service_uuid
    returning uuid into saved_uuid;

    if saved_uuid is null then
      raise exception using errcode = 'P0002', message = 'service_not_found';
    end if;
  end if;

  return saved_uuid;
end;
$$;

revoke all on function public.save_professional_service(uuid, text, integer, integer, text, boolean) from public, anon;
grant execute on function public.save_professional_service(uuid, text, integer, integer, text, boolean) to authenticated;

-- Shared per-IP rate limit for public GET probes. Route keys and limits are fixed
-- server-side; anon only supplies its hashed IP and the route name.
create or replace function public.consume_public_read_rate_limit(
  p_route text,
  p_client_ip_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_allowed boolean;
  v_retry_after_sec integer;
begin
  if p_route = 'slugs' then
    v_limit := 120;
  elsif p_route = 'live' then
    v_limit := 120;
  elsif p_route = 'availability' then
    v_limit := 60;
  else
    raise exception using errcode = '22023', message = 'invalid_rate_limit_route';
  end if;

  if p_client_ip_hash is null or p_client_ip_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('allowed', true, 'retry_after_sec', 0);
  end if;

  select r.allowed, r.retry_after_sec
    into v_allowed, v_retry_after_sec
  from public.consume_public_rate_limit(
    'read:' || p_route || ':' || p_client_ip_hash,
    v_limit,
    60,
    now()
  ) as r;

  return jsonb_build_object(
    'allowed', coalesce(v_allowed, true),
    'retry_after_sec', greatest(coalesce(v_retry_after_sec, 1), 1)
  );
end;
$$;

revoke all on function public.consume_public_read_rate_limit(text, text) from public, anon, authenticated;
grant execute on function public.consume_public_read_rate_limit(text, text) to anon;
