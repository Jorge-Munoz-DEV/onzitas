-- Atomic service catalog operations: create/update, instant active toggle, and reordering.
-- All public/client boundaries reference services exclusively by `uuid`, never sequential `id`.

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
    '^' || target_business_uuid::text || '/services/[A-Za-z0-9._-]+$'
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

create or replace function public.set_professional_service_active(
  p_service_uuid uuid,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_professional_id bigint;
  updated_count integer;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  if p_service_uuid is null or p_is_active is null then
    raise exception using errcode = '22023', message = 'invalid_service_status';
  end if;

  select b.id, p.id
    into target_business_id, target_professional_id
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = actor_id and b.is_onboarding_complete;

  if target_professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  update public.services
  set is_active = p_is_active
  where business_id = target_business_id
    and professional_id = target_professional_id
    and uuid = p_service_uuid;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception using errcode = 'P0002', message = 'service_not_found';
  end if;
end;
$$;

create or replace function public.reorder_professional_services(
  p_service_uuids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_professional_id bigint;
  total_services integer;
  input_count integer;
  distinct_input_count integer;
  matching_count integer;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select b.id, p.id
    into target_business_id, target_professional_id
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = actor_id and b.is_onboarding_complete;

  if target_professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_service_uuids is null or cardinality(p_service_uuids) = 0 then
    raise exception using errcode = '22023', message = 'invalid_service_order';
  end if;

  input_count := cardinality(p_service_uuids);

  select count(distinct item.service_uuid)
    into distinct_input_count
  from unnest(p_service_uuids) as item(service_uuid)
  where item.service_uuid is not null;

  select count(*)
    into total_services
  from public.services s
  where s.business_id = target_business_id
    and s.professional_id = target_professional_id;

  select count(*)
    into matching_count
  from public.services s
  join unnest(p_service_uuids) as item(service_uuid) on item.service_uuid = s.uuid
  where s.business_id = target_business_id
    and s.professional_id = target_professional_id;

  if input_count <> distinct_input_count
    or input_count <> total_services
    or matching_count <> total_services then
    raise exception using errcode = '22023', message = 'invalid_service_order';
  end if;

  update public.services s
  set sort_order = (ordered.ordinality - 1)::integer
  from unnest(p_service_uuids) with ordinality as ordered(service_uuid, ordinality)
  where s.business_id = target_business_id
    and s.professional_id = target_professional_id
    and s.uuid = ordered.service_uuid;
end;
$$;

revoke all on function public.save_professional_service(uuid, text, integer, integer, text, boolean) from public, anon;
revoke all on function public.set_professional_service_active(uuid, boolean) from public, anon;
revoke all on function public.reorder_professional_services(uuid[]) from public, anon;

grant execute on function public.save_professional_service(uuid, text, integer, integer, text, boolean) to authenticated;
grant execute on function public.set_professional_service_active(uuid, boolean) to authenticated;
grant execute on function public.reorder_professional_services(uuid[]) to authenticated;
