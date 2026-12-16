-- T-024: public queue join (`/{slug}/cola`), unified queue prediction for
-- today's booking conflicts and public live status, and day-scoped Realtime
-- broadcasts so every waiting customer refreshes when another turn advances.

-- 1. Exact queue busy-range projection aligned with `src/core/queue/queue-prediction.ts`.
--    Replaces `get_provisional_queue_busy_ranges` (DT-018-QUEUE-PROJECTION) with the
--    real engine: active session, estimated single-service moving average durations,
--    manual offsets, fixed appointments (business late tolerance), breaks and time_off.
create or replace function public.get_queue_busy_ranges(
  p_professional_id bigint,
  p_business_id bigint,
  p_timezone text,
  p_now timestamptz
)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_local_now timestamp;
  v_today date;
  v_dow smallint;
  v_session_started_at timestamptz;
  v_session_duration_min integer;
  v_session_historical_mean_min integer := null;
  v_session_end timestamptz := p_now;
  v_has_session boolean := false;
  v_default_duration_min integer := 30;
  v_is_working boolean := false;
  v_start_time time;
  v_end_time time;
  v_break_start time;
  v_break_end time;
  v_shift_start timestamptz;
  v_break_start_at timestamptz := null;
  v_break_end_at timestamptz := null;
  v_cursor timestamptz;
  v_slot_start timestamptz;
  v_block_start timestamptz;
  v_block_end timestamptz;
  v_offset_min integer;
  v_duration_min integer;
  v_entry record;
  v_service record;
  v_sample_count integer;
  v_sample_sum bigint;
  v_service_estimate integer;
  v_total_duration integer;
  v_exact_start timestamptz;
  v_late_tolerance_min integer := 10;
begin
  select coalesce(b.late_tolerance_min, 10)
    into v_late_tolerance_min
  from public.businesses b
  where b.id = p_business_id;

  v_local_now := p_now at time zone p_timezone;
  v_today := v_local_now::date;
  v_dow := extract(dow from v_local_now)::smallint;

  select
    s.started_at,
    least(greatest(coalesce((
      select sum(si.planned_duration_min * si.quantity)::integer
      from public.session_items si
      where si.session_id = s.id
    ), s.target_duration_min), 5), 9600),
    hm.historical_mean_min
    into v_session_started_at, v_session_duration_min, v_session_historical_mean_min
  from public.sessions s
  left join lateral (
    select case
      when count(sample.duration_sec) >= 3 then greatest(5, least(9600,
        floor((avg(sample.duration_sec) / 60.0) + 0.5)::integer
      ))
    end as historical_mean_min
    from (
      select se.duration_sec
      from public.sessions se
      join public.session_items sih on sih.session_id = se.id
      where se.professional_id = s.professional_id
        and se.ended_at is not null
        and se.duration_sec is not null
        and se.duration_sec > 0
        and sih.quantity = 1
        and (select count(*) from public.session_items x where x.session_id = se.id) = 1
        and (select count(*) from public.session_items a where a.session_id = s.id) = 1
        and sih.service_id = (
          select a.service_id
          from public.session_items a
          where a.session_id = s.id
            and a.quantity = 1
          order by a.id
          limit 1
        )
      order by se.ended_at desc
      limit 20
    ) sample
  ) hm on true
  where s.professional_id = p_professional_id
    and s.ended_at is null
  limit 1;

  if v_session_started_at is not null then
    v_has_session := true;
    v_session_end := greatest(
      p_now,
      v_session_started_at + make_interval(
        mins => greatest(v_session_duration_min, coalesce(v_session_historical_mean_min, 0))
      )
    );
  end if;

  select wh.is_working, wh.start_time, wh.end_time, wh.break_start, wh.break_end
    into v_is_working, v_start_time, v_end_time, v_break_start, v_break_end
  from public.working_hours wh
  where wh.professional_id = p_professional_id
    and wh.day_of_week = v_dow;

  if not coalesce(v_is_working, false) or v_start_time is null or v_end_time is null then
    return;
  end if;

  v_shift_start := (v_today + v_start_time) at time zone p_timezone;
  if v_break_start is not null and v_break_end is not null then
    v_break_start_at := (v_today + v_break_start) at time zone p_timezone;
    v_break_end_at := (v_today + v_break_end) at time zone p_timezone;
  end if;

  if v_has_session and v_session_end > p_now then
    starts_at := p_now;
    ends_at := v_session_end;
    return next;
  end if;

  select coalesce(min(sv.duration_min), 30)
    into v_default_duration_min
  from public.services sv
  where sv.business_id = p_business_id and sv.is_active;

  v_cursor := greatest(p_now, v_shift_start, v_session_end);

  for v_entry in
    select
      qe.id,
      qe.position,
      qe.manual_offset_min,
      least(greatest(coalesce((
        select sum(qes.duration_min_snapshot)::integer
        from public.queue_entry_services qes
        where qes.queue_entry_id = qe.id
      ), v_default_duration_min), 5), 9600) as fallback_duration_min,
      exists (
        select 1
        from public.queue_entry_services qes
        where qes.queue_entry_id = qe.id
      ) as has_services
    from public.queue_entries qe
    where qe.professional_id = p_professional_id
      and qe.queue_date = v_today
      and qe.status in ('esperando', 'llamado')
    order by qe.position asc, qe.id asc
  loop
    if not v_entry.has_services then
      v_duration_min := v_entry.fallback_duration_min;
    else
      v_total_duration := 0;
      for v_service in
        select qes.service_id, qes.duration_min_snapshot
        from public.queue_entry_services qes
        where qes.queue_entry_id = v_entry.id
        order by qes.id
      loop
        select count(*)::integer, coalesce(sum(sample.duration_sec), 0)::bigint
          into v_sample_count, v_sample_sum
        from (
          select se.duration_sec
          from public.sessions se
          join public.session_items si on si.session_id = se.id
          where se.professional_id = p_professional_id
            and se.ended_at is not null
            and se.duration_sec is not null
            and se.duration_sec > 0
            and si.service_id = v_service.service_id
            and si.quantity = 1
            and (select count(*) from public.session_items x where x.session_id = se.id) = 1
          order by se.ended_at desc
          limit 20
        ) sample;

        if v_sample_count >= 3 then
          v_service_estimate := greatest(5, least(9600,
            floor((v_sample_sum::numeric / v_sample_count / 60.0) + 0.5)::integer
          ));
        else
          v_service_estimate := greatest(5, least(9600, v_service.duration_min_snapshot));
        end if;
        v_total_duration := v_total_duration + v_service_estimate;
      end loop;
      v_duration_min := greatest(5, least(9600, v_total_duration));
    end if;

    v_slot_start := v_cursor;
    loop
      v_block_start := null;
      v_block_end := null;
      select fb.block_start, fb.block_end
        into v_block_start, v_block_end
      from (
        select v_break_start_at as block_start, v_break_end_at as block_end
        where v_break_start_at is not null and v_break_end_at is not null
        union all
        select t.starts_at, t.ends_at
        from public.time_off t
        where t.professional_id = p_professional_id
          and t.ends_at > v_slot_start
        union all
        select a.starts_at, a.ends_at
        from public.appointments a
        where a.professional_id = p_professional_id
          and a.status in ('programada', 'confirmada')
          and a.starts_at + make_interval(mins => v_late_tolerance_min) >= p_now
          and a.ends_at > v_slot_start
      ) as fb
      where fb.block_end > v_slot_start
        and fb.block_start < v_slot_start + make_interval(mins => v_duration_min)
      order by fb.block_start asc
      limit 1;

      exit when v_block_end is null;
      v_slot_start := v_block_end;
    end loop;

    v_offset_min := coalesce(v_entry.manual_offset_min, 0);
    v_exact_start := greatest(p_now, v_slot_start + make_interval(mins => v_offset_min));

    starts_at := v_exact_start;
    ends_at := v_exact_start + make_interval(mins => v_duration_min);
    return next;

    v_cursor := greatest(
      p_now,
      v_slot_start + make_interval(mins => v_duration_min + v_offset_min)
    );
  end loop;
end;
$$;

revoke all on function public.get_queue_busy_ranges(bigint, bigint, text, timestamptz)
  from public, anon, authenticated;

drop function if exists public.get_provisional_queue_busy_ranges(bigint, bigint, text, timestamptz);

-- 2. Public live status now exposes the non-PII prediction context; the route
--    computes `estimatedWaitMin` with the pure engine (DT-014-ESTIMATE).
create or replace function public.get_public_business_live_context(p_slug text)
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
  day_start_at timestamptz;
  day_end_at timestamptz;
  has_active_time_off boolean := false;
  is_open_now boolean := false;
  has_active_session boolean := false;
  waiting_count integer := 0;
  default_duration_min integer := 30;
  v_active_session jsonb := null;
  v_late_tolerance_min integer;
begin
  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    return null;
  end if;

  select b.id, b.timezone, p.id, b.late_tolerance_min
    into target_business_id, target_timezone, target_professional_id, v_late_tolerance_min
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
  day_start_at := (local_date::timestamp) at time zone target_timezone;
  day_end_at := ((local_date + 1)::timestamp) at time zone target_timezone;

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

  select jsonb_build_object(
    'started_at', s.started_at,
    'estimated_duration_min', least(greatest(coalesce((
      select sum(si.planned_duration_min * si.quantity)::integer
      from public.session_items si
      where si.session_id = s.id
    ), s.target_duration_min), 5), 9600),
    'historical_mean_min', hm.historical_mean_min
  )
    into v_active_session
  from public.sessions s
  left join lateral (
    select case
      when count(sample.duration_sec) >= 3 then greatest(5, least(9600,
        floor((avg(sample.duration_sec) / 60.0) + 0.5)::integer
      ))
    end as historical_mean_min
    from (
      select se.duration_sec
      from public.sessions se
      join public.session_items sih on sih.session_id = se.id
      where se.professional_id = s.professional_id
        and se.ended_at is not null
        and se.duration_sec is not null
        and se.duration_sec > 0
        and sih.quantity = 1
        and (select count(*) from public.session_items x where x.session_id = se.id) = 1
        and (select count(*) from public.session_items a where a.session_id = s.id) = 1
        and sih.service_id = (
          select a.service_id
          from public.session_items a
          where a.session_id = s.id
            and a.quantity = 1
          order by a.id
          limit 1
        )
      order by se.ended_at desc
      limit 20
    ) sample
  ) hm on true
  where s.professional_id = target_professional_id
    and s.ended_at is null
  limit 1;

  select coalesce(min(sv.duration_min), 30)
    into default_duration_min
  from public.services sv
  where sv.business_id = target_business_id and sv.is_active;

  select count(*)::integer
    into waiting_count
  from public.queue_entries qe
  where qe.professional_id = target_professional_id
    and qe.queue_date = local_date
    and qe.status in ('esperando', 'llamado');

  return jsonb_build_object(
    'works_today', day_is_working,
    'is_open_now', is_open_now,
    'has_active_session', has_active_session,
    'waiting_queue_count', waiting_count,
    'timezone', target_timezone,
    'business', jsonb_build_object(
      'late_tolerance_min', v_late_tolerance_min
    ),
    'working_hours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week', wh.day_of_week,
        'is_working', wh.is_working,
        'start_time', to_char(wh.start_time, 'HH24:MI'),
        'end_time', to_char(wh.end_time, 'HH24:MI'),
        'break_start', case when wh.break_start is null then null else to_char(wh.break_start, 'HH24:MI') end,
        'break_end', case when wh.break_end is null then null else to_char(wh.break_end, 'HH24:MI') end
      ) order by wh.day_of_week)
      from public.working_hours wh
      where wh.professional_id = target_professional_id
    ), '[]'::jsonb),
    'time_off', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', t.starts_at,
        'ends_at', t.ends_at
      ) order by t.starts_at)
      from public.time_off t
      where t.professional_id = target_professional_id
        and t.ends_at > day_start_at
        and t.starts_at < day_end_at
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', a.starts_at,
        'ends_at', a.ends_at,
        'status', a.status
      ) order by a.starts_at)
      from public.appointments a
      where a.professional_id = target_professional_id
        and a.ends_at > day_start_at
        and a.starts_at < day_end_at
    ), '[]'::jsonb),
    'active_session', v_active_session,
    'queue_entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', qe.position,
        'status', qe.status,
        'manual_offset_min', qe.manual_offset_min,
        'duration_min', least(greatest(coalesce((
          select sum(qes.duration_min_snapshot)::integer
          from public.queue_entry_services qes
          where qes.queue_entry_id = qe.id
        ), default_duration_min), 5), 9600),
        'services', coalesce((
          select jsonb_agg(jsonb_build_object(
            'service_uuid', sv.uuid,
            'duration_min', qes.duration_min_snapshot
          ) order by qes.id)
          from public.queue_entry_services qes
          join public.services sv on sv.id = qes.service_id
          where qes.queue_entry_id = qe.id
        ), '[]'::jsonb)
      ) order by qe.position asc, qe.id asc)
      from public.queue_entries qe
      where qe.professional_id = target_professional_id
        and qe.queue_date = local_date
        and qe.status in ('esperando', 'llamado')
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'service_uuid', h.service_uuid,
        'ended_at', h.ended_at,
        'duration_sec', h.duration_sec
      ) order by h.ended_at desc)
      from (
        select sv.uuid as service_uuid, s.ended_at, s.duration_sec,
               row_number() over (partition by sv.uuid order by s.ended_at desc) as rn
        from public.sessions s
        join public.session_items si on si.session_id = s.id
        join public.services sv on sv.id = si.service_id
        where s.professional_id = target_professional_id
          and s.ended_at is not null
          and s.duration_sec is not null
          and s.duration_sec > 0
          and si.quantity = 1
          and (select count(*) from public.session_items x where x.session_id = s.id) = 1
      ) h
      where h.rn <= 20
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_business_live_context(text) from public;
grant execute on function public.get_public_business_live_context(text) to anon, authenticated;
drop function if exists public.get_public_business_live_status(text);

-- 3. Booking context exposes the prediction inputs needed by the pure engine.
create or replace function public.get_public_booking_context(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business_id bigint;
  v_business_uuid uuid;
  v_slug text;
  v_timezone text;
  v_professional_id bigint;
  v_now timestamptz := now();
  v_local_today date;
  v_window_start timestamptz;
  v_horizon_end timestamptz;
  v_default_duration_min integer := 30;
  v_active_session jsonb := null;
  v_late_tolerance_min integer;
begin
  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    return null;
  end if;

  select b.id, b.uuid, b.slug, b.timezone, p.id, b.late_tolerance_min
    into v_business_id, v_business_uuid, v_slug, v_timezone, v_professional_id, v_late_tolerance_min
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;

  if v_business_id is null then
    return null;
  end if;

  v_local_today := (v_now at time zone v_timezone)::date;
  v_window_start := (v_local_today::timestamp) at time zone v_timezone;
  v_horizon_end := ((v_local_today + 15)::timestamp) at time zone v_timezone;

  select coalesce(min(sv.duration_min), 30)
    into v_default_duration_min
  from public.services sv
  where sv.business_id = v_business_id and sv.is_active;

  select jsonb_build_object(
    'started_at', s.started_at,
    'estimated_duration_min', least(greatest(coalesce((
      select sum(si.planned_duration_min * si.quantity)::integer
      from public.session_items si
      where si.session_id = s.id
    ), s.target_duration_min), 5), 9600),
    'historical_mean_min', hm.historical_mean_min
  )
    into v_active_session
  from public.sessions s
  left join lateral (
    select case
      when count(sample.duration_sec) >= 3 then greatest(5, least(9600,
        floor((avg(sample.duration_sec) / 60.0) + 0.5)::integer
      ))
    end as historical_mean_min
    from (
      select se.duration_sec
      from public.sessions se
      join public.session_items sih on sih.session_id = se.id
      where se.professional_id = s.professional_id
        and se.ended_at is not null
        and se.duration_sec is not null
        and se.duration_sec > 0
        and sih.quantity = 1
        and (select count(*) from public.session_items x where x.session_id = se.id) = 1
        and (select count(*) from public.session_items a where a.session_id = s.id) = 1
        and sih.service_id = (
          select a.service_id
          from public.session_items a
          where a.session_id = s.id
            and a.quantity = 1
          order by a.id
          limit 1
        )
      order by se.ended_at desc
      limit 20
    ) sample
  ) hm on true
  where s.professional_id = v_professional_id
    and s.ended_at is null
  limit 1;

  return jsonb_build_object(
    'business_uuid', v_business_uuid,
    'slug', v_slug,
    'timezone', v_timezone,
    'business', jsonb_build_object(
      'late_tolerance_min', v_late_tolerance_min
    ),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'uuid', s.uuid,
        'name', s.name,
        'price_cop', s.price_cop,
        'duration_min', s.duration_min,
        'sort_order', s.sort_order
      ) order by s.sort_order, s.id)
      from public.services s
      where s.business_id = v_business_id
        and s.professional_id = v_professional_id
        and s.is_active
    ), '[]'::jsonb),
    'working_hours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week', wh.day_of_week,
        'is_working', wh.is_working,
        'start_time', to_char(wh.start_time, 'HH24:MI'),
        'end_time', to_char(wh.end_time, 'HH24:MI'),
        'break_start', case when wh.break_start is null then null else to_char(wh.break_start, 'HH24:MI') end,
        'break_end', case when wh.break_end is null then null else to_char(wh.break_end, 'HH24:MI') end
      ) order by wh.day_of_week)
      from public.working_hours wh
      where wh.professional_id = v_professional_id
    ), '[]'::jsonb),
    'time_off', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', t.starts_at,
        'ends_at', t.ends_at
      ) order by t.starts_at)
      from public.time_off t
      where t.professional_id = v_professional_id
        and t.ends_at > v_window_start
        and t.starts_at < v_horizon_end
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', a.starts_at,
        'ends_at', a.ends_at,
        'status', a.status
      ) order by a.starts_at)
      from public.appointments a
      where a.professional_id = v_professional_id
        and a.status in ('programada', 'confirmada', 'en_curso')
        and a.ends_at > v_window_start
        and a.starts_at < v_horizon_end
    ), '[]'::jsonb),
    'active_session', v_active_session,
    'queue_entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', qe.position,
        'status', qe.status,
        'manual_offset_min', qe.manual_offset_min,
        'duration_min', least(greatest(coalesce((
          select sum(qes.duration_min_snapshot)::integer
          from public.queue_entry_services qes
          where qes.queue_entry_id = qe.id
        ), v_default_duration_min), 5), 9600),
        'services', coalesce((
          select jsonb_agg(jsonb_build_object(
            'service_uuid', sv.uuid,
            'duration_min', qes.duration_min_snapshot
          ) order by qes.id)
          from public.queue_entry_services qes
          join public.services sv on sv.id = qes.service_id
          where qes.queue_entry_id = qe.id
        ), '[]'::jsonb)
      ) order by qe.position asc, qe.id asc)
      from public.queue_entries qe
      where qe.professional_id = v_professional_id
        and qe.queue_date = v_local_today
        and qe.status in ('esperando', 'llamado')
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'service_uuid', h.service_uuid,
        'ended_at', h.ended_at,
        'duration_sec', h.duration_sec
      ) order by h.ended_at desc)
      from (
        select sv.uuid as service_uuid, s.ended_at, s.duration_sec,
               row_number() over (partition by sv.uuid order by s.ended_at desc) as rn
        from public.sessions s
        join public.session_items si on si.session_id = s.id
        join public.services sv on sv.id = si.service_id
        where s.professional_id = v_professional_id
          and s.ended_at is not null
          and s.duration_sec is not null
          and s.duration_sec > 0
          and si.quantity = 1
          and (select count(*) from public.session_items x where x.session_id = s.id) = 1
      ) h
      where h.rn <= 20
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_booking_context(text) from public;
grant execute on function public.get_public_booking_context(text) to anon, authenticated;

-- 4. Public queue join (SPEC §8.4, D-018): anon-only SECURITY DEFINER RPC with
--    SHA-256 rate limits, duplicate prevention, atomic position and no token leakage.
create or replace function public.create_public_queue_entry(
  p_slug text,
  p_service_uuid uuid,
  p_customer_name text,
  p_phone_e164 text,
  p_data_policy_accepted boolean,
  p_whatsapp_opt_in boolean default false,
  p_client_ip_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_raw_headers text;
  v_headers jsonb := null;
  v_gateway_ip text := null;
  v_gateway_hash text;
  v_phone_hash text;
  v_rl_allowed boolean;
  v_rl_retry_sec integer;
  v_clean_name text;
  v_business_id bigint;
  v_timezone text;
  v_professional_id bigint;
  v_service_id bigint;
  v_service_name text;
  v_service_price integer;
  v_service_duration integer;
  v_local_date date;
  v_local_time time;
  v_day_is_working boolean;
  v_wh_start_time time;
  v_wh_end_time time;
  v_customer_id bigint;
  v_existing_queue_id bigint;
  v_position integer;
  v_queue_id bigint;
  v_queue_uuid uuid;
  v_access_token text;
begin
  v_raw_headers := nullif(current_setting('request.headers', true), '');
  if v_raw_headers is not null then
    begin
      v_headers := v_raw_headers::jsonb;
    exception
      when others then
        v_headers := null;
    end;
  end if;

  if v_headers is not null then
    v_gateway_ip := coalesce(
      nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
      nullif(btrim(v_headers ->> 'x-real-ip'), ''),
      nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '')
    );
  end if;

  if v_gateway_ip is not null then
    v_gateway_hash := encode(
      extensions.digest(('gw:' || v_gateway_ip)::text, 'sha256'::text),
      'hex'
    );
    select rl.allowed, rl.retry_after_sec
      into v_rl_allowed, v_rl_retry_sec
    from public.consume_public_rate_limit('queue:gw:' || v_gateway_hash, 60, 600, v_now) as rl;

    if not v_rl_allowed then
      return jsonb_build_object(
        'ok', false,
        'code', 'rate_limited',
        'retry_after_sec', v_rl_retry_sec
      );
    end if;
  end if;

  if p_client_ip_hash is not null then
    if p_client_ip_hash !~ '^[0-9a-f]{64}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_input');
    end if;

    select rl.allowed, rl.retry_after_sec
      into v_rl_allowed, v_rl_retry_sec
    from public.consume_public_rate_limit('queue:ip:' || p_client_ip_hash, 15, 600, v_now) as rl;

    if not v_rl_allowed then
      return jsonb_build_object(
        'ok', false,
        'code', 'rate_limited',
        'retry_after_sec', v_rl_retry_sec
      );
    end if;
  end if;

  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_data_policy_accepted is not true then
    return jsonb_build_object('ok', false, 'code', 'data_policy_required');
  end if;

  if p_whatsapp_opt_in is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_clean_name := btrim(coalesce(p_customer_name, ''));
  if char_length(v_clean_name) not between 2 and 80 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_phone_e164 is null or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_service_uuid is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_phone_hash := encode(
    extensions.digest(('phone:' || p_phone_e164)::text, 'sha256'::text),
    'hex'
  );
  select rl.allowed, rl.retry_after_sec
    into v_rl_allowed, v_rl_retry_sec
  from public.consume_public_rate_limit('queue:phone:' || v_phone_hash, 8, 600, v_now) as rl;

  if not v_rl_allowed then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'retry_after_sec', v_rl_retry_sec
    );
  end if;

  select b.id, b.timezone, p.id
    into v_business_id, v_timezone, v_professional_id
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;

  if v_business_id is null then
    return jsonb_build_object('ok', false, 'code', 'business_not_found');
  end if;

  select s.id, s.name, s.price_cop, s.duration_min
    into v_service_id, v_service_name, v_service_price, v_service_duration
  from public.services s
  where s.business_id = v_business_id
    and s.professional_id = v_professional_id
    and s.uuid = p_service_uuid
    and s.is_active = true;

  if v_service_id is null then
    return jsonb_build_object('ok', false, 'code', 'service_not_available');
  end if;

  v_local_date := (v_now at time zone v_timezone)::date;
  v_local_time := (v_now at time zone v_timezone)::time;

  select wh.is_working, wh.start_time, wh.end_time
    into v_day_is_working, v_wh_start_time, v_wh_end_time
  from public.working_hours wh
  where wh.professional_id = v_professional_id
    and wh.day_of_week = extract(dow from (v_now at time zone v_timezone))::smallint;

  -- Breaks are intentionally not checked here: prediction handles them.
  if not coalesce(v_day_is_working, false)
    or v_wh_start_time is null
    or v_wh_end_time is null
    or v_local_time < v_wh_start_time
    or v_local_time >= v_wh_end_time then
    return jsonb_build_object('ok', false, 'code', 'business_closed');
  end if;

  if exists (
    select 1
    from public.time_off t
    where t.professional_id = v_professional_id
      and t.starts_at <= v_now
      and t.ends_at > v_now
  ) then
    return jsonb_build_object('ok', false, 'code', 'business_closed');
  end if;

  begin
    insert into public.customers (
      business_id,
      full_name,
      phone_e164,
      whatsapp_opt_in,
      whatsapp_opt_in_at,
      whatsapp_opted_out_at,
      data_policy_accepted_at
    )
    values (
      v_business_id,
      v_clean_name,
      p_phone_e164,
      p_whatsapp_opt_in,
      case when p_whatsapp_opt_in then v_now else null end,
      null,
      v_now
    )
    on conflict (business_id, phone_e164) do update
      set full_name = excluded.full_name,
          data_policy_accepted_at = v_now,
          whatsapp_opt_in = case
            when p_whatsapp_opt_in then true
            else public.customers.whatsapp_opt_in
          end,
          whatsapp_opt_in_at = case
            when p_whatsapp_opt_in then
              case
                when public.customers.whatsapp_opt_in and public.customers.whatsapp_opted_out_at is null
                  then coalesce(public.customers.whatsapp_opt_in_at, v_now)
                else v_now
              end
            else public.customers.whatsapp_opt_in_at
          end,
          whatsapp_opted_out_at = case
            when p_whatsapp_opt_in then null
            else public.customers.whatsapp_opted_out_at
          end
    returning id into v_customer_id;

    select qe.id
      into v_existing_queue_id
    from public.queue_entries qe
    where qe.professional_id = v_professional_id
      and qe.customer_id = v_customer_id
      and qe.queue_date = v_local_date
      and qe.status in ('esperando', 'llamado', 'en_curso')
    limit 1;

    if v_existing_queue_id is not null then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
    end if;

    perform pg_advisory_xact_lock(
      hashtextextended(
        'queue:' || v_professional_id::text || ':' || v_local_date::text,
        0
      )
    );

    select coalesce(max(qe.position), 0) + 1
      into v_position
    from public.queue_entries qe
    where qe.professional_id = v_professional_id
      and qe.queue_date = v_local_date;

    insert into public.queue_entries (
      business_id,
      professional_id,
      customer_id,
      queue_date,
      position,
      status,
      origin
    )
    values (
      v_business_id,
      v_professional_id,
      v_customer_id,
      v_local_date,
      v_position,
      'esperando',
      'public_web'
    )
    returning id, uuid, access_token
      into v_queue_id, v_queue_uuid, v_access_token;

    insert into public.queue_entry_services (
      queue_entry_id,
      service_id,
      service_name_snapshot,
      price_cop_snapshot,
      duration_min_snapshot
    )
    values (
      v_queue_id,
      v_service_id,
      v_service_name,
      v_service_price,
      v_service_duration
    );

    insert into public.usage_events (
      business_id,
      professional_id,
      event_type,
      origin,
      metadata
    )
    values (
      v_business_id,
      v_professional_id,
      'queue_joined',
      'public_web',
      jsonb_build_object(
        'queue_uuid', v_queue_uuid,
        'service_count', 1,
        'total_duration_min', v_service_duration,
        'position', v_position,
        'whatsapp_opt_in_requested', p_whatsapp_opt_in
      )
    );
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
  end;

  return jsonb_build_object(
    'ok', true,
    'queue_uuid', v_queue_uuid,
    'access_token', v_access_token,
    'position', v_position,
    'queue_date', v_local_date
  );
end;
$$;

revoke all on function public.create_public_queue_entry(
  text, uuid, text, text, boolean, boolean, text
) from public;

grant execute on function public.create_public_queue_entry(
  text, uuid, text, text, boolean, boolean, text
) to anon, authenticated;

-- 5. Token-scoped Realtime broadcast only: the day-wide topic had no consumer
--    and SPEC §6 requires subscriptions to stay scoped to the entry.
create or replace function public.notify_queue_entry_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.queue_entries%rowtype;
  v_payload jsonb;
begin
  if tg_op = 'DELETE' then
    v_entry := old;
  else
    v_entry := new;
  end if;

  v_payload := jsonb_build_object(
    'uuid', v_entry.uuid,
    'position', v_entry.position,
    'status', v_entry.status,
    'estimated_start_at', v_entry.estimated_start_at
  );

  perform realtime.send(
    v_payload,
    'queue_updated',
    'queue-entry:' || v_entry.uuid::text,
    false
  );

  return coalesce(new, old);
end;
$$;

revoke all on function public.notify_queue_entry_change() from public, anon, authenticated;

-- 6. Booking RPC now checks conflicts against the prediction-aligned queue projection.
create or replace function public.create_public_appointment(
  p_slug text,
  p_service_uuids uuid[],
  p_starts_at timestamptz,
  p_customer_name text,
  p_phone_e164 text,
  p_data_policy_accepted boolean,
  p_whatsapp_opt_in boolean default false,
  p_client_ip_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_raw_headers text;
  v_headers jsonb := null;
  v_gateway_ip text := null;
  v_gateway_hash text;
  v_phone_hash text;
  v_rl_allowed boolean;
  v_rl_retry_sec integer;
  v_clean_name text;
  v_distinct_service_count integer;
  v_business_id bigint;
  v_timezone text;
  v_professional_id bigint;
  v_matched_services integer;
  v_total_price_cop integer;
  v_total_duration_min integer;
  v_ends_at timestamptz;
  v_local_today date;
  v_horizon_end timestamptz;
  v_slot_local_start timestamp;
  v_slot_local_date date;
  v_slot_dow smallint;
  v_week_row_count integer;
  v_day_is_working boolean;
  v_day_start time;
  v_day_end time;
  v_day_break_start time;
  v_day_break_end time;
  v_shift_start timestamptz;
  v_shift_end timestamptz;
  v_break_start timestamptz;
  v_break_end timestamptz;
  v_customer_id bigint;
  v_active_future_count integer;
  v_appointment_id bigint;
  v_appointment_uuid uuid;
  v_access_token text;
begin
  v_raw_headers := nullif(current_setting('request.headers', true), '');
  if v_raw_headers is not null then
    begin
      v_headers := v_raw_headers::jsonb;
    exception
      when others then
        v_headers := null;
    end;
  end if;

  if v_headers is not null then
    v_gateway_ip := coalesce(
      nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
      nullif(btrim(v_headers ->> 'x-real-ip'), ''),
      nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '')
    );
  end if;

  if v_gateway_ip is not null then
    v_gateway_hash := encode(
      extensions.digest(('gw:' || v_gateway_ip)::text, 'sha256'::text),
      'hex'
    );
    select rl.allowed, rl.retry_after_sec
      into v_rl_allowed, v_rl_retry_sec
    from public.consume_public_rate_limit('booking:gw:' || v_gateway_hash, 60, 600, v_now) as rl;

    if not v_rl_allowed then
      return jsonb_build_object(
        'ok', false,
        'code', 'rate_limited',
        'retry_after_sec', v_rl_retry_sec
      );
    end if;
  end if;

  if p_client_ip_hash is not null then
    if p_client_ip_hash !~ '^[0-9a-f]{64}$' then
      return jsonb_build_object('ok', false, 'code', 'invalid_input');
    end if;

    select rl.allowed, rl.retry_after_sec
      into v_rl_allowed, v_rl_retry_sec
    from public.consume_public_rate_limit('booking:ip:' || p_client_ip_hash, 15, 600, v_now) as rl;

    if not v_rl_allowed then
      return jsonb_build_object(
        'ok', false,
        'code', 'rate_limited',
        'retry_after_sec', v_rl_retry_sec
      );
    end if;
  end if;

  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_data_policy_accepted is not true then
    return jsonb_build_object('ok', false, 'code', 'data_policy_required');
  end if;

  if p_whatsapp_opt_in is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_clean_name := btrim(coalesce(p_customer_name, ''));
  if char_length(v_clean_name) not between 2 and 80 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_phone_e164 is null or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_service_uuids is null
    or cardinality(p_service_uuids) not between 1 and 20
    or array_position(p_service_uuids, null) is not null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select count(distinct u)::integer
    into v_distinct_service_count
  from unnest(p_service_uuids) as u;

  if v_distinct_service_count <> cardinality(p_service_uuids) then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_starts_at is null or date_trunc('minute', p_starts_at) <> p_starts_at then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_phone_hash := encode(
    extensions.digest(('phone:' || p_phone_e164)::text, 'sha256'::text),
    'hex'
  );
  select rl.allowed, rl.retry_after_sec
    into v_rl_allowed, v_rl_retry_sec
  from public.consume_public_rate_limit('booking:phone:' || v_phone_hash, 8, 600, v_now) as rl;

  if not v_rl_allowed then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'retry_after_sec', v_rl_retry_sec
    );
  end if;

  select b.id, b.timezone, p.id
    into v_business_id, v_timezone, v_professional_id
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;

  if v_business_id is null then
    return jsonb_build_object('ok', false, 'code', 'business_not_found');
  end if;

  v_slot_local_start := p_starts_at at time zone v_timezone;
  if mod(extract(minute from v_slot_local_start)::integer, 5) <> 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  begin
    select
      count(*)::integer,
      coalesce(sum(locked.price_cop), 0)::integer,
      coalesce(sum(locked.duration_min), 0)::integer
      into v_matched_services, v_total_price_cop, v_total_duration_min
    from (
      select s.id, s.price_cop, s.duration_min
      from public.services s
      where s.business_id = v_business_id
        and s.professional_id = v_professional_id
        and s.is_active = true
        and s.uuid = any(p_service_uuids)
      order by s.id
      for share
    ) as locked;

    if v_matched_services <> cardinality(p_service_uuids) or v_total_duration_min <= 0 then
      raise exception using errcode = 'P0001', message = 'service_not_available';
    end if;

    v_ends_at := p_starts_at + make_interval(mins => v_total_duration_min);
    v_local_today := (v_now at time zone v_timezone)::date;
    v_horizon_end := ((v_local_today + 15)::timestamp) at time zone v_timezone;
    v_slot_local_date := v_slot_local_start::date;
    v_slot_dow := extract(dow from v_slot_local_start)::smallint;

    if p_starts_at < v_now + interval '30 minutes'
      or v_slot_local_date < v_local_today
      or v_slot_local_date > v_local_today + 14
      or v_ends_at > v_horizon_end then
      raise exception using errcode = 'P0001', message = 'slot_outside_window';
    end if;

    select count(*)::integer
      into v_week_row_count
    from public.working_hours wh
    where wh.professional_id = v_professional_id;

    if v_week_row_count <> 7 then
      raise exception using errcode = 'P0001', message = 'slot_unavailable';
    end if;

    select wh.is_working, wh.start_time, wh.end_time, wh.break_start, wh.break_end
      into v_day_is_working, v_day_start, v_day_end, v_day_break_start, v_day_break_end
    from public.working_hours wh
    where wh.professional_id = v_professional_id
      and wh.day_of_week = v_slot_dow;

    if not coalesce(v_day_is_working, false) or v_day_start is null or v_day_end is null then
      raise exception using errcode = 'P0001', message = 'slot_unavailable';
    end if;

    v_shift_start := (v_slot_local_date + v_day_start) at time zone v_timezone;
    v_shift_end := (v_slot_local_date + v_day_end) at time zone v_timezone;

    if p_starts_at < v_shift_start or v_ends_at > v_shift_end then
      raise exception using errcode = 'P0001', message = 'slot_unavailable';
    end if;

    if v_day_break_start is not null and v_day_break_end is not null then
      v_break_start := (v_slot_local_date + v_day_break_start) at time zone v_timezone;
      v_break_end := (v_slot_local_date + v_day_break_end) at time zone v_timezone;
      if tstzrange(p_starts_at, v_ends_at, '[)') && tstzrange(v_break_start, v_break_end, '[)') then
        raise exception using errcode = 'P0001', message = 'slot_unavailable';
      end if;
    end if;

    if exists (
      select 1
      from public.time_off t
      where t.professional_id = v_professional_id
        and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
    ) then
      raise exception using errcode = 'P0001', message = 'slot_unavailable';
    end if;

    -- Same advisory lock key as queue joins: serializes the busy-range check
    -- and the appointment insert against concurrent queue entries for that day.
    perform pg_advisory_xact_lock(
      hashtextextended(
        'queue:' || v_professional_id::text || ':' || v_slot_local_date::text,
        0
      )
    );

    if v_slot_local_date = v_local_today and exists (
      select 1
      from public.get_queue_busy_ranges(
        v_professional_id,
        v_business_id,
        v_timezone,
        v_now
      ) as qb
      where tstzrange(qb.starts_at, qb.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
    ) then
      raise exception using errcode = 'P0001', message = 'slot_unavailable';
    end if;

    insert into public.customers (
      business_id,
      full_name,
      phone_e164,
      whatsapp_opt_in,
      whatsapp_opt_in_at,
      whatsapp_opted_out_at,
      data_policy_accepted_at
    )
    values (
      v_business_id,
      v_clean_name,
      p_phone_e164,
      p_whatsapp_opt_in,
      case when p_whatsapp_opt_in then v_now else null end,
      null,
      v_now
    )
    on conflict (business_id, phone_e164) do update
      set full_name = excluded.full_name,
          data_policy_accepted_at = v_now,
          whatsapp_opt_in = case
            when p_whatsapp_opt_in then true
            else public.customers.whatsapp_opt_in
          end,
          whatsapp_opt_in_at = case
            when p_whatsapp_opt_in then
              case
                when public.customers.whatsapp_opt_in and public.customers.whatsapp_opted_out_at is null
                  then coalesce(public.customers.whatsapp_opt_in_at, v_now)
                else v_now
              end
            else public.customers.whatsapp_opt_in_at
          end,
          whatsapp_opted_out_at = case
            when p_whatsapp_opt_in then null
            else public.customers.whatsapp_opted_out_at
          end
    returning id into v_customer_id;

    select count(*)::integer
      into v_active_future_count
    from public.appointments a
    where a.business_id = v_business_id
      and a.customer_id = v_customer_id
      and a.status in ('programada', 'confirmada', 'en_curso')
      and a.starts_at > v_now;

    if v_active_future_count >= 3 then
      raise exception using errcode = 'P0001', message = 'customer_appointment_limit';
    end if;

    insert into public.appointments (
      business_id,
      professional_id,
      customer_id,
      starts_at,
      ends_at,
      total_price_cop,
      total_duration_min,
      status,
      origin
    )
    values (
      v_business_id,
      v_professional_id,
      v_customer_id,
      p_starts_at,
      v_ends_at,
      v_total_price_cop,
      v_total_duration_min,
      'programada',
      'public_web'
    )
    returning id, uuid, access_token
      into v_appointment_id, v_appointment_uuid, v_access_token;

    insert into public.appointment_services (
      appointment_id,
      service_id,
      service_name_snapshot,
      price_cop_snapshot,
      duration_min_snapshot
    )
    select
      v_appointment_id,
      s.id,
      s.name,
      s.price_cop,
      s.duration_min
    from unnest(p_service_uuids) with ordinality as req(service_uuid, ord)
    join public.services s
      on s.uuid = req.service_uuid
      and s.business_id = v_business_id
      and s.professional_id = v_professional_id
      and s.is_active = true
    order by req.ord;

    insert into public.usage_events (
      business_id,
      professional_id,
      event_type,
      origin,
      metadata
    )
    values (
      v_business_id,
      v_professional_id,
      'booking_created',
      'public_web',
      jsonb_build_object(
        'appointment_uuid', v_appointment_uuid,
        'service_count', cardinality(p_service_uuids),
        'total_duration_min', v_total_duration_min,
        'total_price_cop', v_total_price_cop,
        'whatsapp_opt_in_requested', p_whatsapp_opt_in
      )
    );
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'code', 'slot_taken');
    when raise_exception then
      if sqlerrm in (
        'service_not_available',
        'slot_outside_window',
        'slot_unavailable',
        'customer_appointment_limit'
      ) then
        return jsonb_build_object('ok', false, 'code', sqlerrm);
      end if;
      raise;
  end;

  return jsonb_build_object(
    'ok', true,
    'appointment_uuid', v_appointment_uuid,
    'access_token', v_access_token,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total_price_cop', v_total_price_cop,
    'total_duration_min', v_total_duration_min
  );
end;
$$;

revoke all on function public.create_public_appointment(
  text, uuid[], timestamptz, text, text, boolean, boolean, text
) from public;

grant execute on function public.create_public_appointment(
  text, uuid[], timestamptz, text, text, boolean, boolean, text
) to anon, authenticated;
