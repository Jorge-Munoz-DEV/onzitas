import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDailyAgendaTimeline,
  getZonedDateLabel,
  getZonedDayUtcBounds,
  mapManualBookingRpcResponse,
  mapPanelAppointmentStatusRpcResponse,
  mapRescheduleAppointmentRpcResponse,
  normalizePhoneToE164,
  resolveSelectedAgendaDate,
  zonedDateTimeToUtcIso,
  type AgendaActiveServiceOption,
  type AgendaAppointmentRecord,
  type AgendaAppointmentServiceSnapshot,
  type AgendaTimeOffRecord,
  type Clock,
  type DailyAgendaTimeline,
  type ManualBookingResult,
  type PanelAppointmentStatusResult,
  type RescheduleAppointmentResult,
  type WorkingHoursDay,
} from '@/core';
import {
  agendaActiveServiceRowsSchema,
  agendaAppointmentRowsSchema,
  agendaAppointmentServiceRowsSchema,
  agendaCustomerRowsSchema,
  agendaTimeOffRowsSchema,
  agendaWorkingHoursRowsSchema,
  manualAppointmentSubmissionSchema,
  panelAppointmentStatusSubmissionSchema,
  rescheduleAppointmentSubmissionSchema,
} from './daily-agenda-schema';

export interface LoadedDailyAgenda {
  readonly nowIso: string;
  readonly timeZone: string;
  readonly todayDate: string;
  readonly selectedDate: string;
  readonly activeServices: readonly AgendaActiveServiceOption[];
  readonly timeline: DailyAgendaTimeline;
  readonly upcomingTimeOff: readonly AgendaTimeOffRecord[];
}

export interface OwnedAgendaTenant {
  readonly businessId: number;
  readonly professionalId: number;
  readonly slug: string;
  readonly timeZone: string;
}

/**
 * Loads the authenticated professional's daily agenda in `tenant.timeZone` (`America/Bogota` in v1)
 * and strips internal sequential IDs before returning domain DTOs to UI layers.
 */
export async function loadProfessionalDailyAgenda(
  supabase: SupabaseClient,
  clock: Clock,
  tenant: OwnedAgendaTenant,
  requestedDate?: string | null,
): Promise<LoadedDailyAgenda> {
  const nowIso = clock.now().toISOString();
  const todayDate = getZonedDateLabel(nowIso, tenant.timeZone);
  const selectedDate = resolveSelectedAgendaDate(requestedDate, todayDate);
  const bounds = getZonedDayUtcBounds(selectedDate, tenant.timeZone);
  if (!bounds) {
    throw new Error('No se pudo resolver el rango horario del día seleccionado.');
  }

  const [
    workingHoursRes,
    activeServicesRes,
    appointmentsRes,
    dayTimeOffRes,
    upcomingTimeOffRes,
  ] = await Promise.all([
    supabase
      .from('working_hours')
      .select('day_of_week, is_working, start_time, end_time, break_start, break_end')
      .eq('professional_id', tenant.professionalId)
      .order('day_of_week', { ascending: true }),
    supabase
      .from('services')
      .select('uuid, name, price_cop, duration_min, sort_order')
      .eq('business_id', tenant.businessId)
      .eq('professional_id', tenant.professionalId)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('appointments')
      .select(
        'id, uuid, customer_id, starts_at, ends_at, total_price_cop, total_duration_min, status, origin',
      )
      .eq('professional_id', tenant.professionalId)
      .lt('starts_at', bounds.endsAt)
      .gt('ends_at', bounds.startsAt)
      .order('starts_at', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('time_off')
      .select('uuid, starts_at, ends_at, reason')
      .eq('professional_id', tenant.professionalId)
      .lt('starts_at', bounds.endsAt)
      .gt('ends_at', bounds.startsAt)
      .order('starts_at', { ascending: true }),
    supabase
      .from('time_off')
      .select('uuid, starts_at, ends_at, reason')
      .eq('professional_id', tenant.professionalId)
      .gte('ends_at', nowIso)
      .order('starts_at', { ascending: true })
      .limit(20),
  ]);

  const parsedHours = workingHoursRes.error
    ? null
    : agendaWorkingHoursRowsSchema.safeParse(workingHoursRes.data);
  if (!parsedHours?.success) {
    throw new Error('No se pudo cargar el horario semanal del negocio.');
  }

  const parsedServices = activeServicesRes.error
    ? null
    : agendaActiveServiceRowsSchema.safeParse(activeServicesRes.data);
  if (!parsedServices?.success) {
    throw new Error('No se pudieron cargar los servicios activos.');
  }

  const parsedAppointments = appointmentsRes.error
    ? null
    : agendaAppointmentRowsSchema.safeParse(appointmentsRes.data);
  if (!parsedAppointments?.success) {
    throw new Error('No se pudieron cargar las citas del día.');
  }

  const parsedDayTimeOff = dayTimeOffRes.error
    ? null
    : agendaTimeOffRowsSchema.safeParse(dayTimeOffRes.data);
  if (!parsedDayTimeOff?.success) {
    throw new Error('No se pudieron cargar los bloqueos del día.');
  }

  const parsedUpcomingTimeOff = upcomingTimeOffRes.error
    ? null
    : agendaTimeOffRowsSchema.safeParse(upcomingTimeOffRes.data);
  if (!parsedUpcomingTimeOff?.success) {
    throw new Error('No se pudieron cargar los próximos bloqueos.');
  }

  const appointmentRows = parsedAppointments.data;
  const customerById = new Map<number, { readonly fullName: string; readonly phoneE164: string }>();
  const servicesByAppointmentId = new Map<number, AgendaAppointmentServiceSnapshot[]>();

  if (appointmentRows.length > 0) {
    const customerIds = Array.from(new Set(appointmentRows.map((row) => row.customer_id)));
    const appointmentIds = appointmentRows.map((row) => row.id);

    const [customersRes, itemServicesRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id, full_name, phone_e164')
        .eq('business_id', tenant.businessId)
        .in('id', customerIds),
      supabase
        .from('appointment_services')
        .select('appointment_id, service_name_snapshot, price_cop_snapshot, duration_min_snapshot')
        .in('appointment_id', appointmentIds)
        .order('id', { ascending: true }),
    ]);

    const parsedCustomers = customersRes.error
      ? null
      : agendaCustomerRowsSchema.safeParse(customersRes.data);
    const parsedItems = itemServicesRes.error
      ? null
      : agendaAppointmentServiceRowsSchema.safeParse(itemServicesRes.data);

    if (!parsedCustomers?.success || !parsedItems?.success) {
      throw new Error('No se pudo cargar el detalle de las citas del día.');
    }

    for (const customer of parsedCustomers.data) {
      customerById.set(customer.id, {
        fullName: customer.full_name,
        phoneE164: customer.phone_e164,
      });
    }

    for (const item of parsedItems.data) {
      const bucket = servicesByAppointmentId.get(item.appointment_id) ?? [];
      bucket.push({
        name: item.service_name_snapshot,
        priceCop: item.price_cop_snapshot,
        durationMin: item.duration_min_snapshot,
      });
      servicesByAppointmentId.set(item.appointment_id, bucket);
    }
  }

  const workingHours: WorkingHoursDay[] = parsedHours.data.map((row) => ({
    dayOfWeek: row.day_of_week,
    isWorking: row.is_working,
    startTime: row.start_time,
    endTime: row.end_time,
    breakStart: row.break_start,
    breakEnd: row.break_end,
  }));

  const activeServices: AgendaActiveServiceOption[] = parsedServices.data.map((row) => ({
    uuid: row.uuid,
    name: row.name,
    priceCop: row.price_cop,
    durationMin: row.duration_min,
    sortOrder: row.sort_order,
  }));

  const appointments: AgendaAppointmentRecord[] = appointmentRows.map((row) => {
    const customer = customerById.get(row.customer_id);
    return {
      uuid: row.uuid,
      customerName: customer?.fullName ?? '—',
      customerPhone: customer?.phoneE164 ?? '',
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      totalPriceCop: row.total_price_cop,
      totalDurationMin: row.total_duration_min,
      status: row.status,
      origin: row.origin,
      services: servicesByAppointmentId.get(row.id) ?? [],
    };
  });

  const dayTimeOff: AgendaTimeOffRecord[] = parsedDayTimeOff.data.map((row) => ({
    uuid: row.uuid,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    reason: row.reason,
  }));

  const upcomingTimeOff: AgendaTimeOffRecord[] = parsedUpcomingTimeOff.data.map((row) => ({
    uuid: row.uuid,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    reason: row.reason,
  }));

  const minServiceDurationMin =
    activeServices.length > 0
      ? Math.min(...activeServices.map((service) => service.durationMin))
      : null;

  const timeline = buildDailyAgendaTimeline(clock, {
    date: selectedDate,
    timeZone: tenant.timeZone,
    workingHours,
    appointments,
    timeOff: dayTimeOff,
    minServiceDurationMin,
  });

  return {
    nowIso,
    timeZone: tenant.timeZone,
    todayDate,
    selectedDate,
    activeServices,
    timeline,
    upcomingTimeOff,
  };
}

/**
 * Validates form input, normalizes Colombian/E.164 phone numbers, converts the
 * chosen wall-clock date/time in `timeZone` to UTC, and invokes `create_manual_appointment`.
 */
export async function submitManualAppointment(
  supabase: SupabaseClient,
  timeZone: string,
  rawInput: unknown,
): Promise<ManualBookingResult> {
  const parsed = manualAppointmentSubmissionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const phoneE164 = normalizePhoneToE164(parsed.data.phone);
  if (!phoneE164) {
    return { ok: false, code: 'invalid_input' };
  }

  const startsAtIso = zonedDateTimeToUtcIso(parsed.data.date, parsed.data.startTime, timeZone);
  if (!startsAtIso) {
    return { ok: false, code: 'invalid_input' };
  }

  const localMinute = Number(parsed.data.startTime.slice(3, 5));
  if (!Number.isInteger(localMinute) || localMinute % 5 !== 0) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('create_manual_appointment', {
    p_service_uuids: parsed.data.serviceUuids,
    p_starts_at: startsAtIso,
    p_customer_name: parsed.data.customerName,
    p_phone_e164: phoneE164,
  });

  return mapManualBookingRpcResponse(
    data,
    error ? { code: error.code, message: error.message } : null,
  );
}

/**
 * Validates and submits a direct panel status transition (`confirmada`,
 * `cancelada`, `no_asistio`) against `transition_professional_appointment_status`.
 */
export async function submitAppointmentStatusTransition(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<PanelAppointmentStatusResult> {
  const parsed = panelAppointmentStatusSubmissionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('transition_professional_appointment_status', {
    p_appointment_uuid: parsed.data.appointmentUuid,
    p_target_status: parsed.data.targetStatus,
  });

  return mapPanelAppointmentStatusRpcResponse(
    data,
    error ? { code: error.code, message: error.message } : null,
  );
}

/**
 * Validates wall-clock date/time in `timeZone` on the 5-minute grid and invokes
 * `reschedule_professional_appointment`.
 */
export async function submitAppointmentReschedule(
  supabase: SupabaseClient,
  timeZone: string,
  rawInput: unknown,
): Promise<RescheduleAppointmentResult> {
  const parsed = rescheduleAppointmentSubmissionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const localMinute = Number(parsed.data.startTime.slice(3, 5));
  if (!Number.isInteger(localMinute) || localMinute % 5 !== 0) {
    return { ok: false, code: 'invalid_input' };
  }

  const startsAtIso = zonedDateTimeToUtcIso(parsed.data.date, parsed.data.startTime, timeZone);
  if (!startsAtIso) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('reschedule_professional_appointment', {
    p_appointment_uuid: parsed.data.appointmentUuid,
    p_starts_at: startsAtIso,
  });

  return mapRescheduleAppointmentRpcResponse(
    data,
    error ? { code: error.code, message: error.message } : null,
  );
}
