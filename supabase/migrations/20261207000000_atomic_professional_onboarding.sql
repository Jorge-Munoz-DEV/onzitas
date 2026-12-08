-- Single source of truth inside SQL for reserved public routes.
-- Keep aligned with RESERVED_BUSINESS_SLUGS in src/core/onboarding/slug.ts.
create or replace function public.is_reserved_business_slug(p_slug text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_slug = any (array[
      'login', 'onboarding', 'app', 'hoy', 'agenda', 'servicios', 'perfil',
      'api', 't', 'admin', 'privacy', 'terms', 'manifest-webmanifest',
      'reservar', 'cola', 'auth', 'callback', '_next', 'favicon-ico', 'icon',
      'apple-icon', 'opengraph-image', 'twitter-image', 'robots-txt',
      'sitemap-xml', 'sw-js'
    ]::text[]),
    false
  );
$$;

revoke all on function public.is_reserved_business_slug(text) from public;

-- Create a professional workspace as one authenticated, atomic operation.
-- Direct table policies remain tenant-scoped; initial creation is only allowed
-- through this narrowly scoped function.
create or replace function public.complete_professional_onboarding(
  p_business_name text,
  p_professional_name text,
  p_slug text,
  p_vertical text,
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
    case p_vertical when 'barber' then 45 else 45 end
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

revoke all on function public.complete_professional_onboarding(text, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.complete_professional_onboarding(text, text, text, text, jsonb, jsonb) to authenticated;
