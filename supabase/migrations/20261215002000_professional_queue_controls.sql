-- T-025/T-026/T-027: authenticated queue controls for the professional panel.
-- Every RPC resolves the tenant from auth.uid() (never from client input), is
-- SECURITY DEFINER with an empty search_path and is not executable by anon.

-- Shared tenant resolver (internal helper, not exposed to API roles).
create or replace function public.current_professional_scope()
returns table (business_id bigint, professional_id bigint, timezone text, late_tolerance_min integer)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, p.id, b.timezone, b.late_tolerance_min
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.user_id = (select auth.uid())
    and p.is_active
    and b.is_onboarding_complete
  limit 1;
$$;

revoke all on function public.current_professional_scope() from public, anon, authenticated;

-- 1. T-025: in-person queue entry (2 fields + main service). Never fabricates
--    consent (D-020): new customers keep whatsapp_opt_in=false and no policy date.
create or replace function public.create_manual_queue_entry(
  p_service_uuid uuid,
  p_customer_name text,
  p_phone_e164 text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_scope record;
  v_clean_name text;
  v_service_id bigint;
  v_service_name text;
  v_service_price integer;
  v_service_duration integer;
  v_local_date date;
  v_customer_id bigint;
  v_position integer;
  v_queue_id bigint;
  v_queue_uuid uuid;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  v_clean_name := btrim(coalesce(p_customer_name, ''));
  if p_service_uuid is null
    or char_length(v_clean_name) not between 2 and 80
    or p_phone_e164 is null
    or p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select s.id, s.name, s.price_cop, s.duration_min
    into v_service_id, v_service_name, v_service_price, v_service_duration
  from public.services s
  where s.uuid = p_service_uuid
    and s.business_id = v_scope.business_id
    and s.professional_id = v_scope.professional_id
    and s.is_active;

  if v_service_id is null then
    return jsonb_build_object('ok', false, 'code', 'service_not_available');
  end if;

  v_local_date := (v_now at time zone v_scope.timezone)::date;

  begin
    perform pg_advisory_xact_lock(
      hashtextextended('queue:' || v_scope.professional_id::text || ':' || v_local_date::text, 0)
    );

    if exists (
      select 1
      from public.queue_entries qe
      join public.customers c on c.id = qe.customer_id
      where qe.professional_id = v_scope.professional_id
        and c.business_id = v_scope.business_id
        and c.phone_e164 = p_phone_e164
        and qe.queue_date = v_local_date
        and qe.status in ('esperando', 'llamado', 'en_curso')
    ) then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
    end if;

    insert into public.customers (business_id, full_name, phone_e164)
    values (v_scope.business_id, v_clean_name, p_phone_e164)
    on conflict (business_id, phone_e164) do update
      set full_name = excluded.full_name
    returning id into v_customer_id;

    select coalesce(max(qe.position), 0) + 1 into v_position
    from public.queue_entries qe
    where qe.professional_id = v_scope.professional_id
      and qe.queue_date = v_local_date;

    insert into public.queue_entries (
      business_id, professional_id, customer_id, queue_date, position, status, origin
    )
    values (
      v_scope.business_id, v_scope.professional_id, v_customer_id, v_local_date,
      v_position, 'esperando', 'manual'
    )
    returning id, uuid into v_queue_id, v_queue_uuid;

    insert into public.queue_entry_services (
      queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
    )
    values (v_queue_id, v_service_id, v_service_name, v_service_price, v_service_duration);

    insert into public.usage_events (business_id, professional_id, event_type, origin, metadata)
    values (
      v_scope.business_id, v_scope.professional_id, 'queue_joined', 'manual',
      jsonb_build_object(
        'queue_uuid', v_queue_uuid,
        'service_count', 1,
        'total_duration_min', v_service_duration,
        'position', v_position
      )
    );
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
  end;

  return jsonb_build_object('ok', true, 'queue_uuid', v_queue_uuid, 'position', v_position);
end;
$$;

revoke all on function public.create_manual_queue_entry(uuid, text, text) from public, anon;
grant execute on function public.create_manual_queue_entry(uuid, text, text) to authenticated;

-- 2. T-027: +/- offset on a turn. The delta is bounded and the stored value is
--    clamped to +-600 min (same bound as the pure engine).
create or replace function public.adjust_queue_entry_offset(
  p_queue_uuid uuid,
  p_delta_min integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scope record;
  v_entry public.queue_entries%rowtype;
  v_new_offset integer;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_queue_uuid is null or p_delta_min is null or p_delta_min not between -60 and 60 or p_delta_min = 0 or p_delta_min % 5 <> 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select qe.* into v_entry
  from public.queue_entries qe
  where qe.uuid = p_queue_uuid
    and qe.business_id = v_scope.business_id
    and qe.professional_id = v_scope.professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_entry.status not in ('esperando', 'llamado') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  v_new_offset := greatest(-600, least(600, v_entry.manual_offset_min + p_delta_min));

  update public.queue_entries set manual_offset_min = v_new_offset where id = v_entry.id;

  return jsonb_build_object('ok', true, 'queue_uuid', v_entry.uuid, 'manual_offset_min', v_new_offset);
end;
$$;

revoke all on function public.adjust_queue_entry_offset(uuid, integer) from public, anon;
grant execute on function public.adjust_queue_entry_offset(uuid, integer) to authenticated;

-- 3. T-026: call a waiting turn or mark it absent.
create or replace function public.set_queue_entry_status(
  p_queue_uuid uuid,
  p_target_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scope record;
  v_entry public.queue_entries%rowtype;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_queue_uuid is null or p_target_status not in ('llamado', 'ausente') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select qe.* into v_entry
  from public.queue_entries qe
  where qe.uuid = p_queue_uuid
    and qe.business_id = v_scope.business_id
    and qe.professional_id = v_scope.professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_target_status = 'llamado' and v_entry.status <> 'esperando' then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;
  if p_target_status = 'ausente' and v_entry.status not in ('esperando', 'llamado') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  update public.queue_entries
  set status = p_target_status,
      called_at = case when p_target_status = 'llamado' then now() else called_at end
  where id = v_entry.id;

  return jsonb_build_object('ok', true, 'queue_uuid', v_entry.uuid, 'status', p_target_status);
end;
$$;

revoke all on function public.set_queue_entry_status(uuid, text) from public, anon;
grant execute on function public.set_queue_entry_status(uuid, text) to authenticated;

-- 4. T-026: late appointment resolution (wait / move to queue / no-show).
--    Only valid once `starts_at + late_tolerance_min` has passed.
create or replace function public.resolve_late_appointment(
  p_appointment_uuid uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_scope record;
  v_appointment public.appointments%rowtype;
  v_local_date date;
  v_new_start timestamptz;
  v_result jsonb;
  v_position integer;
  v_queue_id bigint;
  v_queue_uuid uuid;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_appointment_uuid is null or p_action not in ('wait', 'move_to_queue', 'no_show') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select a.* into v_appointment
  from public.appointments a
  where a.uuid = p_appointment_uuid
    and a.business_id = v_scope.business_id
    and a.professional_id = v_scope.professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_appointment.status not in ('programada', 'confirmada') then
    return jsonb_build_object('ok', false, 'code', 'invalid_transition');
  end if;

  if v_appointment.starts_at + make_interval(mins => v_scope.late_tolerance_min) >= v_now then
    return jsonb_build_object('ok', false, 'code', 'not_late');
  end if;

  if p_action = 'no_show' then
    return public.transition_professional_appointment_status(p_appointment_uuid, 'no_asistio');
  end if;

  if p_action = 'wait' then
    -- Next 5-minute mark at or after now, never before the original start + tolerance.
    v_new_start := greatest(
      v_appointment.starts_at + make_interval(mins => v_scope.late_tolerance_min),
      to_timestamp(ceil(extract(epoch from v_now) / 300.0) * 300)
    );
    v_result := public.reschedule_professional_appointment(p_appointment_uuid, v_new_start);
    return v_result;
  end if;

  -- move_to_queue: cancel the appointment and keep the customer in today's queue.
  v_local_date := (v_now at time zone v_scope.timezone)::date;

  begin
    perform pg_advisory_xact_lock(
      hashtextextended('queue:' || v_scope.professional_id::text || ':' || v_local_date::text, 0)
    );

    if exists (
      select 1 from public.queue_entries qe
      where qe.professional_id = v_scope.professional_id
        and qe.customer_id = v_appointment.customer_id
        and qe.queue_date = v_local_date
        and qe.status in ('esperando', 'llamado', 'en_curso')
    ) then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
    end if;

    update public.appointments
    set status = 'cancelada', cancelled_at = v_now, cancellation_source = 'professional'
    where id = v_appointment.id;

    select coalesce(max(qe.position), 0) + 1 into v_position
    from public.queue_entries qe
    where qe.professional_id = v_scope.professional_id
      and qe.queue_date = v_local_date;

    insert into public.queue_entries (
      business_id, professional_id, customer_id, queue_date, position, status, origin
    )
    values (
      v_scope.business_id, v_scope.professional_id, v_appointment.customer_id,
      v_local_date, v_position, 'esperando', 'manual'
    )
    returning id, uuid into v_queue_id, v_queue_uuid;

    insert into public.queue_entry_services (
      queue_entry_id, service_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot
    )
    select v_queue_id, aps.service_id, aps.service_name_snapshot, aps.price_cop_snapshot, aps.duration_min_snapshot
    from public.appointment_services aps
    where aps.appointment_id = v_appointment.id
    order by aps.id;

    insert into public.usage_events (business_id, professional_id, event_type, origin, metadata)
    values
      (
        v_scope.business_id, v_scope.professional_id, 'appointment_cancelled', 'panel',
        jsonb_build_object(
          'appointment_uuid', v_appointment.uuid,
          'previous_status', v_appointment.status,
          'cancellation_source', 'professional',
          'reason', 'moved_to_queue'
        )
      ),
      (
        v_scope.business_id, v_scope.professional_id, 'queue_joined', 'manual',
        jsonb_build_object(
          'queue_uuid', v_queue_uuid,
          'from_appointment_uuid', v_appointment.uuid,
          'position', v_position
        )
      );
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
  end;

  return jsonb_build_object('ok', true, 'queue_uuid', v_queue_uuid, 'position', v_position);
end;
$$;

revoke all on function public.resolve_late_appointment(uuid, text) from public, anon;
grant execute on function public.resolve_late_appointment(uuid, text) to authenticated;

-- 5. Per-service completed-session history for the panel prediction. Scoped to
--    the authenticated professional; only single-item sessions with
--    quantity = 1 count as samples of that service.
create or replace function public.get_professional_service_history()
returns table (service_id bigint, ended_at timestamptz, duration_sec integer)
language sql
stable
security definer
set search_path = ''
as $$
  with scope as (
    select sc.professional_id
    from public.current_professional_scope() as sc
  ),
  ranked as (
    select
      si.service_id,
      se.ended_at,
      se.duration_sec,
      row_number() over (
        partition by si.service_id
        order by se.ended_at desc, se.id desc
      ) as rn
    from scope sc
    join public.sessions se
      on se.professional_id = sc.professional_id
      and se.ended_at is not null
      and se.duration_sec is not null
      and se.duration_sec > 0
    join public.session_items si
      on si.session_id = se.id
      and si.service_id is not null
      and si.quantity = 1
    where (select count(*) from public.session_items x where x.session_id = se.id) = 1
  )
  select ranked.service_id, ranked.ended_at, ranked.duration_sec::integer
  from ranked
  where ranked.rn <= 20
  order by ranked.service_id asc, ranked.ended_at desc, ranked.duration_sec desc;
$$;

revoke all on function public.get_professional_service_history() from public, anon;
grant execute on function public.get_professional_service_history() to authenticated;
