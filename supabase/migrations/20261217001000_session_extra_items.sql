-- T-029: One-tap extra services on active sessions (session_items with is_extra = true).
-- Enforces single-row uniqueness per extra service, immutability once ended,
-- Realtime timeline notification for waiting queue customers, and idempotent toggle RPC.

-- 1. Prevent duplicate extra service rows on the same session under concurrent taps.
create unique index if not exists idx_session_items_unique_extra_service
  on public.session_items (session_id, service_id)
  where is_extra = true and service_id is not null;

-- 2. Trigger protecting session_items against updates, ended-session mutations,
--    and deleting planned (is_extra = false) items while allowing session cascades.
create or replace function public.enforce_session_items_mutability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ended_at timestamptz;
begin
  if tg_op = 'UPDATE' then
    select s.ended_at
      into v_ended_at
    from public.sessions s
    where s.id = old.session_id;

    if v_ended_at is not null
      or current_user in ('authenticated', 'anon')
      or new.id is distinct from old.id
      or new.session_id is distinct from old.session_id
      or new.service_id is distinct from old.service_id
      or new.service_name_snapshot is distinct from old.service_name_snapshot
      or new.unit_price_cop is distinct from old.unit_price_cop
      or new.planned_duration_min is distinct from old.planned_duration_min
      or new.is_extra is distinct from old.is_extra then
      raise exception using errcode = '23514', message = 'immutable_session_item';
    end if;

    return new;
  end if;

  if tg_op = 'INSERT' then
    select s.ended_at
      into v_ended_at
    from public.sessions s
    where s.id = new.session_id;

    if v_ended_at is not null and current_user in ('authenticated', 'anon') then
      raise exception using errcode = '23514', message = 'session_already_ended';
    end if;

    return new;
  end if;

  -- DELETE: allow cascade when parent session row is already gone.
  select s.ended_at
    into v_ended_at
  from public.sessions s
  where s.id = old.session_id;

  if not found then
    return old;
  end if;

  if v_ended_at is not null then
    raise exception using errcode = '23514', message = 'session_already_ended';
  end if;

  if old.is_extra = false then
    raise exception using errcode = '23514', message = 'cannot_remove_planned_session_item';
  end if;

  return old;
end;
$$;

revoke all on function public.enforce_session_items_mutability() from public, anon, authenticated;

drop trigger if exists enforce_session_items_mutability on public.session_items;
create trigger enforce_session_items_mutability
  before insert or update or delete on public.session_items
  for each row execute function public.enforce_session_items_mutability();

-- 3. Notify active queue entries of today when an active session's items change.
create or replace function public.notify_queue_session_item_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session_id bigint;
  v_professional_id bigint;
  v_timezone text;
  v_today date;
  v_peer_uuid uuid;
begin
  v_session_id := coalesce(new.session_id, old.session_id);

  select s.professional_id, b.timezone
    into v_professional_id, v_timezone
  from public.sessions s
  join public.businesses b on b.id = s.business_id
  where s.id = v_session_id
    and s.ended_at is null;

  if v_professional_id is null or v_timezone is null then
    return coalesce(new, old);
  end if;

  v_today := (now() at time zone v_timezone)::date;

  for v_peer_uuid in
    select qe.uuid
    from public.queue_entries qe
    where qe.professional_id = v_professional_id
      and qe.queue_date = v_today
      and qe.status in ('esperando', 'llamado')
  loop
    perform realtime.send(
      jsonb_build_object(
        'uuid', v_peer_uuid,
        'reason', 'timeline_changed'
      ),
      'queue_updated',
      'queue-entry:' || v_peer_uuid::text,
      false
    );
  end loop;

  return coalesce(new, old);
end;
$$;

revoke all on function public.notify_queue_session_item_change() from public, anon, authenticated;

drop trigger if exists notify_queue_session_item_change on public.session_items;
create trigger notify_queue_session_item_change
  after insert or delete on public.session_items
  for each row execute function public.notify_queue_session_item_change();

-- 4. Idempotent RPC to add or remove an extra service on the professional's active session.
create or replace function public.set_professional_session_extra(
  p_session_uuid uuid,
  p_service_uuid uuid,
  p_included boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scope record;
  v_session public.sessions%rowtype;
  v_service public.services%rowtype;
  v_subtotal_cop integer;
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '28000', message = 'authentication_required';
  end if;

  select * into v_scope from public.current_professional_scope();
  if v_scope.professional_id is null then
    raise exception using errcode = '42501', message = 'professional_profile_not_found';
  end if;

  if p_session_uuid is null or p_service_uuid is null or p_included is null then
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

  select sv.*
    into v_service
  from public.services sv
  where sv.uuid = p_service_uuid
    and sv.business_id = v_scope.business_id
    and sv.professional_id = v_scope.professional_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'service_not_available');
  end if;

  if exists (
    select 1
    from public.session_items si
    where si.session_id = v_session.id
      and si.service_id = v_service.id
      and si.is_extra = false
  ) then
    return jsonb_build_object('ok', false, 'code', 'service_already_planned');
  end if;

  if p_included then
    if not exists (
      select 1
      from public.session_items si
      where si.session_id = v_session.id
        and si.service_id = v_service.id
        and si.is_extra = true
    ) then
      if not v_service.is_active then
        return jsonb_build_object('ok', false, 'code', 'service_not_available');
      end if;

      begin
        insert into public.session_items (
          session_id,
          service_id,
          service_name_snapshot,
          unit_price_cop,
          planned_duration_min,
          quantity,
          is_extra
        )
        values (
          v_session.id,
          v_service.id,
          v_service.name,
          v_service.price_cop,
          v_service.duration_min,
          1,
          true
        );
      exception
        when unique_violation then
          null;
      end;
    end if;
  else
    delete from public.session_items
    where session_id = v_session.id
      and service_id = v_service.id
      and is_extra = true;
  end if;

  select coalesce(sum(si.unit_price_cop * si.quantity), 0)::integer
    into v_subtotal_cop
  from public.session_items si
  where si.session_id = v_session.id;

  return jsonb_build_object(
    'ok', true,
    'session_uuid', v_session.uuid,
    'service_uuid', v_service.uuid,
    'included', p_included,
    'subtotal_cop', v_subtotal_cop
  );
end;
$$;

revoke all on function public.set_professional_session_extra(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_professional_session_extra(uuid, uuid, boolean) to authenticated;
