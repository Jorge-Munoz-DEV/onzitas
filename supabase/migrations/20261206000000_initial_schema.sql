create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

set search_path = public, extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.businesses (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  slug text not null unique check (
    char_length(slug) between 3 and 40
    and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    and slug not in (
      'login', 'onboarding', 'app', 'hoy', 'agenda', 'servicios', 'perfil',
      'api', 't', 'admin', 'privacy', 'terms', 'manifest-webmanifest',
      'reservar', 'cola', 'auth', 'callback', '_next', 'favicon-ico'
    )
  ),
  name text not null,
  vertical text not null default 'barber',
  timezone text not null default 'America/Bogota',
  whatsapp_phone text check (whatsapp_phone is null or whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'),
  address text,
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  instagram_handle text,
  tiktok_handle text,
  late_tolerance_min integer not null default 10 check (late_tolerance_min >= 0),
  whatsapp_monthly_limit integer not null default 250 check (whatsapp_monthly_limit >= 0),
  is_onboarding_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.professionals (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  business_id bigint not null unique references public.businesses(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null,
  bio text,
  avatar_storage_path text,
  gallery_storage_paths text[] not null default '{}',
  session_target_min integer not null default 45 check (session_target_min > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.services (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  name text not null,
  price_cop integer not null check (price_cop >= 0),
  duration_min integer not null check (duration_min between 5 and 480),
  photo_storage_path text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.working_hours (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  is_working boolean not null default true,
  start_time time not null,
  end_time time not null,
  break_start time,
  break_end time,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (professional_id, day_of_week),
  check (end_time > start_time),
  check (
    (break_start is null and break_end is null)
    or (break_start is not null and break_end is not null
      and break_start >= start_time and break_end <= end_time and break_end > break_start)
  )
);

create table public.time_off (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.customers (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  business_id bigint not null references public.businesses(id) on delete cascade,
  full_name text not null,
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  whatsapp_opt_in boolean not null default false,
  whatsapp_opt_in_at timestamptz,
  whatsapp_opted_out_at timestamptz,
  data_policy_accepted_at timestamptz,
  last_completed_session_at timestamptz,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, phone_e164)
);

create table public.appointments (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  access_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  total_price_cop integer not null check (total_price_cop >= 0),
  total_duration_min integer not null check (total_duration_min > 0),
  status text not null check (status in ('programada', 'confirmada', 'en_curso', 'completada', 'cancelada', 'no_asistio')),
  origin text not null check (origin in ('public_web', 'manual')),
  cancelled_at timestamptz,
  cancellation_source text check (cancellation_source in ('customer', 'professional')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  exclude using gist (
    professional_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('programada', 'confirmada', 'en_curso'))
);

create table public.appointment_services (
  id bigint generated always as identity primary key,
  appointment_id bigint not null references public.appointments(id) on delete cascade,
  service_id bigint not null references public.services(id) on delete restrict,
  service_name_snapshot text not null,
  price_cop_snapshot integer not null check (price_cop_snapshot >= 0),
  duration_min_snapshot integer not null check (duration_min_snapshot > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (appointment_id, service_id)
);

create table public.queue_entries (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  access_token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete restrict,
  queue_date date not null,
  position integer not null check (position > 0),
  estimated_start_at timestamptz,
  manual_offset_min integer not null default 0,
  status text not null check (status in ('esperando', 'llamado', 'en_curso', 'completado', 'ausente', 'cancelado')),
  origin text not null check (origin in ('qr', 'public_web', 'manual')),
  called_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index idx_queue_unique_active_customer_per_day
  on public.queue_entries (professional_id, customer_id, queue_date)
  where status in ('esperando', 'llamado', 'en_curso');

create table public.queue_entry_services (
  id bigint generated always as identity primary key,
  queue_entry_id bigint not null references public.queue_entries(id) on delete cascade,
  service_id bigint not null references public.services(id) on delete restrict,
  service_name_snapshot text not null,
  price_cop_snapshot integer not null check (price_cop_snapshot >= 0),
  duration_min_snapshot integer not null check (duration_min_snapshot > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.sessions (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete restrict,
  appointment_id bigint unique references public.appointments(id) on delete set null,
  queue_entry_id bigint unique references public.queue_entries(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  target_duration_min integer not null default 45 check (target_duration_min > 0),
  duration_sec integer check (duration_sec is null or duration_sec >= 0),
  arrival_delay_sec integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (appointment_id is null or queue_entry_id is null)
);

create unique index idx_sessions_one_active_per_professional
  on public.sessions (professional_id) where ended_at is null;

create table public.session_items (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.sessions(id) on delete cascade,
  service_id bigint references public.services(id) on delete set null,
  service_name_snapshot text not null,
  unit_price_cop integer not null check (unit_price_cop >= 0),
  planned_duration_min integer not null check (planned_duration_min > 0),
  quantity integer not null default 1 check (quantity > 0),
  is_extra boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payment_methods (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  code text not null,
  label text not null,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, code)
);

create table public.receipts (
  id bigint generated always as identity primary key,
  uuid uuid not null unique default gen_random_uuid(),
  session_id bigint not null unique references public.sessions(id) on delete cascade,
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint not null references public.professionals(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete restrict,
  subtotal_cop integer not null check (subtotal_cop >= 0),
  status text not null check (status in ('pendiente', 'confirmado_recibido')),
  whatsapp_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id bigint generated always as identity primary key,
  receipt_id bigint not null unique references public.receipts(id) on delete cascade,
  business_id bigint not null references public.businesses(id) on delete cascade,
  payment_method_id bigint not null references public.payment_methods(id) on delete restrict,
  amount_cop integer not null check (amount_cop >= 0),
  tip_cop integer not null default 0 check (tip_cop >= 0),
  confirmed_by_professional_id bigint not null references public.professionals(id) on delete restrict,
  confirmed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.message_log (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  customer_id bigint not null references public.customers(id) on delete cascade,
  template_key text not null check (template_key in ('booking_confirmation', 'appointment_reminder', 'queue_turn_near', 'slot_available', 'reactivation', 'receipt_summary')),
  provider text not null check (provider in ('simulator', 'whatsapp_cloud')),
  status text not null check (status in ('queued', 'sent', 'simulated', 'blocked_limit', 'blocked_opt_out', 'blocked_quiet_hours', 'failed')),
  dedupe_key text not null unique,
  rendered_body text not null,
  billing_month text not null check (billing_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.usage_events (
  id bigint generated always as identity primary key,
  business_id bigint not null references public.businesses(id) on delete cascade,
  professional_id bigint references public.professionals(id) on delete set null,
  event_type text not null check (event_type in ('onboarding_completed', 'booking_created', 'queue_joined', 'session_started', 'session_completed', 'payment_recorded', 'appointment_cancelled', 'appointment_no_show')),
  origin text check (origin in ('public_web', 'qr', 'manual', 'panel')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_services_business_active_sort on public.services (business_id, is_active, sort_order);
create index idx_time_off_professional_range on public.time_off (professional_id, starts_at, ends_at);
create index idx_appointments_business_starts on public.appointments (business_id, starts_at);
create index idx_appointments_customer_status on public.appointments (customer_id, status, starts_at);
create index idx_queue_entries_professional_date_position on public.queue_entries (professional_id, queue_date, position);
create index idx_sessions_professional_started on public.sessions (professional_id, started_at desc);
create index idx_message_log_business_billing_month on public.message_log (business_id, billing_month);
create index idx_usage_events_business_created on public.usage_events (business_id, created_at desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'businesses', 'professionals', 'services', 'working_hours', 'time_off', 'customers',
    'appointments', 'appointment_services', 'queue_entries', 'queue_entry_services',
    'sessions', 'session_items', 'payment_methods', 'receipts', 'payments', 'message_log', 'usage_events'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      table_name
    );
  end loop;
end;
$$;
