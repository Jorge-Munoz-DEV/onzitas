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
  v_peer_uuid uuid;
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

  for v_peer_uuid in
    select qe.uuid
    from public.queue_entries qe
    where qe.professional_id = v_entry.professional_id
      and qe.queue_date = v_entry.queue_date
      and qe.status in ('esperando', 'llamado')
      and qe.id <> v_entry.id
  loop
    perform realtime.send(
      jsonb_build_object(
        'uuid', v_peer_uuid,
        'reason', 'queue_changed'
      ),
      'queue_updated',
      'queue-entry:' || v_peer_uuid::text,
      false
    );
  end loop;

  return coalesce(new, old);
end;
$$;

revoke all on function public.notify_queue_entry_change() from public, anon, authenticated;

create trigger notify_queue_entry_change
  after insert or update or delete on public.queue_entries
  for each row execute function public.notify_queue_entry_change();

create or replace function public.notify_queue_timeline_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_professional_id bigint;
  v_timezone text;
  v_today date;
  v_peer_uuid uuid;
begin
  if tg_op = 'DELETE' then
    v_professional_id := old.professional_id;
  else
    v_professional_id := new.professional_id;
  end if;

  select b.timezone
    into v_timezone
  from public.professionals p
  join public.businesses b on b.id = p.business_id
  where p.id = v_professional_id;

  if v_timezone is null then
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

revoke all on function public.notify_queue_timeline_change() from public, anon, authenticated;

create trigger notify_queue_session_timeline_change
  after insert or update of ended_at or delete on public.sessions
  for each row execute function public.notify_queue_timeline_change();

create trigger notify_queue_appointment_timeline_change
  after insert or update of status, starts_at, ends_at or delete on public.appointments
  for each row execute function public.notify_queue_timeline_change();

-- 3. Token-scoped day context. Only the token holder can read it, and the
--    projection never includes sequential IDs, phones, or other customers'
--    identities.
create or replace function public.get_queue_day_context(
  p_access_token text,
  p_client_ip_hash text default null
)
returns jsonb
language plpgsql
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
  v_now timestamptz := now();
  v_token_hash text;
  v_rl_allowed boolean;
begin
  if p_access_token is null or p_access_token !~ '^[0-9a-f]{32,128}$' then
    return null;
  end if;

  if p_client_ip_hash is not null and p_client_ip_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  -- Token reads are rate limited by token digest (and optionally by IP digest)
  -- so a leaked/guessed token cannot be enumerated at full speed.
  v_token_hash := encode(extensions.digest(p_access_token, 'sha256'), 'hex');

  select rl.allowed into v_rl_allowed
  from public.consume_public_rate_limit('queue_context:' || v_token_hash, 120, 600, v_now) as rl;

  if not coalesce(v_rl_allowed, false) then
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;

  if p_client_ip_hash is not null then
    select rl.allowed into v_rl_allowed
    from public.consume_public_rate_limit('queue_context_ip:' || p_client_ip_hash, 300, 600, v_now) as rl;

    if not coalesce(v_rl_allowed, false) then
      return jsonb_build_object('ok', false, 'code', 'rate_limited');
    end if;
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
    ), s.target_duration_min), 5),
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
      'timezone', v_timezone,
      'late_tolerance_min', v_business.late_tolerance_min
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
        and a.status in ('programada', 'confirmada', 'en_curso')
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
          and si.quantity = 1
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

revoke all on function public.get_queue_day_context(text, text) from public;
grant execute on function public.get_queue_day_context(text, text) to anon, authenticated;
