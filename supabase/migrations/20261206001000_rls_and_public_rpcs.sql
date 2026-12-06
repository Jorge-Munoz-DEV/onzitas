-- Tenant isolation and the narrow public API. Public callers never receive
-- direct table privileges; public data is projected through slug-based RPCs.
create or replace function public.owns_business(target_business_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.professionals p
    where p.business_id = target_business_id and p.user_id = (select auth.uid())
  );
$$;

revoke all on function public.owns_business(bigint) from public, anon;
grant execute on function public.owns_business(bigint) to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'businesses', 'professionals', 'services', 'working_hours', 'time_off',
    'customers', 'appointments', 'appointment_services', 'queue_entries',
    'queue_entry_services', 'sessions', 'session_items', 'payment_methods',
    'receipts', 'payments', 'message_log', 'usage_events'
  ] loop
    execute format('revoke all on table public.%I from anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', table_name);
    execute format('create policy tenant_access on public.%I for all to authenticated using (true) with check (true)', table_name);
  end loop;
end;
$$;

-- Policies are explicit per table so child rows inherit ownership only from
-- their parent, and a client cannot forge a different business_id.
drop policy tenant_access on public.businesses;
create policy business_owner_access on public.businesses for all to authenticated
  using (public.owns_business(id)) with check (public.owns_business(id));

drop policy tenant_access on public.professionals;
create policy professional_owner_access on public.professionals for all to authenticated
  using (public.owns_business(business_id)) with check (public.owns_business(business_id));

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'services', 'working_hours', 'time_off', 'customers', 'appointments',
    'queue_entries', 'sessions', 'payment_methods', 'receipts', 'payments',
    'message_log', 'usage_events'
  ] loop
    execute format('drop policy tenant_access on public.%I', table_name);
    execute format(
      'create policy tenant_access on public.%I for all to authenticated using (public.owns_business(business_id)) with check (public.owns_business(business_id))',
      table_name
    );
  end loop;
end;
$$;

drop policy tenant_access on public.appointment_services;
create policy tenant_access on public.appointment_services for all to authenticated
  using (exists (select 1 from public.appointments a where a.id = appointment_id and public.owns_business(a.business_id)))
  with check (exists (select 1 from public.appointments a where a.id = appointment_id and public.owns_business(a.business_id)));

drop policy tenant_access on public.queue_entry_services;
create policy tenant_access on public.queue_entry_services for all to authenticated
  using (exists (select 1 from public.queue_entries q where q.id = queue_entry_id and public.owns_business(q.business_id)))
  with check (exists (select 1 from public.queue_entries q where q.id = queue_entry_id and public.owns_business(q.business_id)));

drop policy tenant_access on public.session_items;
create policy tenant_access on public.session_items for all to authenticated
  using (exists (select 1 from public.sessions s where s.id = session_id and public.owns_business(s.business_id)))
  with check (exists (select 1 from public.sessions s where s.id = session_id and public.owns_business(s.business_id)));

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
    'professional', jsonb_build_object(
      'uuid', p.uuid, 'display_name', p.display_name, 'bio', p.bio,
      'avatar_storage_path', p.avatar_storage_path,
      'gallery_storage_paths', p.gallery_storage_paths
    ),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object(
        'uuid', s.uuid, 'name', s.name, 'price_cop', s.price_cop,
        'duration_min', s.duration_min, 'photo_storage_path', s.photo_storage_path,
        'sort_order', s.sort_order
      ) order by s.sort_order, s.id)
      from public.services s where s.business_id = b.id and s.is_active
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
  if p_access_token !~ '^[0-9a-f]{32}$' then return null; end if;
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
  if p_access_token !~ '^[0-9a-f]{32}$' then return false; end if;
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
  if p_access_token !~ '^[0-9a-f]{32}$' then return false; end if;
  update public.queue_entries set status = 'cancelado'
  where access_token = p_access_token and status in ('esperando', 'llamado');
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function public.get_public_business(text) from public;
revoke all on function public.get_token_status(text) from public;
revoke all on function public.cancel_appointment(text) from public;
revoke all on function public.leave_queue(text) from public;
grant execute on function public.get_public_business(text) to anon, authenticated;
grant execute on function public.get_token_status(text) to anon, authenticated;
grant execute on function public.cancel_appointment(text) to anon, authenticated;
grant execute on function public.leave_queue(text) to anon, authenticated;

-- Prevent sequential IDs and private rows from being exposed through table APIs.
revoke all on all tables in schema public from anon;
grant usage on schema public to anon, authenticated;
grant usage, select on all sequences in schema public to authenticated;
