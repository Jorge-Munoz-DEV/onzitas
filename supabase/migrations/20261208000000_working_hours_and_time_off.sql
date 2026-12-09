-- T-016: weekly schedule editing with break, punctual time-off blocks and
-- live "open now" awareness of those blocks.

-- 1. Stable public-facing identifier for time_off rows (sequential ids never leave the panel).
alter table public.time_off
  add column uuid uuid not null default gen_random_uuid();

alter table public.time_off
  add constraint time_off_uuid_key unique (uuid);

-- 2. Database-level guarantee against overlapping blocks for the same professional.
alter table public.time_off
  add constraint time_off_no_overlap
  exclude using gist (
    professional_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  );

-- 3. Table-level checks mirroring the RPC validation (SPEC §7).
alter table public.working_hours
  add constraint working_hours_time_range_check check (end_time > start_time),
  add constraint working_hours_break_range_check check (
    (break_start is null and break_end is null)
    or (
      break_start is not null and break_end is not null
      and break_start >= start_time and break_end <= end_time and break_end > break_start
    )
  );

-- 4. Atomic save of the seven weekly rows (Monday-first display is a UI concern).
create or replace function public.save_professional_working_hours(p_schedule jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_professional_id bigint;
  v_day jsonb;
  v_day_of_week integer;
  v_is_working boolean;
  v_start time;
  v_end time;
  v_break_start time;
  v_break_end time;
  day_count integer;
  distinct_days integer;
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

  if p_schedule is null
    or jsonb_typeof(p_schedule) <> 'array'
    or jsonb_array_length(p_schedule) <> 7 then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  for v_day in select value from jsonb_array_elements(p_schedule) as item(value) loop
    if jsonb_typeof(v_day) <> 'object' then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;

    if coalesce(v_day ->> 'dayOfWeek', '') !~ '^[0-6]$' then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
    v_day_of_week := (v_day ->> 'dayOfWeek')::integer;

    if jsonb_typeof(v_day -> 'isWorking') <> 'boolean' then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
    v_is_working := (v_day ->> 'isWorking')::boolean;

    if coalesce(v_day ->> 'startTime', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or coalesce(v_day ->> 'endTime', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
    v_start := (v_day ->> 'startTime')::time;
    v_end := (v_day ->> 'endTime')::time;

    if v_day -> 'breakStart' is null or jsonb_typeof(v_day -> 'breakStart') = 'null' then
      v_break_start := null;
    else
      if coalesce(v_day ->> 'breakStart', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception using errcode = '22023', message = 'invalid_working_hours';
      end if;
      v_break_start := (v_day ->> 'breakStart')::time;
    end if;

    if v_day -> 'breakEnd' is null or jsonb_typeof(v_day -> 'breakEnd') = 'null' then
      v_break_end := null;
    else
      if coalesce(v_day ->> 'breakEnd', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception using errcode = '22023', message = 'invalid_working_hours';
      end if;
      v_break_end := (v_day ->> 'breakEnd')::time;
    end if;

    if v_end <= v_start then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
    if (v_break_start is null) <> (v_break_end is null) then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
    if v_break_start is not null
      and (v_break_start < v_start or v_break_end > v_end or v_break_end <= v_break_start) then
      raise exception using errcode = '22023', message = 'invalid_working_hours';
    end if;
  end loop;

  select count(distinct (value ->> 'dayOfWeek')::integer), count(*)
    into distinct_days, day_count
  from jsonb_array_elements(p_schedule) as item(value);

  if day_count <> 7 or distinct_days <> 7 then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  for v_day in select value from jsonb_array_elements(p_schedule) as item(value) loop
    insert into public.working_hours (
      business_id,
      professional_id,
      day_of_week,
      is_working,
      start_time,
      end_time,
      break_start,
      break_end
    )
    values (
      target_business_id,
      target_professional_id,
      (v_day ->> 'dayOfWeek')::smallint,
      (v_day ->> 'isWorking')::boolean,
      (v_day ->> 'startTime')::time,
      (v_day ->> 'endTime')::time,
      case
        when v_day -> 'breakStart' is null or jsonb_typeof(v_day -> 'breakStart') = 'null' then null
        else (v_day ->> 'breakStart')::time
      end,
      case
        when v_day -> 'breakEnd' is null or jsonb_typeof(v_day -> 'breakEnd') = 'null' then null
        else (v_day ->> 'breakEnd')::time
      end
    )
    on conflict (professional_id, day_of_week) do update
      set is_working = excluded.is_working,
          start_time = excluded.start_time,
          end_time = excluded.end_time,
          break_start = excluded.break_start,
          break_end = excluded.break_end;
  end loop;
end;
$$;

-- 5. Punctual blocks: create and delete, always scoped to the authenticated professional.
create or replace function public.create_professional_time_off(
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_professional_id bigint;
  clean_reason text := nullif(btrim(p_reason), '');
  saved_uuid uuid;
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

  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception using errcode = '22023', message = 'invalid_time_off_range';
  end if;

  if clean_reason is not null and char_length(clean_reason) > 120 then
    raise exception using errcode = '22023', message = 'invalid_time_off_reason';
  end if;

  begin
    insert into public.time_off (business_id, professional_id, starts_at, ends_at, reason)
    values (target_business_id, target_professional_id, p_starts_at, p_ends_at, clean_reason)
    returning uuid into saved_uuid;
  exception
    when exclusion_violation then
      raise exception using errcode = '23P01', message = 'time_off_overlap';
  end;

  return saved_uuid;
end;
$$;

create or replace function public.delete_professional_time_off(p_uuid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  target_business_id bigint;
  target_professional_id bigint;
  deleted_count integer;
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

  delete from public.time_off
  where uuid = p_uuid
    and business_id = target_business_id
    and professional_id = target_professional_id;

  get diagnostics deleted_count = row_count;
  if deleted_count <> 1 then
    raise exception using errcode = 'P0002', message = 'time_off_not_found';
  end if;
end;
$$;

-- 6. Live status now treats an active time_off block as "closed" (DT-REV1-TIMEOFF-OPEN).
create or replace function public.get_public_business_live_status(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_business_id bigint;
  target_timezone text;
  target_professional_id bigint;
  local_now timestamp;
  local_date date;
  local_dow smallint;
  local_time time;
  day_is_working boolean := false;
  day_start time;
  day_end time;
  day_break_start time;
  day_break_end time;
  has_active_time_off boolean := false;
  is_open_now boolean := false;
  has_active_session boolean := false;
  waiting_count integer := 0;
  queued_duration_min integer := 0;
  default_duration_min integer := 30;
  estimated_wait_min integer := 0;
begin
  select b.id, b.timezone, p.id
    into target_business_id, target_timezone, target_professional_id
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;

  if target_business_id is null then
    return null;
  end if;

  local_now := now() at time zone target_timezone;
  local_date := local_now::date;
  local_dow := extract(dow from local_now)::smallint;
  local_time := local_now::time;

  select wh.is_working, wh.start_time, wh.end_time, wh.break_start, wh.break_end
    into day_is_working, day_start, day_end, day_break_start, day_break_end
  from public.working_hours wh
  where wh.professional_id = target_professional_id
    and wh.day_of_week = local_dow;

  select exists (
    select 1
    from public.time_off t
    where t.professional_id = target_professional_id
      and t.starts_at <= now()
      and t.ends_at > now()
  ) into has_active_time_off;

  day_is_working := coalesce(day_is_working, false);

  if day_is_working and day_start is not null and day_end is not null then
    is_open_now := (
      local_time >= day_start
      and local_time < day_end
      and not (
        day_break_start is not null
        and day_break_end is not null
        and local_time >= day_break_start
        and local_time < day_break_end
      )
      and not has_active_time_off
    );
  end if;

  select exists (
    select 1
    from public.sessions s
    where s.professional_id = target_professional_id
      and s.ended_at is null
  ) into has_active_session;

  select coalesce(min(sv.duration_min), 30)
    into default_duration_min
  from public.services sv
  where sv.business_id = target_business_id and sv.is_active;

  select
    count(*)::integer,
    coalesce(sum(coalesce(item_totals.total_min, default_duration_min)), 0)::integer
    into waiting_count, queued_duration_min
  from public.queue_entries qe
  left join lateral (
    select sum(qes.duration_min_snapshot)::integer as total_min
    from public.queue_entry_services qes
    where qes.queue_entry_id = qe.id
  ) as item_totals on true
  where qe.professional_id = target_professional_id
    and qe.queue_date = local_date
    and qe.status in ('esperando', 'llamado');

  estimated_wait_min := queued_duration_min + (case when has_active_session then 15 else 0 end);

  return jsonb_build_object(
    'works_today', day_is_working,
    'is_open_now', is_open_now,
    'has_active_session', has_active_session,
    'waiting_queue_count', waiting_count,
    'estimated_wait_min', estimated_wait_min
  );
end;
$$;

revoke all on function public.save_professional_working_hours(jsonb) from public, anon;
revoke all on function public.create_professional_time_off(timestamptz, timestamptz, text) from public, anon;
revoke all on function public.delete_professional_time_off(uuid) from public, anon;
revoke all on function public.get_public_business_live_status(text) from public;

grant execute on function public.save_professional_working_hours(jsonb) to authenticated;
grant execute on function public.create_professional_time_off(timestamptz, timestamptz, text) to authenticated;
grant execute on function public.delete_professional_time_off(uuid) to authenticated;
grant execute on function public.get_public_business_live_status(text) to anon, authenticated;
