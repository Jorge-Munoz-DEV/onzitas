-- T-023: token-scoped queue context and Realtime notifications.
--
-- The customer view must stay live without exposing `queue_entries` to `anon`.
-- `get_queue_day_context` projects only anonymized occupancy data (positions,
-- statuses and durations; never phones or third-party names) for the day of
-- the token holder's own turn. The panel uses normal RLS reads.
--
-- Professional panels receive `postgres_changes` events, while the token view
-- receives sanitized public broadcasts keyed by the queue entry uuid.

-- 1. Realtime for the panel (RLS on queue_entries already limits rows to the
--    authenticated professional's own business).
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'queue_entries'
  ) then
    alter publication supabase_realtime add table public.queue_entries;
  end if;
end;
$$;

-- 2. Public broadcast for the token view. The payload is intentionally
--    sanitized and acts as a refresh signal: the client re-reads its own
--    context through the token RPC, which recomputes the estimate server-side.
create or replace function public.notify_queue_entry_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.queue_entries%rowtype;
begin
  if tg_op = 'DELETE' then
    v_entry := old;
  else
    v_entry := new;
  end if;

  perform realtime.send(
    jsonb_build_object(
      'uuid', v_entry.uuid,
      'position', v_entry.position,
      'status', v_entry.status,
      'estimated_start_at', v_entry.estimated_start_at
    ),
    'queue_updated',
    'queue-entry:' || v_entry.uuid::text,
    false
  );

  return coalesce(new, old);
end;
$$;

revoke all on function public.notify_queue_entry_change() from public, anon, authenticated;

create trigger notify_queue_entry_change
  after insert or update or delete on public.queue_entries
  for each row execute function public.notify_queue_entry_change();

-- 3. Token-scoped day context. Only the token holder can read it, and the
--    projection never includes sequential IDs, phones, or other customers'
--    identities.
create or replace function public.get_queue_day_context(p_access_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_entry public.queue_entries%rowtype;
  v_business public.businesses%rowtype;
  v_timezone text;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_active_session jsonb;
  v_result jsonb;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return null;
  end if;

  select q.* into v_entry
  from public.queue_entries q
  where q.access_token = p_access_token;

  if not found then
    return null;
  end if;

  select b.* into v_business
  from public.businesses b
  where b.id = v_entry.business_id;

  if not found then
    return null;
  end if;

  v_timezone := v_business.timezone;
  v_day_start := (v_entry.queue_date::timestamp) at time zone v_timezone;
  v_day_end := ((v_entry.queue_date + 1)::timestamp) at time zone v_timezone;

  select jsonb_build_object(
    'started_at', s.started_at,
    'estimated_duration_min', greatest(coalesce((
      select sum(si.planned_duration_min * si.quantity)::integer
      from public.session_items si
      where si.session_id = s.id
    ), s.target_duration_min), 5)
  )
    into v_active_session
  from public.sessions s
  where s.professional_id = v_entry.professional_id
    and s.ended_at is null
  limit 1;

  select jsonb_build_object(
    'type', 'queue',
    'entry', jsonb_build_object(
      'uuid', v_entry.uuid,
      'status', v_entry.status,
      'position', v_entry.position,
      'queue_date', v_entry.queue_date,
      'manual_offset_min', v_entry.manual_offset_min,
      'customer_name', c.full_name
    ),
    'business', jsonb_build_object(
      'name', v_business.name,
      'slug', v_business.slug,
      'vertical', v_business.vertical,
      'timezone', v_timezone
    ),
    'queue_entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', qe.position,
        'status', qe.status,
        'manual_offset_min', qe.manual_offset_min,
        'duration_min', greatest(coalesce((
          select sum(qes.duration_min_snapshot)::integer
          from public.queue_entry_services qes
          where qes.queue_entry_id = qe.id
        ), 5), 5),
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
      where qe.professional_id = v_entry.professional_id
        and qe.queue_date = v_entry.queue_date
        and qe.status in ('esperando', 'llamado')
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
      where wh.professional_id = v_entry.professional_id
    ), '[]'::jsonb),
    'time_off', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', t.starts_at,
        'ends_at', t.ends_at
      ) order by t.starts_at)
      from public.time_off t
      where t.professional_id = v_entry.professional_id
        and t.ends_at > v_day_start
        and t.starts_at < v_day_end
    ), '[]'::jsonb),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'starts_at', a.starts_at,
        'ends_at', a.ends_at,
        'status', a.status
      ) order by a.starts_at)
      from public.appointments a
      where a.professional_id = v_entry.professional_id
        and a.ends_at > v_day_start
        and a.starts_at < v_day_end
    ), '[]'::jsonb),
    'active_session', v_active_session,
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
        where s.professional_id = v_entry.professional_id
          and s.ended_at is not null
          and s.duration_sec is not null
          and s.duration_sec > 0
          and (select count(*) from public.session_items x where x.session_id = s.id) = 1
      ) h
      where h.rn <= 20
    ), '[]'::jsonb)
  ) into v_result
  from public.customers c
  where c.id = v_entry.customer_id;

  return v_result;
end;
$$;

revoke all on function public.get_queue_day_context(text) from public;
grant execute on function public.get_queue_day_context(text) to anon, authenticated;
