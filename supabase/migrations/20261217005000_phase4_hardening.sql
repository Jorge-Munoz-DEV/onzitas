-- Phase 4 blind-review hardening (Media/Baja findings):
-- 1. Defense in depth: revoke direct DML privileges (INSERT/UPDATE/DELETE) from
--    authenticated and anon on session_items, receipts, and payments so all
--    client mutations go exclusively through SECURITY DEFINER domain RPCs.
-- 2. Align v_retention_week_4 with business_id index filters and local calendar
--    days (+28..+34 days in business timezone).

-- 1. Keep SELECT (protected by RLS owns_business) for authenticated, revoke direct DML.
revoke insert, update, delete on table public.session_items from anon, authenticated;
revoke insert, update, delete on table public.receipts from anon, authenticated;
revoke insert, update, delete on table public.payments from anon, authenticated;

-- 2. Align v_retention_week_4 with business_id predicates and local calendar day
--    window [+28d, +35d) in each business timezone.
create or replace view public.v_retention_week_4
with (security_invoker = true) as
with first_sessions as (
  select
    s.business_id,
    s.professional_id,
    min(s.ended_at) as first_completed_session_at,
    (min(s.ended_at) at time zone b.timezone)::date as first_local_date,
    b.timezone as business_timezone
  from public.sessions s
  join public.businesses b on b.id = s.business_id
  where s.ended_at is not null
  group by s.business_id, s.professional_id, b.timezone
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
    where s2.business_id = fs.business_id
      and s2.professional_id = fs.professional_id
      and s2.ended_at is not null
      and (s2.ended_at at time zone fs.business_timezone)::date >= fs.first_local_date + 28
      and (s2.ended_at at time zone fs.business_timezone)::date < fs.first_local_date + 35
  ) as week_4_completed_sessions_count,
  (
    select count(*)::bigint
    from public.usage_events ue
    where ue.business_id = fs.business_id
      and ue.professional_id = fs.professional_id
      and ue.origin in ('panel', 'manual')
      and (ue.created_at at time zone fs.business_timezone)::date >= fs.first_local_date + 28
      and (ue.created_at at time zone fs.business_timezone)::date < fs.first_local_date + 35
  ) as week_4_activity_events_count,
  (
    exists (
      select 1
      from public.sessions s2
      where s2.business_id = fs.business_id
        and s2.professional_id = fs.professional_id
        and s2.ended_at is not null
        and (s2.ended_at at time zone fs.business_timezone)::date >= fs.first_local_date + 28
        and (s2.ended_at at time zone fs.business_timezone)::date < fs.first_local_date + 35
    )
    or exists (
      select 1
      from public.usage_events ue
      where ue.business_id = fs.business_id
        and ue.professional_id = fs.professional_id
        and ue.origin in ('panel', 'manual')
        and (ue.created_at at time zone fs.business_timezone)::date >= fs.first_local_date + 28
        and (ue.created_at at time zone fs.business_timezone)::date < fs.first_local_date + 35
    )
  ) as retained_week_4
from first_sessions fs
join public.businesses b on b.id = fs.business_id
join public.professionals p on p.id = fs.professional_id;
