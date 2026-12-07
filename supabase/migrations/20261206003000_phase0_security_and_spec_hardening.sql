-- Phase 0 security & specification hardening migration (audit findings C-1, A-1, M-1, M-2, B-1, B-4).

-- 1. Composite unique keys (business_id, id) to anchor same-tenant foreign keys (C-1)
alter table public.professionals add constraint professionals_business_id_id_key unique (business_id, id);
alter table public.services add constraint services_business_id_id_key unique (business_id, id);
alter table public.customers add constraint customers_business_id_id_key unique (business_id, id);
alter table public.appointments add constraint appointments_business_id_id_key unique (business_id, id);
alter table public.queue_entries add constraint queue_entries_business_id_id_key unique (business_id, id);
alter table public.sessions add constraint sessions_business_id_id_key unique (business_id, id);
alter table public.payment_methods add constraint payment_methods_business_id_id_key unique (business_id, id);
alter table public.receipts add constraint receipts_business_id_id_key unique (business_id, id);

-- 2. Replace single-column entity FKs with composite tenant-isolated FKs (C-1)
alter table public.services
  drop constraint services_professional_id_fkey,
  add constraint services_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade;

alter table public.working_hours
  drop constraint working_hours_professional_id_fkey,
  add constraint working_hours_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade;

alter table public.time_off
  drop constraint time_off_professional_id_fkey,
  add constraint time_off_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade;

alter table public.appointments
  drop constraint appointments_professional_id_fkey,
  drop constraint appointments_customer_id_fkey,
  add constraint appointments_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade,
  add constraint appointments_business_customer_fkey
    foreign key (business_id, customer_id) references public.customers(business_id, id) on delete restrict;

alter table public.queue_entries
  drop constraint queue_entries_professional_id_fkey,
  drop constraint queue_entries_customer_id_fkey,
  add constraint queue_entries_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade,
  add constraint queue_entries_business_customer_fkey
    foreign key (business_id, customer_id) references public.customers(business_id, id) on delete restrict;

alter table public.sessions
  drop constraint sessions_professional_id_fkey,
  drop constraint sessions_customer_id_fkey,
  drop constraint sessions_appointment_id_fkey,
  drop constraint sessions_queue_entry_id_fkey,
  add constraint sessions_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade,
  add constraint sessions_business_customer_fkey
    foreign key (business_id, customer_id) references public.customers(business_id, id) on delete restrict,
  add constraint sessions_business_appointment_fkey
    foreign key (business_id, appointment_id) references public.appointments(business_id, id) on delete set null (appointment_id),
  add constraint sessions_business_queue_entry_fkey
    foreign key (business_id, queue_entry_id) references public.queue_entries(business_id, id) on delete set null (queue_entry_id);

alter table public.receipts
  drop constraint receipts_session_id_fkey,
  drop constraint receipts_professional_id_fkey,
  drop constraint receipts_customer_id_fkey,
  add constraint receipts_business_session_fkey
    foreign key (business_id, session_id) references public.sessions(business_id, id) on delete cascade,
  add constraint receipts_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete cascade,
  add constraint receipts_business_customer_fkey
    foreign key (business_id, customer_id) references public.customers(business_id, id) on delete restrict;

alter table public.payments
  drop constraint payments_receipt_id_fkey,
  drop constraint payments_payment_method_id_fkey,
  drop constraint payments_confirmed_by_professional_id_fkey,
  add constraint payments_business_receipt_fkey
    foreign key (business_id, receipt_id) references public.receipts(business_id, id) on delete cascade,
  add constraint payments_business_payment_method_fkey
    foreign key (business_id, payment_method_id) references public.payment_methods(business_id, id) on delete restrict,
  add constraint payments_business_confirmed_by_fkey
    foreign key (business_id, confirmed_by_professional_id) references public.professionals(business_id, id) on delete restrict;

alter table public.message_log
  drop constraint message_log_customer_id_fkey,
  add constraint message_log_business_customer_fkey
    foreign key (business_id, customer_id) references public.customers(business_id, id) on delete cascade;

alter table public.usage_events
  drop constraint usage_events_professional_id_fkey,
  add constraint usage_events_business_professional_fkey
    foreign key (business_id, professional_id) references public.professionals(business_id, id) on delete set null (professional_id);

-- Enforce same-tenant service_id on child item tables without altering SPEC columns (C-1)
create or replace function public.enforce_child_service_same_business()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  parent_business_id bigint;
  target_service_business_id bigint;
begin
  if new.service_id is null then
    return new;
  end if;

  select s.business_id into target_service_business_id
  from public.services s
  where s.id = new.service_id;

  if tg_table_name = 'appointment_services' then
    select a.business_id into parent_business_id from public.appointments a where a.id = new.appointment_id;
  elsif tg_table_name = 'queue_entry_services' then
    select q.business_id into parent_business_id from public.queue_entries q where q.id = new.queue_entry_id;
  elsif tg_table_name = 'session_items' then
    select ses.business_id into parent_business_id from public.sessions ses where ses.id = new.session_id;
  end if;

  if parent_business_id is null or target_service_business_id is distinct from parent_business_id then
    raise exception 'Cross-tenant service reference is forbidden' using errcode = '23503';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_child_service_same_business() from public, anon, authenticated;

create trigger enforce_appointment_service_tenant
  before insert or update on public.appointment_services
  for each row execute function public.enforce_child_service_same_business();

create trigger enforce_queue_entry_service_tenant
  before insert or update on public.queue_entry_services
  for each row execute function public.enforce_child_service_same_business();

create trigger enforce_session_item_service_tenant
  before insert or update on public.session_items
  for each row execute function public.enforce_child_service_same_business();

-- 3. Harden professionals RLS so user_id cannot be reassigned to another auth user (A-1)
drop policy professional_owner_access on public.professionals;
create policy professional_owner_access
  on public.professionals
  for all
  to authenticated
  using (public.owns_business(business_id) and user_id = (select auth.uid()))
  with check (public.owns_business(business_id) and user_id = (select auth.uid()));

-- 4. Tenant-scope message_log dedupe_key uniqueness (M-2)
alter table public.message_log
  drop constraint message_log_dedupe_key_key,
  add constraint message_log_business_dedupe_key_key unique (business_id, dedupe_key);

-- 5. Add explicit SPEC §15 performance and RLS indexes (M-1)
create index if not exists idx_appointments_professional_starts
  on public.appointments (professional_id, starts_at);
create index if not exists idx_queue_entries_professional_date_status
  on public.queue_entries (professional_id, queue_date, status);
create index if not exists idx_message_log_business_month_status
  on public.message_log (business_id, billing_month, status);
create index if not exists idx_usage_events_business_type_created
  on public.usage_events (business_id, event_type, created_at desc);
create index if not exists idx_working_hours_business on public.working_hours (business_id);
create index if not exists idx_time_off_business on public.time_off (business_id);
create index if not exists idx_queue_entries_business on public.queue_entries (business_id);
create index if not exists idx_sessions_business on public.sessions (business_id);
create index if not exists idx_receipts_business on public.receipts (business_id);
create index if not exists idx_payments_business on public.payments (business_id);

-- 6. Enrich get_public_business with social handles & working_hours (B-1) and allow >= 32 hex tokens (B-4)
create or replace function public.get_public_business(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'uuid', b.uuid,
    'slug', b.slug,
    'name', b.name,
    'vertical', b.vertical,
    'timezone', b.timezone,
    'address', b.address,
    'lat', b.lat,
    'lng', b.lng,
    'instagram_handle', b.instagram_handle,
    'tiktok_handle', b.tiktok_handle,
    'professional', jsonb_build_object(
      'uuid', p.uuid,
      'display_name', p.display_name,
      'bio', p.bio,
      'avatar_storage_path', p.avatar_storage_path,
      'gallery_storage_paths', p.gallery_storage_paths
    ),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'uuid', s.uuid,
        'name', s.name,
        'price_cop', s.price_cop,
        'duration_min', s.duration_min,
        'photo_storage_path', s.photo_storage_path,
        'sort_order', s.sort_order
      ) order by s.sort_order, s.id)
      from public.services s
      where s.business_id = b.id and s.is_active
    ), '[]'::jsonb),
    'working_hours', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_of_week', wh.day_of_week,
        'is_working', wh.is_working,
        'start_time', wh.start_time,
        'end_time', wh.end_time,
        'break_start', wh.break_start,
        'break_end', wh.break_end
      ) order by wh.day_of_week)
      from public.working_hours wh
      where wh.professional_id = p.id
    ), '[]'::jsonb)
  )
  from public.businesses b
  join public.professionals p on p.business_id = b.id and p.is_active
  where b.slug = p_slug and b.is_onboarding_complete;
$$;

create or replace function public.get_token_status(p_access_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare result jsonb;
begin
  if p_access_token !~ '^[0-9a-f]{32,128}$' then return null; end if;
  select jsonb_build_object(
    'type', 'appointment', 'uuid', a.uuid, 'status', a.status,
    'starts_at', a.starts_at, 'ends_at', a.ends_at,
    'business', b.name, 'customer_name', c.full_name,
    'services', coalesce((select jsonb_agg(jsonb_build_object(
      'name', aps.service_name_snapshot, 'price_cop', aps.price_cop_snapshot,
      'duration_min', aps.duration_min_snapshot
    ) order by aps.id) from public.appointment_services aps where aps.appointment_id = a.id), '[]'::jsonb)
  ) into result
  from public.appointments a join public.businesses b on b.id = a.business_id
  join public.customers c on c.id = a.customer_id where a.access_token = p_access_token;
  if result is not null then return result; end if;
  select jsonb_build_object(
    'type', 'queue', 'uuid', q.uuid, 'status', q.status, 'position', q.position,
    'queue_date', q.queue_date, 'estimated_start_at', q.estimated_start_at,
    'business', b.name, 'customer_name', c.full_name
  ) into result
  from public.queue_entries q join public.businesses b on b.id = q.business_id
  join public.customers c on c.id = q.customer_id where q.access_token = p_access_token;
  return result;
end;
$$;

create or replace function public.cancel_appointment(p_access_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare affected integer;
begin
  if p_access_token !~ '^[0-9a-f]{32,128}$' then return false; end if;
  update public.appointments
  set status = 'cancelada', cancelled_at = now(), cancellation_source = 'customer'
  where access_token = p_access_token
    and status in ('programada', 'confirmada')
    and starts_at > now() + interval '60 minutes';
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

create or replace function public.leave_queue(p_access_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare affected integer;
begin
  if p_access_token !~ '^[0-9a-f]{32,128}$' then return false; end if;
  update public.queue_entries set status = 'cancelado'
  where access_token = p_access_token and status in ('esperando', 'llamado');
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

-- 7. Tighten Storage object path validation to `<business_uuid>/(avatar|gallery|services)/<filename>` (B-4)
create or replace function public.is_valid_business_media_object_name(object_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select object_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(avatar|gallery|services)/[A-Za-z0-9._-]+$';
$$;

drop policy if exists public_media_tenant_insert on storage.objects;
create policy public_media_tenant_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'public-media'
    and public.is_valid_business_media_object_name(name)
    and public.owns_business_uuid(split_part(name, '/', 1))
  );

drop policy if exists public_media_tenant_update on storage.objects;
create policy public_media_tenant_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'public-media'
    and public.owns_business_uuid(split_part(name, '/', 1))
  )
  with check (
    bucket_id = 'public-media'
    and public.is_valid_business_media_object_name(name)
    and public.owns_business_uuid(split_part(name, '/', 1))
  );

drop policy if exists public_media_tenant_delete on storage.objects;
create policy public_media_tenant_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'public-media'
    and public.is_valid_business_media_object_name(name)
    and public.owns_business_uuid(split_part(name, '/', 1))
  );
