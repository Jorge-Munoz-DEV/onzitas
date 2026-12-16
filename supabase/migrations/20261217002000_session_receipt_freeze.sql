-- T-030: Account closing with frozen receipt creation and immutability guarantees.
-- Ensures session_items snapshots stay detached from future catalog changes and
-- finish_professional_session atomically creates a pending receipt.

-- 1. Trigger protecting receipts against tampering and accidental deletion while
--    allowing ON DELETE CASCADE when the parent session/business is removed.
create or replace function public.enforce_receipt_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.sessions s where s.id = old.session_id) then
      raise exception using errcode = '23514', message = 'immutable_receipt_record';
    end if;
    return old;
  end if;

  if new.id is distinct from old.id
    or new.uuid is distinct from old.uuid
    or new.session_id is distinct from old.session_id
    or new.business_id is distinct from old.business_id
    or new.professional_id is distinct from old.professional_id
    or new.customer_id is distinct from old.customer_id
    or new.subtotal_cop is distinct from old.subtotal_cop then
    raise exception using errcode = '23514', message = 'immutable_receipt_fields';
  end if;

  if old.status = 'confirmado_recibido' and new.status <> 'confirmado_recibido' then
    raise exception using errcode = '23514', message = 'receipt_already_confirmed';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_receipt_lifecycle() from public, anon, authenticated;

drop trigger if exists enforce_receipt_lifecycle on public.receipts;
create trigger enforce_receipt_lifecycle
  before update or delete on public.receipts
  for each row execute function public.enforce_receipt_lifecycle();

-- 2. Extend finish_professional_session to freeze subtotal_cop into public.receipts.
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
  v_subtotal_cop integer;
  v_receipt_id bigint;
  v_receipt_uuid uuid;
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

  select coalesce(sum(si.unit_price_cop * si.quantity), 0)::integer
    into v_subtotal_cop
  from public.session_items si
  where si.session_id = v_session.id;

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

  insert into public.receipts (
    session_id,
    business_id,
    professional_id,
    customer_id,
    subtotal_cop,
    status
  )
  values (
    v_session.id,
    v_scope.business_id,
    v_scope.professional_id,
    v_session.customer_id,
    v_subtotal_cop,
    'pendiente'
  )
  returning id, uuid into v_receipt_id, v_receipt_uuid;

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
      'receipt_uuid', v_receipt_uuid,
      'subtotal_cop', v_subtotal_cop,
      'duration_sec', v_duration_sec,
      'arrival_delay_sec', v_session.arrival_delay_sec
    )
  );

  return jsonb_build_object(
    'ok', true,
    'session_uuid', v_session.uuid,
    'receipt_uuid', v_receipt_uuid,
    'subtotal_cop', v_subtotal_cop,
    'ended_at', v_now,
    'duration_sec', v_duration_sec,
    'arrival_delay_sec', v_session.arrival_delay_sec
  );
end;
$$;

revoke all on function public.finish_professional_session(uuid) from public, anon;
grant execute on function public.finish_professional_session(uuid) to authenticated;
