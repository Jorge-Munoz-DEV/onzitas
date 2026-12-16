import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  estimateTurnDurationMin,
  getZonedDateLabel,
  getZonedDayUtcBounds,
  detectLateAppointments,
  predictQueueTimeline,
  suggestFreedGapEntry,
  type Clock,
  type PredictionQueueStatus,
  type WorkingHoursDay,
} from '@/core';
import {
  activeSessionRowSchema,
  completedSessionRowsSchema,
  panelQueueAppointmentRowsSchema,
  queueBusinessToleranceSchema,
  queueCustomerRowsSchema,
  queueEntryRowsSchema,
  queueServiceRowsSchema,
  queueTimeOffRowsSchema,
  queueWorkingHoursRowsSchema,
  sessionItemRowsSchema,
} from './queue-schema';

export interface OwnedQueueTenant {
  readonly businessId: number;
  readonly professionalId: number;
  readonly timeZone: string;
}

export interface QueueDayEntryView {
  readonly uuid: string;
  readonly position: number;
  readonly status: PredictionQueueStatus;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly serviceNames: readonly string[];
  readonly estimatedStartAt: string | null;
  readonly exceedsShift: boolean;
}

export interface LateAppointmentView {
  readonly uuid: string;
  readonly customerName: string;
  readonly startsAt: string;
  readonly minutesLate: number;
}

export interface FreedGapView {
  readonly entryUuid: string;
  readonly customerName: string;
  readonly gapMin: number;
  readonly gapEndAt: string;
}

export interface LoadedQueueDay {
  readonly nowIso: string;
  readonly todayDate: string;
  readonly timeZone: string;
  readonly workingToday: boolean;
  readonly entries: readonly QueueDayEntryView[];
  readonly lateAppointments: readonly LateAppointmentView[];
  readonly freedGap: FreedGapView | null;
}

function groupHistorySamples(
  sessions: readonly { id: number; ended_at: string; duration_sec: number }[],
  items: readonly {
    session_id: number;
    service_id: number | null;
    planned_duration_min: number;
    quantity: number;
  }[],
): Map<number, { endedAt: string; durationSec: number }[]> {
  const itemsBySession = new Map<
    number,
    { session_id: number; service_id: number | null; planned_duration_min: number; quantity: number }[]
  >();
  for (const item of items) {
    const bucket = itemsBySession.get(item.session_id) ?? [];
    bucket.push(item);
    itemsBySession.set(item.session_id, bucket);
  }

  const samples = new Map<number, { endedAt: string; durationSec: number }[]>();
  for (const session of sessions) {
    const sessionItems = itemsBySession.get(session.id) ?? [];
    if (sessionItems.length !== 1) {
      continue;
    }
    const item = sessionItems[0];
    if (!item || item.service_id === null) {
      continue;
    }
    const bucket = samples.get(item.service_id) ?? [];
    bucket.push({ endedAt: session.ended_at, durationSec: session.duration_sec });
    samples.set(item.service_id, bucket);
  }
  return samples;
}

/**
 * Loads today's active queue for the authenticated professional and predicts
 * each start time with the shared pure engine (SPEC §9). All timestamps are
 * resolved in the business timezone; sequential IDs never leave this module.
 */
export async function loadProfessionalQueueDay(
  supabase: SupabaseClient,
  clock: Clock,
  tenant: OwnedQueueTenant,
): Promise<LoadedQueueDay> {
  const nowIso = clock.now().toISOString();
  const todayDate = getZonedDateLabel(nowIso, tenant.timeZone);
  const bounds = getZonedDayUtcBounds(todayDate, tenant.timeZone);
  if (!bounds) {
    throw new Error('No se pudo resolver el rango horario del día.');
  }

  const [
    workingHoursRes,
    timeOffRes,
    appointmentsRes,
    queueEntriesRes,
    activeSessionRes,
    businessRes,
  ] =
    await Promise.all([
      supabase
        .from('working_hours')
        .select('day_of_week, is_working, start_time, end_time, break_start, break_end')
        .eq('professional_id', tenant.professionalId)
        .order('day_of_week', { ascending: true }),
      supabase
        .from('time_off')
        .select('starts_at, ends_at')
        .eq('professional_id', tenant.professionalId)
        .lt('starts_at', bounds.endsAt)
        .gt('ends_at', bounds.startsAt)
        .order('starts_at', { ascending: true }),
      supabase
        .from('appointments')
        .select('uuid, customer_id, starts_at, ends_at, status')
        .eq('professional_id', tenant.professionalId)
        .lt('starts_at', bounds.endsAt)
        .gt('ends_at', bounds.startsAt)
        .order('starts_at', { ascending: true }),
      supabase
        .from('queue_entries')
        .select('id, uuid, position, status, manual_offset_min, customer_id')
        .eq('professional_id', tenant.professionalId)
        .eq('queue_date', todayDate)
        .in('status', ['esperando', 'llamado'])
        .order('position', { ascending: true })
        .order('id', { ascending: true }),
      supabase
        .from('sessions')
        .select('id, started_at, target_duration_min')
        .eq('professional_id', tenant.professionalId)
        .is('ended_at', null)
        .maybeSingle(),
      supabase
        .from('businesses')
        .select('late_tolerance_min')
        .eq('id', tenant.businessId)
        .single(),
    ]);

  const parsedTolerance = businessRes.error
    ? null
    : queueBusinessToleranceSchema.safeParse(businessRes.data);
  if (!parsedTolerance?.success) {
    throw new Error('No se pudo cargar la tolerancia de retraso.');
  }
  const lateToleranceMin = parsedTolerance.data.late_tolerance_min;

  const parsedHours = workingHoursRes.error
    ? null
    : queueWorkingHoursRowsSchema.safeParse(workingHoursRes.data);
  if (!parsedHours?.success) {
    throw new Error('No se pudo cargar el horario semanal.');
  }

  const parsedTimeOff = timeOffRes.error
    ? null
    : queueTimeOffRowsSchema.safeParse(timeOffRes.data);
  if (!parsedTimeOff?.success) {
    throw new Error('No se pudieron cargar los bloqueos del día.');
  }

  const parsedAppointments = appointmentsRes.error
    ? null
    : panelQueueAppointmentRowsSchema.safeParse(appointmentsRes.data);
  if (!parsedAppointments?.success) {
    throw new Error('No se pudieron cargar las citas del día.');
  }

  const parsedQueue = queueEntriesRes.error
    ? null
    : queueEntryRowsSchema.safeParse(queueEntriesRes.data);
  if (!parsedQueue?.success) {
    throw new Error('No se pudo cargar la cola del día.');
  }

  const activeSession = activeSessionRes.error
    ? null
    : activeSessionRowSchema.safeParse(activeSessionRes.data);
  if (!activeSession?.success) {
    throw new Error('No se pudo consultar la sesión activa.');
  }

  const queueRows = parsedQueue.data;
  const customerById = new Map<number, { fullName: string; phoneE164: string }>();
  const servicesByEntryId = new Map<
    number,
    { serviceId: number; name: string; durationMin: number }[]
  >();
  const completedSessions: { id: number; ended_at: string; duration_sec: number }[] = [];
  const sessionItems: {
    session_id: number;
    service_id: number | null;
    planned_duration_min: number;
    quantity: number;
  }[] = [];

  if (queueRows.length > 0) {
    const customerIds = Array.from(new Set(queueRows.map((row) => row.customer_id)));
    const entryIds = queueRows.map((row) => row.id);
    const [customersRes, servicesRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id, full_name, phone_e164')
        .eq('business_id', tenant.businessId)
        .in('id', customerIds),
      supabase
        .from('queue_entry_services')
        .select('queue_entry_id, service_id, service_name_snapshot, duration_min_snapshot')
        .in('queue_entry_id', entryIds)
        .order('id', { ascending: true }),
    ]);

    const parsedCustomers = customersRes.error
      ? null
      : queueCustomerRowsSchema.safeParse(customersRes.data);
    const parsedServices = servicesRes.error
      ? null
      : queueServiceRowsSchema.safeParse(servicesRes.data);
    if (!parsedCustomers?.success || !parsedServices?.success) {
      throw new Error('No se pudo cargar el detalle de la cola.');
    }

    for (const customer of parsedCustomers.data) {
      customerById.set(customer.id, {
        fullName: customer.full_name,
        phoneE164: customer.phone_e164,
      });
    }
    for (const item of parsedServices.data) {
      const bucket = servicesByEntryId.get(item.queue_entry_id) ?? [];
      bucket.push({
        serviceId: item.service_id,
        name: item.service_name_snapshot,
        durationMin: item.duration_min_snapshot,
      });
      servicesByEntryId.set(item.queue_entry_id, bucket);
    }
  }

  const historyRes = await supabase
    .from('sessions')
    .select('id, ended_at, duration_sec')
    .eq('professional_id', tenant.professionalId)
    .not('ended_at', 'is', null)
    .gt('duration_sec', 0)
    .order('ended_at', { ascending: false })
    .limit(200);
  const parsedHistory = historyRes.error
    ? null
    : completedSessionRowsSchema.safeParse(historyRes.data);
  if (!parsedHistory?.success) {
    throw new Error('No se pudo cargar el historial de sesiones.');
  }
  completedSessions.push(...parsedHistory.data);

  if (parsedHistory.data.length > 0) {
    const historyItemsRes = await supabase
      .from('session_items')
      .select('session_id, service_id, planned_duration_min, quantity')
      .in('session_id', parsedHistory.data.map((session) => session.id))
      .order('id', { ascending: true });
    const parsedHistoryItems = historyItemsRes.error
      ? null
      : sessionItemRowsSchema.safeParse(historyItemsRes.data);
    if (!parsedHistoryItems?.success) {
      throw new Error('No se pudo cargar el detalle del historial.');
    }
    sessionItems.push(...parsedHistoryItems.data);
  }

  let activeSessionInput: {
    startedAt: string;
    estimatedDurationMin: number;
  } | null = null;
  if (activeSession.data) {
    const sessionId = activeSession.data.id;
    const activeItemsRes = await supabase
      .from('session_items')
      .select('session_id, service_id, planned_duration_min, quantity')
      .eq('session_id', sessionId)
      .order('id', { ascending: true });
    const parsedActiveItems = activeItemsRes.error
      ? null
      : sessionItemRowsSchema.safeParse(activeItemsRes.data);
    if (!parsedActiveItems?.success) {
      throw new Error('No se pudo cargar la sesión activa.');
    }
    const planned = parsedActiveItems.data.reduce(
      (sum, item) => sum + item.planned_duration_min * item.quantity,
      0,
    );
    activeSessionInput = {
      startedAt: activeSession.data.started_at,
      estimatedDurationMin: Math.min(
        9600,
        Math.max(5, planned > 0 ? planned : activeSession.data.target_duration_min),
      ),
    };
  }

  const samplesByService = groupHistorySamples(completedSessions, sessionItems);
  const queueEntries = queueRows.map((row) => {
    const services = servicesByEntryId.get(row.id) ?? [];
    const durationMin =
      services.length > 0
        ? estimateTurnDurationMin(
            services.map((service) => ({
              serviceId: service.serviceId,
              catalogDurationMin: service.durationMin,
              samples: samplesByService.get(service.serviceId) ?? [],
            })),
          )
        : 30;
    return {
      id: row.id,
      position: row.position,
      status: row.status,
      durationMin,
      manualOffsetMin: row.manual_offset_min,
    };
  });

  const workingHours: WorkingHoursDay[] = parsedHours.data.map((row) => ({
    dayOfWeek: row.day_of_week,
    isWorking: row.is_working,
    startTime: row.start_time,
    endTime: row.end_time,
    breakStart: row.break_start,
    breakEnd: row.break_end,
  }));

  const timeline = predictQueueTimeline(clock, {
    timeZone: tenant.timeZone,
    workingHours,
    timeOff: parsedTimeOff.data.map((range) => ({
      startsAt: range.starts_at,
      endsAt: range.ends_at,
    })),
    appointments: parsedAppointments.data.map((appointment) => ({
      startsAt: appointment.starts_at,
      endsAt: appointment.ends_at,
      status: appointment.status,
    })),
    activeSession: activeSessionInput,
    queueEntries,
    lateToleranceMin,
  });

  const queueIdByUuid = new Map(queueRows.map((row) => [row.uuid, row.id]));
  const predictionById = new Map(timeline.entries.map((entry) => [entry.id, entry]));
  const entries: QueueDayEntryView[] = queueRows
    .map((row) => {
      const customer = customerById.get(row.customer_id);
      const services = servicesByEntryId.get(row.id) ?? [];
      const predicted = predictionById.get(row.id);
      return {
        uuid: row.uuid,
        position: row.position,
        status: row.status,
        customerName: customer?.fullName ?? '',
        customerPhone: customer?.phoneE164 ?? '',
        serviceNames: services.map((service) => service.name),
        estimatedStartAt: predicted?.estimatedStartAt ?? null,
        exceedsShift: predicted?.exceedsShift ?? false,
      };
    })
    .sort((left, right) => left.position - right.position);

  const lateRaw = detectLateAppointments(
    clock,
    parsedAppointments.data.map((appointment) => ({
      uuid: appointment.uuid,
      startsAt: appointment.starts_at,
      status: appointment.status,
    })),
    lateToleranceMin,
  );
  const lateCustomerIds = new Map(
    parsedAppointments.data.map((appointment) => [appointment.uuid, appointment.customer_id]),
  );
  const lateNames = new Map<number, string>();
  if (lateRaw.length > 0) {
    const ids = Array.from(
      new Set(lateRaw.flatMap((late) => lateCustomerIds.get(late.uuid) ?? [])),
    );
    const lateCustomersRes = await supabase
      .from('customers')
      .select('id, full_name, phone_e164')
      .eq('business_id', tenant.businessId)
      .in('id', ids);
    const parsedLateCustomers = lateCustomersRes.error
      ? null
      : queueCustomerRowsSchema.safeParse(lateCustomersRes.data);
    if (!parsedLateCustomers?.success) {
      throw new Error('No se pudo cargar a los clientes con retraso.');
    }
    for (const customer of parsedLateCustomers.data) {
      lateNames.set(customer.id, customer.full_name);
    }
  }
  const lateAppointments: LateAppointmentView[] = lateRaw.map((late) => ({
    uuid: late.uuid,
    customerName: lateNames.get(lateCustomerIds.get(late.uuid) ?? -1) ?? '',
    startsAt: late.startsAt,
    minutesLate: late.minutesLate,
  }));

  const gap = suggestFreedGapEntry(clock, {
    timeZone: tenant.timeZone,
    workingHours,
    timeOff: parsedTimeOff.data.map((range) => ({
      startsAt: range.starts_at,
      endsAt: range.ends_at,
    })),
    appointments: parsedAppointments.data.map((appointment) => ({
      startsAt: appointment.starts_at,
      endsAt: appointment.ends_at,
      status: appointment.status,
    })),
    activeSession: activeSessionInput,
    queueEntries,
    lateToleranceMin,
  });
  const gapEntry = gap ? entries.find((entry) => queueIdByUuid.get(entry.uuid) === gap.entryId) : undefined;
  const freedGap: FreedGapView | null =
    gap && gapEntry
      ? {
          entryUuid: gapEntry.uuid,
          customerName: gapEntry.customerName || gapEntry.customerPhone,
          gapMin: gap.gapMin,
          gapEndAt: gap.gapEndAt,
        }
      : null;

  return {
    nowIso,
    todayDate,
    timeZone: tenant.timeZone,
    workingToday: timeline.workingToday,
    entries,
    lateAppointments,
    freedGap,
  };
}
