-- T-019: private appointment access via /t/{token}.
-- Enriches the token read model with the data the customer view needs, adds
-- attendance confirmation, and turns cancellation into a domain response with
-- clean codes (window closed, no longer cancellable, unknown token) while keeping
-- every write behind SECURITY DEFINER RPCs with row locks.

-- 1. Enriched token read model.
--    The queue branch stays intentionally minimal until T-023 (queue live view).
create or replace function public.get_token_status(p_access_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return null;
  end if;

  select jsonb_build_object(
    'type', 'appointment',
    'uuid', a.uuid,
    'status', a.status,
    'starts_at', a.starts_at,
    'ends_at', a.ends_at,
    'total_price_cop', a.total_price_cop,
    'total_duration_min', a.total_duration_min,
    'cancelled_at', a.cancelled_at,
    'cancellation_source', a.cancellation_source,
    'customer_name', c.full_name,
    'business', jsonb_build_object(
      'name', b.name,
      'slug', b.slug,
      'vertical', b.vertical,
      'timezone', b.timezone,
      'address', b.address,
      'lat', b.lat,
      'lng', b.lng
    ),
    'professional', jsonb_build_object(
      'display_name', p.display_name
    ),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', aps.service_name_snapshot,
        'price_cop', aps.price_cop_snapshot,
        'duration_min', aps.duration_min_snapshot
      ) order by aps.id)
      from public.appointment_services aps
      where aps.appointment_id = a.id
    ), '[]'::jsonb)
  ) into result
  from public.appointments a
  join public.businesses b on b.id = a.business_id
  join public.professionals p on p.id = a.professional_id
  join public.customers c on c.id = a.customer_id
  where a.access_token = p_access_token;

  if result is not null then
    return result;
  end if;

  select jsonb_build_object(
    'type', 'queue',
    'uuid', q.uuid,
    'status', q.status,
    'position', q.position,
    'queue_date', q.queue_date,
    'estimated_start_at', q.estimated_start_at,
    'customer_name', c.full_name,
    'business', jsonb_build_object(
      'name', b.name,
      'slug', b.slug,
      'vertical', b.vertical,
      'timezone', b.timezone
    )
  ) into result
  from public.queue_entries q
  join public.businesses b on b.id = q.business_id
  join public.customers c on c.id = q.customer_id
  where q.access_token = p_access_token;

  return result;
end;
$$;

revoke all on function public.get_token_status(text) from public;
grant execute on function public.get_token_status(text) to anon, authenticated;

-- 2. Attendance confirmation. Idempotent for already confirmed appointments and
--    rejected once the appointment has started or reached a terminal state.
create or replace function public.confirm_appointment(p_access_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment public.appointments%rowtype;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select a.* into v_appointment
  from public.appointments a
  where a.access_token = p_access_token
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_appointment.status = 'confirmada' then
    return jsonb_build_object(
      'ok', true,
      'status', 'confirmada',
      'already_applied', true
    );
  end if;

  if v_appointment.status <> 'programada' or v_appointment.starts_at <= now() then
    return jsonb_build_object('ok', false, 'code', 'not_confirmable');
  end if;

  update public.appointments
  set status = 'confirmada'
  where id = v_appointment.id;

  return jsonb_build_object(
    'ok', true,
    'status', 'confirmada',
    'already_applied', false
  );
end;
$$;

revoke all on function public.confirm_appointment(text) from public;
grant execute on function public.confirm_appointment(text) to anon, authenticated;

-- 3. Customer cancellation. The boolean contract is replaced by a domain response
--    so the UI can explain why a cancellation is refused.
drop function if exists public.cancel_appointment(text);

create or replace function public.cancel_appointment(p_access_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment public.appointments%rowtype;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select a.* into v_appointment
  from public.appointments a
  where a.access_token = p_access_token
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if v_appointment.status = 'cancelada' then
    return jsonb_build_object(
      'ok', true,
      'status', 'cancelada',
      'already_applied', true
    );
  end if;

  if v_appointment.status not in ('programada', 'confirmada') then
    return jsonb_build_object('ok', false, 'code', 'not_cancellable');
  end if;

  if v_appointment.starts_at < now() + interval '60 minutes' then
    return jsonb_build_object('ok', false, 'code', 'cancellation_window_closed');
  end if;

  update public.appointments
  set status = 'cancelada',
      cancelled_at = now(),
      cancellation_source = 'customer'
  where id = v_appointment.id;

  insert into public.usage_events (
    business_id,
    professional_id,
    event_type,
    origin,
    metadata
  )
  values (
    v_appointment.business_id,
    v_appointment.professional_id,
    'appointment_cancelled',
    'public_web',
    jsonb_build_object('appointment_uuid', v_appointment.uuid)
  );

  return jsonb_build_object(
    'ok', true,
    'status', 'cancelada',
    'already_applied', false
  );
end;
$$;

revoke all on function public.cancel_appointment(text) from public;
grant execute on function public.cancel_appointment(text) to anon, authenticated;
