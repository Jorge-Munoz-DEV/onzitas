-- Public, zero-PII live availability and queue summary for /{slug} lightweight hydration (T-014).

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

revoke all on function public.get_public_business_live_status(text) from public;
grant execute on function public.get_public_business_live_status(text) to anon, authenticated;
