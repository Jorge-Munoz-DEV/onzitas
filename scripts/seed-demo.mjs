import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function findSourceFile(base) {
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    resolve(base, 'index.ts'),
    resolve(base, 'index.tsx'),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

// Resolve the alias and extensionless TS imports used by the product sources so
// the demo seed reads the same brand, manifest and copy as the app.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      let candidate = null;
      if (specifier.startsWith('@/')) {
        candidate = findSourceFile(resolve(SRC_ROOT, specifier.slice(2)));
      } else if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        context.parentURL?.startsWith('file:')
      ) {
        candidate = findSourceFile(resolve(dirname(fileURLToPath(context.parentURL)), specifier));
      }
      if (candidate) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
      throw error;
    }
  },
});

const [{ BRAND }, { DEFAULT_VERTICAL_KEY, getVertical }] = await Promise.all([
  import(pathToFileURL(resolve(SRC_ROOT, 'config/brand.ts')).href),
  import(pathToFileURL(resolve(SRC_ROOT, 'verticals/registry.ts')).href),
]);
const DEMO_VERTICAL = getVertical(DEFAULT_VERTICAL_KEY);
const DEFAULT_BUSINESS_NAME = `Estudio Demo ${BRAND.name}`;
const DEFAULT_SLUG = `demo-${BRAND.slug}`;
const DEFAULT_EMAIL = `demo@${BRAND.slug}.local`;
const DEFAULT_APP_URL = 'http://localhost:3000';
const TIME_ZONE = 'America/Bogota';
const BOGOTA_OFFSET = '-05:00';

function readLocalSupabaseStatus() {
  const raw = execFileSync('pnpm', ['dlx', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
  });
  const startIdx = raw.indexOf('{');
  const endIdx = raw.lastIndexOf('}');
  if (startIdx === -1 || endIdx <= startIdx) {
    throw new Error(`No se pudo leer el estado local de Supabase: ${raw}`);
  }
  const status = JSON.parse(raw.slice(startIdx, endIdx + 1));
  return {
    apiUrl: status.API_URL,
    serviceRoleKey: status.SERVICE_ROLE_KEY,
    target: 'local Supabase',
  };
}

function resolveSupabaseConnection() {
  const apiUrl = process.env.SEED_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SEED_SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (apiUrl && serviceRoleKey) {
    return { apiUrl, serviceRoleKey, target: apiUrl };
  }
  return readLocalSupabaseStatus();
}

function unwrap(result, label) {
  if (result.error) {
    throw new Error(`${label}: ${result.error.message}`);
  }
  return result.data;
}

function bogotaDateLabel(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function localDateTime(dateLabel, timeLabel) {
  return new Date(`${dateLabel}T${timeLabel}:00${BOGOTA_OFFSET}`).toISOString();
}

function addMinutes(iso, minutes) {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

async function ensureAuthUser(admin, email) {
  const normalized = email.toLowerCase();
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      throw new Error(`Listando usuarios Auth: ${error.message}`);
    }
    const existing = data.users.find((user) => user.email?.toLowerCase() === normalized);
    if (existing) {
      return existing.id;
    }
    if (data.users.length < 1000) {
      break;
    }
    page += 1;
  }

  const created = await admin.auth.admin.createUser({
    email: normalized,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw new Error(`Creando usuario Auth demo: ${created.error?.message ?? 'sin usuario'}`);
  }
  return created.data.user.id;
}

async function resetDemoDependents(admin, businessId) {
  // Deleting sessions first cascades session_items, receipts and payments before
  // their immutability triggers can block explicit deletes.
  const tables = [
    'sessions',
    'message_log',
    'usage_events',
    'appointments',
    'queue_entries',
    'customers',
    'services',
    'working_hours',
    'time_off',
    'payment_methods',
  ];
  for (const table of tables) {
    const result = await admin.from(table).delete().eq('business_id', businessId);
    if (result.error) {
      throw new Error(`Limpiando ${table}: ${result.error.message}`);
    }
  }
}

async function seedDemoData(admin, { slug, email, appUrl, qrPath }) {
  const vertical = DEMO_VERTICAL;
  const suggestedServices = vertical.manifest.suggestedServices;
  if (suggestedServices.length === 0) {
    throw new Error(`La vertical "${vertical.manifest.key}" no define servicios sugeridos.`);
  }
  const authUserId = await ensureAuthUser(admin, email);
  const dateLabel = bogotaDateLabel();

  const existingBusiness = unwrap(
    await admin.from('businesses').select('id, uuid').eq('slug', slug).maybeSingle(),
    'Buscando negocio demo',
  );

  const businessPayload = {
    name: DEFAULT_BUSINESS_NAME,
    vertical: vertical.manifest.key,
    timezone: TIME_ZONE,
    whatsapp_phone: '+573001110100',
    address: 'Calle 85 # 15-20, Bogotá',
    lat: 4.6768,
    lng: -74.0553,
    instagram_handle: `estudio.demo.${BRAND.slug}`,
    tiktok_handle: `estudio.demo.${BRAND.slug}`,
    late_tolerance_min: 10,
    whatsapp_monthly_limit: 250,
    is_onboarding_complete: true,
  };

  let businessId;
  let businessUuid;
  if (existingBusiness) {
    businessId = existingBusiness.id;
    businessUuid = existingBusiness.uuid;
    await resetDemoDependents(admin, businessId);
    unwrap(
      await admin.from('businesses').update(businessPayload).eq('id', businessId).select('id').single(),
      'Actualizando negocio demo',
    );
  } else {
    const inserted = unwrap(
      await admin
        .from('businesses')
        .insert({ ...businessPayload, slug })
        .select('id, uuid')
        .single(),
      'Creando negocio demo',
    );
    businessId = inserted.id;
    businessUuid = inserted.uuid;
  }

  unwrap(
    await admin
      .from('professionals')
      .delete()
      .eq('business_id', businessId)
      .neq('user_id', authUserId),
    'Limpiando profesionales previos del negocio demo',
  );

  const existingProfessional = unwrap(
    await admin
      .from('professionals')
      .select('id')
      .eq('business_id', businessId)
      .maybeSingle(),
    'Buscando profesional demo',
  );

  const professionalPayload = {
    business_id: businessId,
    user_id: authUserId,
    display_name: 'Valentina Ríos',
    bio: vertical.manifest.description,
    session_target_min: vertical.manifest.defaultSessionTargetMin,
    is_active: true,
  };

  let professionalId;
  if (existingProfessional) {
    unwrap(
      await admin
        .from('professionals')
        .update(professionalPayload)
        .eq('id', existingProfessional.id),
      'Actualizando profesional demo',
    );
    professionalId = existingProfessional.id;
  } else {
    const insertedProfessional = unwrap(
      await admin
        .from('professionals')
        .insert(professionalPayload)
        .select('id')
        .single(),
      'Creando profesional demo',
    );
    professionalId = insertedProfessional.id;
  }

  const workingHours = Array.from({ length: 7 }, (_, dayOfWeek) => ({
    business_id: businessId,
    professional_id: professionalId,
    day_of_week: dayOfWeek,
    is_working: true,
    start_time: '09:00',
    end_time: '19:00',
    break_start: '13:00',
    break_end: '14:00',
  }));
  unwrap(await admin.from('working_hours').insert(workingHours), 'Insertando horario demo');

  const paymentMethods = [
    { code: 'cash', label: 'Efectivo', sort_order: 0 },
    { code: 'nequi', label: 'Nequi', sort_order: 1 },
    { code: 'daviplata', label: 'Daviplata', sort_order: 2 },
    { code: 'bancolombia', label: 'Bancolombia', sort_order: 3 },
    { code: 'bre_b', label: 'Llave Bre-B', sort_order: 4 },
  ].map((method) => ({
    ...method,
    business_id: businessId,
    is_active: true,
  }));
  unwrap(await admin.from('payment_methods').insert(paymentMethods), 'Insertando medios de pago demo');

  const serviceSpecs = suggestedServices.map((suggestion, index) => ({
    key: `service-${index}`,
    name: suggestion.name,
    price_cop: suggestion.suggestedPriceCop,
    duration_min: suggestion.durationMin,
    sort_order: index,
  }));
  const services = unwrap(
    await admin
      .from('services')
      .insert(
        serviceSpecs.map((service) => ({
          business_id: businessId,
          professional_id: professionalId,
          name: service.name,
          price_cop: service.price_cop,
          duration_min: service.duration_min,
          is_active: true,
          sort_order: service.sort_order,
        })),
      )
      .select('id, uuid, name'),
    'Insertando catálogo demo',
  );
  const serviceCatalog = serviceSpecs.map((spec, index) => ({
    ...spec,
    id: services[index].id,
    uuid: services[index].uuid,
  }));
  const serviceAt = (index) => serviceCatalog[index % serviceCatalog.length];

  const customerSpecs = [
    { name: 'Camila Torres', phone: '+573001110101', optIn: true },
    { name: 'Mateo Ramírez', phone: '+573001110102', optIn: true },
    { name: 'Sofía Herrera', phone: '+573001110103', optIn: true },
    { name: 'Daniel Gómez', phone: '+573001110104', optIn: true },
    { name: 'Valentina Cruz', phone: '+573001110105', optIn: true },
    { name: 'Andrés Salazar', phone: '+573001110106', optIn: false },
    { name: 'Laura Mendoza', phone: '+573001110107', optIn: true },
    { name: 'Julián Castro', phone: '+573001110108', optIn: true },
  ];
  const acceptedAt = localDateTime(dateLabel, '08:00');
  const customers = unwrap(
    await admin
      .from('customers')
      .insert(
        customerSpecs.map((customer) => ({
          business_id: businessId,
          full_name: customer.name,
          phone_e164: customer.phone,
          whatsapp_opt_in: customer.optIn,
          whatsapp_opt_in_at: customer.optIn ? acceptedAt : null,
          data_policy_accepted_at: acceptedAt,
        })),
      )
      .select('id, phone_e164'),
    'Insertando clientes demo',
  );
  const customerByPhone = new Map(customers.map((customer) => [customer.phone_e164, customer.id]));

  const appointmentSpecs = [
    {
      customerPhone: '+573001110101',
      serviceIndex: 0,
      startTime: '09:00',
      status: 'completada',
      origin: 'manual',
    },
    {
      customerPhone: '+573001110107',
      serviceIndex: 3,
      startTime: '11:30',
      status: 'cancelada',
      origin: 'public_web',
    },
    {
      customerPhone: '+573001110104',
      serviceIndex: 2,
      startTime: '16:00',
      status: 'confirmada',
      origin: 'public_web',
    },
    {
      customerPhone: '+573001110108',
      serviceIndex: 1,
      startTime: '17:15',
      status: 'programada',
      origin: 'public_web',
    },
  ];
  const appointmentRows = appointmentSpecs.map((appointment) => {
    const service = serviceAt(appointment.serviceIndex);
    const startsAt = localDateTime(dateLabel, appointment.startTime);
    const endsAt = addMinutes(startsAt, service.duration_min);
    return {
      business_id: businessId,
      professional_id: professionalId,
      customer_id: customerByPhone.get(appointment.customerPhone),
      starts_at: startsAt,
      ends_at: endsAt,
      total_price_cop: service.price_cop,
      total_duration_min: service.duration_min,
      status: appointment.status,
      origin: appointment.origin,
      cancelled_at: appointment.status === 'cancelada' ? localDateTime(dateLabel, '10:00') : null,
      cancellation_source: appointment.status === 'cancelada' ? 'customer' : null,
      service,
    };
  });

  const appointments = unwrap(
    await admin
      .from('appointments')
      .insert(
        appointmentRows.map(({ service: _service, ...row }) => row),
      )
      .select('id, customer_id'),
    'Insertando citas demo',
  );
  const appointmentByCustomer = new Map(appointments.map((appointment) => [appointment.customer_id, appointment.id]));

  const appointmentServiceRows = appointmentRows.map((appointment) => ({
    appointment_id: appointmentByCustomer.get(appointment.customer_id),
    service_id: appointment.service.id,
    service_name_snapshot: appointment.service.name,
    price_cop_snapshot: appointment.service.price_cop,
    duration_min_snapshot: appointment.service.duration_min,
  }));
  unwrap(await admin.from('appointment_services').insert(appointmentServiceRows), 'Insertando servicios de citas demo');

  const queueSpecs = [
    {
      customerPhone: '+573001110102',
      serviceIndex: 0,
      position: 1,
      status: 'completado',
      origin: 'qr',
    },
    {
      customerPhone: '+573001110103',
      serviceIndex: 3,
      position: 2,
      status: 'esperando',
      origin: 'public_web',
    },
    {
      customerPhone: '+573001110105',
      serviceIndex: 0,
      position: 3,
      status: 'esperando',
      origin: 'qr',
    },
    {
      customerPhone: '+573001110106',
      serviceIndex: 2,
      position: 4,
      status: 'esperando',
      origin: 'qr',
    },
  ];
  const queueEntries = unwrap(
    await admin
      .from('queue_entries')
      .insert(
        queueSpecs.map((entry) => ({
          business_id: businessId,
          professional_id: professionalId,
          customer_id: customerByPhone.get(entry.customerPhone),
          queue_date: dateLabel,
          position: entry.position,
          status: entry.status,
          origin: entry.origin,
          estimated_start_at: entry.status === 'completado' ? localDateTime(dateLabel, '10:00') : null,
        })),
      )
      .select('id, customer_id'),
    'Insertando cola demo',
  );
  const queueEntryByCustomer = new Map(queueEntries.map((entry) => [entry.customer_id, entry.id]));

  const queueServiceRows = queueSpecs.map((entry) => {
    const service = serviceAt(entry.serviceIndex);
    return {
      queue_entry_id: queueEntryByCustomer.get(customerByPhone.get(entry.customerPhone)),
      service_id: service.id,
      service_name_snapshot: service.name,
      price_cop_snapshot: service.price_cop,
      duration_min_snapshot: service.duration_min,
    };
  });
  unwrap(await admin.from('queue_entry_services').insert(queueServiceRows), 'Insertando servicios de cola demo');

  const baseService = serviceCatalog[0];
  const sessionTargetMin = vertical.manifest.defaultSessionTargetMin;
  const completedAppointmentAt = localDateTime(dateLabel, '09:00');
  const completedQueueAt = localDateTime(dateLabel, '10:00');
  const sessions = unwrap(
    await admin
      .from('sessions')
      .insert([
        {
          business_id: businessId,
          professional_id: professionalId,
          customer_id: customerByPhone.get('+573001110101'),
          appointment_id: appointmentByCustomer.get(customerByPhone.get('+573001110101')),
          queue_entry_id: null,
          started_at: completedAppointmentAt,
          ended_at: addMinutes(completedAppointmentAt, sessionTargetMin),
          target_duration_min: sessionTargetMin,
          duration_sec: sessionTargetMin * 60,
          arrival_delay_sec: 0,
        },
        {
          business_id: businessId,
          professional_id: professionalId,
          customer_id: customerByPhone.get('+573001110102'),
          appointment_id: null,
          queue_entry_id: queueEntryByCustomer.get(customerByPhone.get('+573001110102')),
          started_at: completedQueueAt,
          ended_at: addMinutes(completedQueueAt, sessionTargetMin),
          target_duration_min: sessionTargetMin,
          duration_sec: sessionTargetMin * 60,
          arrival_delay_sec: null,
        },
      ])
      .select('id, customer_id'),
    'Insertando sesiones completadas demo',
  );

  const sessionItems = sessions.map((session) => ({
    session_id: session.id,
    service_id: baseService.id,
    service_name_snapshot: baseService.name,
    unit_price_cop: baseService.price_cop,
    planned_duration_min: baseService.duration_min,
    quantity: 1,
    is_extra: false,
  }));
  unwrap(await admin.from('session_items').insert(sessionItems), 'Insertando items de sesiones demo');

  const receipts = unwrap(
    await admin
      .from('receipts')
      .insert(
        sessions.map((session) => ({
          session_id: session.id,
          business_id: businessId,
          professional_id: professionalId,
          customer_id: session.customer_id,
          subtotal_cop: baseService.price_cop,
          status: 'confirmado_recibido',
        })),
      )
      .select('id, session_id'),
    'Insertando recibos demo',
  );
  const receiptByCustomer = new Map(
    receipts.map((receipt) => {
      const session = sessions.find((row) => row.id === receipt.session_id);
      return [session.customer_id, receipt.id];
    }),
  );

  const paymentMethodsByCode = new Map(
    unwrap(
      await admin.from('payment_methods').select('id, code').eq('business_id', businessId),
      'Leyendo medios de pago demo',
    ).map((method) => [method.code, method.id]),
  );

  const payments = [
    {
      receipt_id: receiptByCustomer.get(customerByPhone.get('+573001110101')),
      business_id: businessId,
      payment_method_id: paymentMethodsByCode.get('cash'),
      amount_cop: baseService.price_cop,
      tip_cop: 5000,
      confirmed_by_professional_id: professionalId,
      confirmed_at: localDateTime(dateLabel, '09:47'),
    },
    {
      receipt_id: receiptByCustomer.get(customerByPhone.get('+573001110102')),
      business_id: businessId,
      payment_method_id: paymentMethodsByCode.get('nequi'),
      amount_cop: baseService.price_cop,
      tip_cop: 0,
      confirmed_by_professional_id: professionalId,
      confirmed_at: localDateTime(dateLabel, '10:48'),
    },
  ];
  unwrap(await admin.from('payments').insert(payments), 'Insertando pagos demo');

  unwrap(
    await admin
      .from('customers')
      .update({ last_completed_session_at: localDateTime(dateLabel, '09:45') })
      .eq('id', customerByPhone.get('+573001110101')),
    'Actualizando última visita demo 1',
  );
  unwrap(
    await admin
      .from('customers')
      .update({ last_completed_session_at: localDateTime(dateLabel, '10:45') })
      .eq('id', customerByPhone.get('+573001110102')),
    'Actualizando última visita demo 2',
  );

  const queueUrl = `${appUrl.replace(/\/$/, '')}/${slug}/cola?origin=qr`;
  await mkdir(dirname(qrPath), { recursive: true });
  await QRCode.toFile(qrPath, queueUrl, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 512,
    color: { dark: '#111111', light: '#FFFFFF' },
  });

  return {
    slug,
    businessName: businessPayload.name,
    businessUuid,
    email,
    queueUrl,
    qrPath,
    counts: {
      services: serviceSpecs.length,
      appointments: appointmentSpecs.length,
      waitingQueue: queueSpecs.filter((entry) => entry.status === 'esperando').length,
      completedSessions: sessions.length,
      payments: payments.length,
    },
  };
}

const isCliRun =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isCliRun) {
  const connection = resolveSupabaseConnection();
  const admin = createClient(connection.apiUrl, connection.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const slug = process.env.SEED_SLUG?.trim() || DEFAULT_SLUG;
  const email = process.env.SEED_EMAIL?.trim() || DEFAULT_EMAIL;
  const appUrl = process.env.SEED_APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_APP_URL;
  const qrPath = resolve(process.cwd(), process.env.SEED_QR_PATH?.trim() || 'public/demo-qr.png');

  const result = await seedDemoData(admin, { slug, email, appUrl, qrPath });
  console.log(`Demo ${BRAND.name} sembrada en ${connection.target}:`);
  console.log(`- Negocio: ${result.businessName} (/${result.slug})`);
  console.log(`- Acceso al panel: /login con ${result.email}`);
  console.log(`- QR de fila: ${result.queueUrl} -> ${result.qrPath}`);
  console.log(
    `- Datos: ${result.counts.services} servicios, ${result.counts.appointments} citas del día, ` +
      `${result.counts.waitingQueue} clientes en cola, ${result.counts.completedSessions} sesiones completadas ` +
      `con ${result.counts.payments} pagos.`,
  );
}
