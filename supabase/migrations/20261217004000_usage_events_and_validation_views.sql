-- T-032: Complete usage_events origin tracking (qr vs public_web) and the
-- 5 validation SQL views from SPEC §4 with security_invoker = true.

-- 1. Extend create_public_queue_entry with optional p_origin ('public_web' | 'qr')
--    so QR queue joins record origin = 'qr' in both queue_entries and usage_events.
drop function public.create_public_queue_entry(
  text, uuid, text, text, boolean, boolean, text
);

create function public.create_public_queue_entry(
  p_slug text,
  p_service_uuid uuid,
  p_customer_name text,
  p_phone_e164 text,
  p_data_policy_accepted boolean,
  p_whatsapp_opt_in boolean default false,
  p_client_ip_hash text default null,
  p_origin text default 'public_web'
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
  if p_origin is null or p_origin not in ('public_web', 'qr') then
    return jsonb_build_object('ok', false, 'code', 'invalid_input');
  end if;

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
    perform pg_advisory_xact_lock(
      hashtextextended(
        'queue:' || v_professional_id::text || ':' || v_local_date::text,
        0
      )
    );

    select qe.id
      into v_existing_queue_id
    from public.queue_entries qe
    join public.customers c on c.id = qe.customer_id
    where qe.professional_id = v_professional_id
      and c.business_id = v_business_id
      and c.phone_e164 = p_phone_e164
      and qe.queue_date = v_local_date
      and qe.status in ('esperando', 'llamado', 'en_curso')
    limit 1;

    if v_existing_queue_id is not null then
      return jsonb_build_object('ok', false, 'code', 'already_in_queue');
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
            when public.customers.whatsapp_opted_out_at is not null then false
            when p_whatsapp_opt_in then true
            else public.customers.whatsapp_opt_in
          end,
          whatsapp_opt_in_at = case
            when public.customers.whatsapp_opted_out_at is not null then public.customers.whatsapp_opt_in_at
            when p_whatsapp_opt_in then coalesce(public.customers.whatsapp_opt_in_at, v_now)
            else public.customers.whatsapp_opt_in_at
          end,
          whatsapp_opted_out_at = public.customers.whatsapp_opted_out_at
    returning id into v_customer_id;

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
      p_origin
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
      p_origin,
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
  text, uuid, text, text, boolean, boolean, text, text
) from public;

grant execute on function public.create_public_queue_entry(
  text, uuid, text, text, boolean, boolean, text, text
) to anon, authenticated;

-- 2. Validation View 1: Weekly active professionals (at least 1 completed session).
create or replace view public.v_weekly_active_professionals
with (security_invoker = true) as
select
  date_trunc('week', s.ended_at at time zone b.timezone)::date as week_start,
  b.id as business_id,
  b.uuid as business_uuid,
  p.id as professional_id,
  p.uuid as professional_uuid,
  count(s.id)::bigint as completed_sessions_count
from public.sessions s
join public.businesses b on b.id = s.business_id
join public.professionals p on p.id = s.professional_id
where s.ended_at is not null
group by
  date_trunc('week', s.ended_at at time zone b.timezone)::date,
  b.id,
  b.uuid,
  p.id,
  p.uuid
having count(s.id) >= 1;

-- 3. Validation View 2: Weekly completed sessions per business.
create or replace view public.v_weekly_completed_sessions
with (security_invoker = true) as
select
  date_trunc('week', s.ended_at at time zone b.timezone)::date as week_start,
  b.id as business_id,
  b.uuid as business_uuid,
  count(s.id)::bigint as completed_sessions_count,
  count(distinct s.customer_id)::bigint as unique_customers_count,
  coalesce(sum(s.duration_sec), 0)::bigint as total_duration_sec
from public.sessions s
join public.businesses b on b.id = s.business_id
where s.ended_at is not null
group by
  date_trunc('week', s.ended_at at time zone b.timezone)::date,
  b.id,
  b.uuid;

-- 4. Validation View 3: Self-service ratio (public_web + qr vs manual).
create or replace view public.v_self_service_ratio
with (security_invoker = true) as
select
  b.id as business_id,
  b.uuid as business_uuid,
  count(ue.id) filter (where ue.origin in ('public_web', 'qr'))::bigint as self_service_count,
  count(ue.id) filter (where ue.origin = 'manual')::bigint as manual_count,
  count(ue.id)::bigint as total_turns_created,
  case
    when count(ue.id) = 0 then 0.00::numeric(5, 2)
    else round(
      (count(ue.id) filter (where ue.origin in ('public_web', 'qr')) * 100.0) / count(ue.id),
      2
    )::numeric(5, 2)
  end as self_service_pct
from public.businesses b
left join public.usage_events ue
  on ue.business_id = b.id
  and ue.event_type in ('booking_created', 'queue_joined')
  and ue.origin in ('public_web', 'qr', 'manual')
group by b.id, b.uuid;

-- 5. Validation View 4: No-show / absent rate over scheduled appointments and called queue turns.
create or replace view public.v_no_show_rate
with (security_invoker = true) as
select
  b.id as business_id,
  b.uuid as business_uuid,
  coalesce(a_stats.no_show_appointments_count, 0)::bigint as no_show_appointments_count,
  coalesce(a_stats.scheduled_appointments_count, 0)::bigint as scheduled_appointments_count,
  coalesce(q_stats.absent_queue_entries_count, 0)::bigint as absent_queue_entries_count,
  coalesce(q_stats.called_queue_entries_count, 0)::bigint as called_queue_entries_count,
  (
    coalesce(a_stats.no_show_appointments_count, 0) +
    coalesce(q_stats.absent_queue_entries_count, 0)
  )::bigint as no_show_total_count,
  (
    coalesce(a_stats.scheduled_appointments_count, 0) +
    coalesce(q_stats.called_queue_entries_count, 0)
  )::bigint as eligible_turns_count,
  case
    when (
      coalesce(a_stats.scheduled_appointments_count, 0) +
      coalesce(q_stats.called_queue_entries_count, 0)
    ) = 0 then 0.00::numeric(5, 2)
    else round(
      (
        (
          coalesce(a_stats.no_show_appointments_count, 0) +
          coalesce(q_stats.absent_queue_entries_count, 0)
        ) * 100.0
      ) / (
        coalesce(a_stats.scheduled_appointments_count, 0) +
        coalesce(q_stats.called_queue_entries_count, 0)
      ),
      2
    )::numeric(5, 2)
  end as no_show_rate_pct
from public.businesses b
left join (
  select
    a.business_id,
    count(*) filter (where a.status = 'no_asistio') as no_show_appointments_count,
    count(*) filter (
      where a.status in ('programada', 'confirmada', 'en_curso', 'completada', 'no_asistio')
    ) as scheduled_appointments_count
  from public.appointments a
  group by a.business_id
) a_stats on a_stats.business_id = b.id
left join (
  select
    qe.business_id,
    count(*) filter (where qe.status = 'ausente') as absent_queue_entries_count,
    count(*) filter (
      where qe.status in ('llamado', 'en_curso', 'completado', 'ausente')
    ) as called_queue_entries_count
  from public.queue_entries qe
  group by qe.business_id
) q_stats on q_stats.business_id = b.id;

-- 6. Validation View 5: Week-4 retention after first completed session ([+28d, +35d)).
create or replace view public.v_retention_week_4
with (security_invoker = true) as
with first_sessions as (
  select
    s.business_id,
    s.professional_id,
    min(s.ended_at) as first_completed_session_at
  from public.sessions s
  where s.ended_at is not null
  group by s.business_id, s.professional_id
)
select
  fs.business_id,
  b.uuid as business_uuid,
  fs.professional_id,
  p.uuid as professional_uuid,
  fs.first_completed_session_at,
  (
    select count(*)::bigint
    from public.sessions s2
    where s2.professional_id = fs.professional_id
      and s2.ended_at is not null
      and s2.ended_at >= fs.first_completed_session_at + interval '28 days'
      and s2.ended_at < fs.first_completed_session_at + interval '35 days'
  ) as week_4_completed_sessions_count,
  (
    select count(*)::bigint
    from public.usage_events ue
    where ue.professional_id = fs.professional_id
      and ue.origin in ('panel', 'manual')
      and ue.created_at >= fs.first_completed_session_at + interval '28 days'
      and ue.created_at < fs.first_completed_session_at + interval '35 days'
  ) as week_4_activity_events_count,
  (
    exists (
      select 1
      from public.sessions s2
      where s2.professional_id = fs.professional_id
        and s2.ended_at is not null
        and s2.ended_at >= fs.first_completed_session_at + interval '28 days'
        and s2.ended_at < fs.first_completed_session_at + interval '35 days'
    )
    or exists (
      select 1
      from public.usage_events ue
      where ue.professional_id = fs.professional_id
        and ue.origin in ('panel', 'manual')
        and ue.created_at >= fs.first_completed_session_at + interval '28 days'
        and ue.created_at < fs.first_completed_session_at + interval '35 days'
    )
  ) as retained_week_4
from first_sessions fs
join public.businesses b on b.id = fs.business_id
join public.professionals p on p.id = fs.professional_id;

-- 7. Strict permissions on validation views: closed to anon, tenant-scoped for authenticated,
--    and readable across cohorts by service_role.
revoke all on table public.v_weekly_active_professionals from public, anon;
revoke all on table public.v_weekly_completed_sessions from public, anon;
revoke all on table public.v_self_service_ratio from public, anon;
revoke all on table public.v_no_show_rate from public, anon;
revoke all on table public.v_retention_week_4 from public, anon;

grant select on table public.v_weekly_active_professionals to authenticated, service_role;
grant select on table public.v_weekly_completed_sessions to authenticated, service_role;
grant select on table public.v_self_service_ratio to authenticated, service_role;
grant select on table public.v_no_show_rate to authenticated, service_role;
grant select on table public.v_retention_week_4 to authenticated, service_role;
