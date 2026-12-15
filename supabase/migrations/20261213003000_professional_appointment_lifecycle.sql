-- T-021: Appointment status state machine enforcement, authenticated panel
-- controls (confirm, reschedule, cancel, and mark no_asistio), and Phase 2
-- closure audit hardening (A-1, M-2, M-3, B-1).

-- 1. Database-level lifecycle trigger on public.appointments so even direct
--    authenticated table updates cannot forge identity/origin/totals, alter
--    duration width, reschedule terminal or in-progress rows, or perform
--    illegal status transitions.
create or replace function public.enforce_appointment_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.uuid is distinct from old.uuid
    or new.access_token is distinct from old.access_token
    or new.business_id is distinct from old.business_id
    or new.professional_id is distinct from old.professional_id
    or new.customer_id is distinct from old.customer_id
    or new.origin is distinct from old.origin
    or new.total_price_cop is distinct from old.total_price_cop
    or new.total_duration_min is distinct from old.total_duration_min then
    raise exception using errcode = '23514', message = 'immutable_appointment_identity';
  end if;

  if new.ends_at <> new.starts_at + make_interval(mins => new.total_duration_min) then
    raise exception using errcode = '23514', message = 'invalid_appointment_duration_bounds';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'programada' and new.status in ('confirmada', 'en_curso', 'cancelada', 'no_asistio'))
      or (old.status = 'confirmada' and new.status in ('en_curso', 'cancelada', 'no_asistio'))
      or (old.status = 'en_curso' and new.status = 'completada')
    ) then
      raise exception using errcode = '23514', message = 'invalid_appointment_status_transition';
    end if;
  end if;

  if new.status = 'cancelada' then
    if new.cancelled_at is null or new.cancellation_source not in ('customer', 'professional') then
      raise exception using errcode = '23514', message = 'invalid_appointment_cancellation_metadata';
    end if;
  elsif new.cancelled_at is not null or new.cancellation_source is not null then
    raise exception using errcode = '23514', message = 'unexpected_appointment_cancellation_metadata';
  end if;

  if (new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at)
    and (old.status not in ('programada', 'confirmada') or new.status not in ('programada', 'confirmada')) then
    raise exception using errcode = '23514', message = 'cannot_reschedule_non_active_appointment';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_appointment_lifecycle() from public, anon, authenticated;

drop trigger if exists enforce_appointment_lifecycle on public.appointments;
create trigger enforce_appointment_lifecycle
  before update on public.appointments
  for each row execute function public.enforce_appointment_lifecycle();

-- 2. Authenticated panel status transitions: confirmada, cancelada, no_asistio.
--    (`en_curso` and `completada` belong exclusively to atomic session RPCs in Phase 4.)
create or replace function public.transition_professional_appointment_status(
  p_appointment_uuid uuid,
  p_target_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  v_now timestamptz := now();
  v_business_id bigint;
  v_professional_id bigint;
  v_appointment public.appointments%rowtype;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select b.id, p.id
    into v_business_id, v_professional_id
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = actor_id
    and p.is_active
    and b.is_onboarding_complete;

  if v_professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_appointment_uuid is null or p_target_status is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  if p_target_status not in ('confirmada', 'cancelada', 'no_asistio') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  select a.*
    into v_appointment
  from public.appointments a
  where a.uuid = p_appointment_uuid
    and a.business_id = v_business_id
    and a.professional_id = v_professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_target_status = 'confirmada' then
    if v_appointment.status <> 'programada' then
      return jsonb_build_object('ok', false, 'code', 'invalid_transition');
    end if;

    update public.appointments
    set status = 'confirmada'
    where id = v_appointment.id;

  elsif p_target_status = 'cancelada' then
    if v_appointment.status not in ('programada', 'confirmada') then
      return jsonb_build_object('ok', false, 'code', 'invalid_transition');
    end if;

    update public.appointments
    set status = 'cancelada',
        cancelled_at = v_now,
        cancellation_source = 'professional'
    where id = v_appointment.id;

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
      'appointment_cancelled',
      'panel',
      jsonb_build_object(
        'appointment_uuid', v_appointment.uuid,
        'previous_status', v_appointment.status,
        'cancellation_source', 'professional'
      )
    );

  elsif p_target_status = 'no_asistio' then
    if v_appointment.status not in ('programada', 'confirmada') then
      return jsonb_build_object('ok', false, 'code', 'invalid_transition');
    end if;

    if v_appointment.starts_at > v_now then
      return jsonb_build_object('ok', false, 'code', 'no_show_before_start');
    end if;

    update public.appointments
    set status = 'no_asistio'
    where id = v_appointment.id;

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
      'appointment_no_show',
      'panel',
      jsonb_build_object(
        'appointment_uuid', v_appointment.uuid,
        'previous_status', v_appointment.status
      )
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'appointment_uuid', v_appointment.uuid,
    'previous_status', v_appointment.status,
    'status', p_target_status
  );
end;
$$;

revoke all on function public.transition_professional_appointment_status(
  uuid, text
) from public, anon;

grant execute on function public.transition_professional_appointment_status(
  uuid, text
) to authenticated;

-- 3. Authenticated appointment rescheduling in the business time zone.
create or replace function public.reschedule_professional_appointment(
  p_appointment_uuid uuid,
  p_starts_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := (select auth.uid());
  v_now timestamptz := now();
  v_business_id bigint;
  v_timezone text;
  v_professional_id bigint;
  v_appointment public.appointments%rowtype;
  v_ends_at timestamptz;
  v_local_today date;
  v_slot_local_start timestamp;
  v_slot_local_date date;
  v_slot_dow smallint;
  v_day_is_working boolean;
  v_day_start time;
  v_day_end time;
  v_day_break_start time;
  v_day_break_end time;
  v_shift_start timestamptz;
  v_shift_end timestamptz;
  v_break_start timestamptz;
  v_break_end timestamptz;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select b.id, b.timezone, p.id
    into v_business_id, v_timezone, v_professional_id
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = actor_id
    and p.is_active
    and b.is_onboarding_complete;

  if v_professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_appointment_uuid is null
    or p_starts_at is null
    or date_trunc('minute', p_starts_at) <> p_starts_at then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  v_slot_local_start := p_starts_at at time zone v_timezone;
  if mod(extract(minute from v_slot_local_start)::integer, 5) <> 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  begin
    select a.*
      into v_appointment
    from public.appointments a
    where a.uuid = p_appointment_uuid
      and a.business_id = v_business_id
      and a.professional_id = v_professional_id
    for update;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'not_found');
    end if;

    if v_appointment.status not in ('programada', 'confirmada') then
      return jsonb_build_object('ok', false, 'code', 'invalid_transition');
    end if;

    if p_starts_at < date_trunc('minute', v_now) then
      return jsonb_build_object('ok', false, 'code', 'slot_in_past');
    end if;

    v_local_today := (v_now at time zone v_timezone)::date;
    v_slot_local_date := v_slot_local_start::date;
    v_slot_dow := extract(dow from v_slot_local_start)::smallint;

    if v_slot_local_date < v_local_today or v_slot_local_date > v_local_today + 90 then
      return jsonb_build_object('ok', false, 'code', 'outside_working_hours');
    end if;

    v_ends_at := p_starts_at + make_interval(mins => v_appointment.total_duration_min);

    select wh.is_working, wh.start_time, wh.end_time, wh.break_start, wh.break_end
      into v_day_is_working, v_day_start, v_day_end, v_day_break_start, v_day_break_end
    from public.working_hours wh
    where wh.professional_id = v_professional_id
      and wh.day_of_week = v_slot_dow;

    if not coalesce(v_day_is_working, false) or v_day_start is null or v_day_end is null then
      raise exception using errcode = 'P0001', message = 'outside_working_hours';
    end if;

    v_shift_start := (v_slot_local_date + v_day_start) at time zone v_timezone;
    v_shift_end := (v_slot_local_date + v_day_end) at time zone v_timezone;

    if p_starts_at < v_shift_start or v_ends_at > v_shift_end then
      raise exception using errcode = 'P0001', message = 'outside_working_hours';
    end if;

    if v_day_break_start is not null and v_day_break_end is not null then
      v_break_start := (v_slot_local_date + v_day_break_start) at time zone v_timezone;
      v_break_end := (v_slot_local_date + v_day_break_end) at time zone v_timezone;
      if tstzrange(p_starts_at, v_ends_at, '[)') && tstzrange(v_break_start, v_break_end, '[)') then
        raise exception using errcode = 'P0001', message = 'break_conflict';
      end if;
    end if;

    if exists (
      select 1
      from public.time_off t
      where t.professional_id = v_professional_id
        and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(p_starts_at, v_ends_at, '[)')
    ) then
      raise exception using errcode = 'P0001', message = 'time_off_conflict';
    end if;

    if p_starts_at is distinct from v_appointment.starts_at
      or v_ends_at is distinct from v_appointment.ends_at then
      update public.appointments
      set starts_at = p_starts_at,
          ends_at = v_ends_at
      where id = v_appointment.id;
    end if;
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'code', 'slot_taken');
    when raise_exception then
      if sqlerrm in (
        'outside_working_hours',
        'break_conflict',
        'time_off_conflict'
      ) then
        return jsonb_build_object('ok', false, 'code', sqlerrm);
      end if;
      raise;
  end;

  return jsonb_build_object(
    'ok', true,
    'appointment_uuid', v_appointment.uuid,
    'status', v_appointment.status,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at
  );
end;
$$;

revoke all on function public.reschedule_professional_appointment(
  uuid, timestamptz
) from public, anon;

grant execute on function public.reschedule_professional_appointment(
  uuid, timestamptz
) to authenticated;

-- 4. Phase 2 audit hardening A-1: bound summed multi-service durations in
--    `get_public_booking_context` to `[5, 9600]` so multi-item sessions/queue
--    entries exceeding 480 min never fail schema parsing with HTTP 500.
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
begin
  if p_slug is null
    or char_length(p_slug) not between 3 and 40
    or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or public.is_reserved_business_slug(p_slug) then
    return null;
  end if;

  select b.id, b.uuid, b.slug, b.timezone, p.id
    into v_business_id, v_business_uuid, v_slug, v_timezone, v_professional_id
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
    'planned_duration_min', least(greatest(coalesce((
      select sum(si.planned_duration_min * si.quantity)::integer
      from public.session_items si
      where si.session_id = s.id
    ), s.target_duration_min), 5), 9600)
  )
    into v_active_session
  from public.sessions s
  where s.professional_id = v_professional_id
    and s.ended_at is null
  limit 1;

  return jsonb_build_object(
    'business_uuid', v_business_uuid,
    'slug', v_slug,
    'timezone', v_timezone,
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
        'ends_at', a.ends_at
      ) order by a.starts_at)
      from public.appointments a
      where a.professional_id = v_professional_id
        and a.status in ('programada', 'confirmada', 'en_curso')
        and a.ends_at > v_window_start
        and a.starts_at < v_horizon_end
    ), '[]'::jsonb),
    'active_session', v_active_session,
    'waiting_queue_durations_min', coalesce((
      select jsonb_agg(
        least(greatest(coalesce((
          select sum(qes.duration_min_snapshot)::integer
          from public.queue_entry_services qes
          where qes.queue_entry_id = qe.id
        ), v_default_duration_min), 5), 9600)
        order by qe.position asc, qe.id asc
      )
      from public.queue_entries qe
      where qe.professional_id = v_professional_id
        and qe.queue_date = v_local_today
        and qe.status in ('esperando', 'llamado')
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_booking_context(text) from public;
grant execute on function public.get_public_booking_context(text) to anon, authenticated;

-- 5. Phase 2 audit hardening M-2: preserve existing `customers.whatsapp_opt_in = true`
--    on repeat public bookings when the optional checkbox is left unchecked (opt-out
--    occurs exclusively via `BAJA`, SPEC §11.5), while logging `whatsapp_opt_in_requested`
--    in `usage_events.metadata`.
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

    if v_slot_local_date = v_local_today and exists (
      select 1
      from public.get_provisional_queue_busy_ranges(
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
