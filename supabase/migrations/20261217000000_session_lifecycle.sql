-- T-028: Atomic session start/finish lifecycle for appointments and queue entries.
-- Enforces at most 1 active session per professional, immutable session identity,
-- exact timer persistence via started_at, and snapshot copy into session_items.

-- 1. Trigger enforcing immutable identity/start metadata and terminal lock on sessions.
create or replace function public.enforce_session_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.uuid is distinct from old.uuid
    or new.business_id is distinct from old.business_id
    or new.professional_id is distinct from old.professional_id
    or new.customer_id is distinct from old.customer_id
    or new.appointment_id is distinct from old.appointment_id
    or new.queue_entry_id is distinct from old.queue_entry_id
    or new.started_at is distinct from old.started_at
    or new.target_duration_min is distinct from old.target_duration_min then
    raise exception using errcode = '23514', message = 'immutable_session_identity';
  end if;

  if old.ended_at is not null then
    raise exception using errcode = '23514', message = 'session_already_ended';
  end if;

  if new.ended_at is not null and new.ended_at < new.started_at then
    raise exception using errcode = '23514', message = 'invalid_session_bounds';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_session_lifecycle() from public, anon, authenticated;

drop trigger if exists enforce_session_lifecycle on public.sessions;
create trigger enforce_session_lifecycle
  before update on public.sessions
  for each row execute function public.enforce_session_lifecycle();

-- 2. Start a session from either an appointment or a queue entry.
create or replace function public.start_professional_session(
  p_source_type text,
  p_source_uuid uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_scope record;
  v_target_min integer := 45;
  v_appointment public.appointments%rowtype;
  v_entry public.queue_entries%rowtype;
  v_session_id bigint;
  v_session_uuid uuid;
  v_arrival_delay_sec integer := null;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_source_type not in ('appointment', 'queue_entry') or p_source_uuid is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select coalesce(p.session_target_min, 45)
    into v_target_min
  from public.professionals p
  where p.id = v_scope.professional_id;

  begin
    perform pg_advisory_xact_lock(
      hashtextextended('session:' || v_scope.professional_id::text, 0)
    );

    if exists (
      select 1
      from public.sessions s
      where s.professional_id = v_scope.professional_id
        and s.ended_at is null
    ) then
      return jsonb_build_object('ok', false, 'code', 'session_already_active');
    end if;

    if p_source_type = 'appointment' then
      select a.*
        into v_appointment
      from public.appointments a
      where a.uuid = p_source_uuid
        and a.business_id = v_scope.business_id
        and a.professional_id = v_scope.professional_id
      for update;

      if not found then
        return jsonb_build_object('ok', false, 'code', 'not_found');
      end if;

      if v_appointment.status not in ('programada', 'confirmada') then
        return jsonb_build_object('ok', false, 'code', 'invalid_source_status');
      end if;

      v_arrival_delay_sec := round(extract(epoch from (v_now - v_appointment.starts_at)))::integer;

      update public.appointments
      set status = 'en_curso'
      where id = v_appointment.id;

      insert into public.sessions (
        business_id,
        professional_id,
        customer_id,
        appointment_id,
        started_at,
        target_duration_min,
        arrival_delay_sec
      )
      values (
        v_scope.business_id,
        v_scope.professional_id,
        v_appointment.customer_id,
        v_appointment.id,
        v_now,
        v_target_min,
        v_arrival_delay_sec
      )
      returning id, uuid into v_session_id, v_session_uuid;

      insert into public.session_items (
        session_id,
        service_id,
        service_name_snapshot,
        unit_price_cop,
        planned_duration_min,
        quantity,
        is_extra
      )
      select
        v_session_id,
        aps.service_id,
        aps.service_name_snapshot,
        aps.price_cop_snapshot,
        aps.duration_min_snapshot,
        1,
        false
      from public.appointment_services aps
      where aps.appointment_id = v_appointment.id
      order by aps.id;
    else
      select qe.*
        into v_entry
      from public.queue_entries qe
      where qe.uuid = p_source_uuid
        and qe.business_id = v_scope.business_id
        and qe.professional_id = v_scope.professional_id
      for update;

      if not found then
        return jsonb_build_object('ok', false, 'code', 'not_found');
      end if;

      if v_entry.status not in ('esperando', 'llamado') then
        return jsonb_build_object('ok', false, 'code', 'invalid_source_status');
      end if;

      update public.queue_entries
      set status = 'en_curso'
      where id = v_entry.id;

      insert into public.sessions (
        business_id,
        professional_id,
        customer_id,
        queue_entry_id,
        started_at,
        target_duration_min,
        arrival_delay_sec
      )
      values (
        v_scope.business_id,
        v_scope.professional_id,
        v_entry.customer_id,
        v_entry.id,
        v_now,
        v_target_min,
        null
      )
      returning id, uuid into v_session_id, v_session_uuid;

      insert into public.session_items (
        session_id,
        service_id,
        service_name_snapshot,
        unit_price_cop,
        planned_duration_min,
        quantity,
        is_extra
      )
      select
        v_session_id,
        qes.service_id,
        qes.service_name_snapshot,
        qes.price_cop_snapshot,
        qes.duration_min_snapshot,
        1,
        false
      from public.queue_entry_services qes
      where qes.queue_entry_id = v_entry.id
      order by qes.id;
    end if;

    insert into public.usage_events (
      business_id,
      professional_id,
      event_type,
      origin,
      metadata
    )
    values (
      v_scope.business_id,
      v_scope.professional_id,
      'session_started',
      'panel',
      jsonb_build_object(
        'session_uuid', v_session_uuid,
        'source_type', p_source_type,
        'source_uuid', p_source_uuid
      )
    );
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'code', 'session_already_active');
  end;

  return jsonb_build_object(
    'ok', true,
    'session_uuid', v_session_uuid,
    'started_at', v_now,
    'target_duration_min', v_target_min
  );
end;
$$;

revoke all on function public.start_professional_session(text, uuid) from public, anon;
grant execute on function public.start_professional_session(text, uuid) to authenticated;

-- 3. Finish the active session, transition its source turn, and log completion.
create or replace function public.finish_professional_session(p_session_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_scope record;
  v_session public.sessions%rowtype;
  v_duration_sec integer;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_session_uuid is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

  select s.*
    into v_session
  from public.sessions s
  where s.uuid = p_session_uuid
    and s.business_id = v_scope.business_id
    and s.professional_id = v_scope.professional_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_session.ended_at is not null then
    return jsonb_build_object('ok', false, 'code', 'session_already_ended');
  end if;

  v_duration_sec := greatest(0, round(extract(epoch from (v_now - v_session.started_at)))::integer);

  update public.sessions
  set ended_at = v_now,
      duration_sec = v_duration_sec
  where id = v_session.id;

  if v_session.appointment_id is not null then
    update public.appointments
    set status = 'completada'
    where id = v_session.appointment_id
      and status = 'en_curso';
  end if;

  if v_session.queue_entry_id is not null then
    update public.queue_entries
    set status = 'completado'
    where id = v_session.queue_entry_id
      and status = 'en_curso';
  end if;

  update public.customers
  set last_completed_session_at = v_now
  where id = v_session.customer_id
    and (last_completed_session_at is null or last_completed_session_at < v_now);

  insert into public.usage_events (
    business_id,
    professional_id,
    event_type,
    origin,
    metadata
  )
  values (
    v_scope.business_id,
    v_scope.professional_id,
    'session_completed',
    'panel',
    jsonb_build_object(
      'session_uuid', v_session.uuid,
      'duration_sec', v_duration_sec,
      'arrival_delay_sec', v_session.arrival_delay_sec
    )
  );

  return jsonb_build_object(
    'ok', true,
    'session_uuid', v_session.uuid,
    'ended_at', v_now,
    'duration_sec', v_duration_sec,
    'arrival_delay_sec', v_session.arrival_delay_sec
  );
end;
$$;

revoke all on function public.finish_professional_session(uuid) from public, anon;
grant execute on function public.finish_professional_session(uuid) to authenticated;
