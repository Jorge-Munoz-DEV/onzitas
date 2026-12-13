-- T-020: Authenticated professional manual appointment booking from the Agenda panel.
-- Enforces tenant isolation via auth.uid(), preserves existing customer privacy/WhatsApp
-- consent flags (never fabricating consent on manual entry), validates shift/break/time_off
-- boundaries, and delegates slot contention to the btree_gist EXCLUDE constraint (23P01).

create or replace function public.create_manual_appointment(
  p_service_uuids uuid[],
  p_starts_at timestamptz,
  p_customer_name text,
  p_phone_e164 text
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
  v_clean_name text;
  v_distinct_service_count integer;
  v_matched_services integer;
  v_total_price_cop integer;
  v_total_duration_min integer;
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
  v_customer_id bigint;
  v_appointment_id bigint;
  v_appointment_uuid uuid;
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

  v_slot_local_start := p_starts_at at time zone v_timezone;
  if mod(extract(minute from v_slot_local_start)::integer, 5) <> 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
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

    insert into public.customers (
      business_id,
      full_name,
      phone_e164,
      whatsapp_opt_in
    )
    values (
      v_business_id,
      v_clean_name,
      p_phone_e164,
      false
    )
    on conflict (business_id, phone_e164) do update
      set full_name = excluded.full_name
    returning id into v_customer_id;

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
      'manual'
    )
    returning id, uuid
      into v_appointment_id, v_appointment_uuid;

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
      'manual',
      jsonb_build_object(
        'appointment_uuid', v_appointment_uuid,
        'service_count', cardinality(p_service_uuids),
        'total_duration_min', v_total_duration_min,
        'total_price_cop', v_total_price_cop
      )
    );
  exception
    when exclusion_violation then
      return jsonb_build_object('ok', false, 'code', 'slot_taken');
    when raise_exception then
      if sqlerrm in (
        'service_not_available',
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
    'appointment_uuid', v_appointment_uuid,
    'starts_at', p_starts_at,
    'ends_at', v_ends_at,
    'total_price_cop', v_total_price_cop,
    'total_duration_min', v_total_duration_min
  );
end;
$$;

revoke all on function public.create_manual_appointment(
  uuid[], timestamptz, text, text
) from public, anon;

grant execute on function public.create_manual_appointment(
  uuid[], timestamptz, text, text
) to authenticated;
