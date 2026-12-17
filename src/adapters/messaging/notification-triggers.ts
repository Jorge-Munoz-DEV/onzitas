import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  buildBookingConfirmationDedupeKey,
  buildSlotOfferDedupeKey,
  buildTurnNearDedupeKey,
  formatMessageDateTimeLabel,
  getZonedDateTimeParts,
  getZonedTimeLabel,
  type Clock,
  type SendBusinessMessageResult,
} from '@/core';
import { appBaseUrl, sendMessageToCustomer } from './business-message';

const appointmentRowSchema = z.object({
  id: z.number().int().positive(),
  business_id: z.number().int().positive(),
  customer_id: z.number().int().positive(),
  starts_at: z.string().min(1),
  access_token: z.string().min(1),
});

const businessTimezoneSchema = z.object({
  timezone: z.string().min(1),
});

const serviceNameRowsSchema = z.array(z.object({ service_name_snapshot: z.string().min(1) }));

const queueEntryRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    customer_id: z.number().int().positive(),
    access_token: z.string().min(1),
    position: z.number().int().positive(),
  }),
);

const queueEntrySingleSchema = z.object({
  id: z.number().int().positive(),
  customer_id: z.number().int().positive(),
  access_token: z.string().min(1),
  position: z.number().int().positive(),
});

const queueEntryTenantSchema = z.object({
  business_id: z.number().int().positive(),
  professional_id: z.number().int().positive(),
});

export interface QueueNotificationTenant {
  readonly businessId: number;
  readonly professionalId: number;
  readonly timeZone: string;
}

function localDateStamp(now: Date, timeZone: string): string {
  const parts = getZonedDateTimeParts(now, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/**
 * Sends the immediate `booking_confirmation` template for a newly created
 * appointment (public or manual). Returns `null` when the appointment is gone;
 * policy rules inside `sendBusinessMessage` still apply (opt-in, monthly cap).
 */
export async function sendBookingConfirmationForAppointment(
  supabase: SupabaseClient,
  clock: Clock,
  appointmentUuid: string,
): Promise<SendBusinessMessageResult | null> {
  const { data: appointmentRow, error: appointmentError } = await supabase
    .from('appointments')
    .select('id, business_id, customer_id, starts_at, access_token')
    .eq('uuid', appointmentUuid)
    .maybeSingle();
  if (appointmentError) {
    throw new Error(`No se pudo cargar la cita para confirmación: ${appointmentError.message}`);
  }
  const appointment = appointmentRowSchema.safeParse(appointmentRow);
  if (!appointment.success) {
    return null;
  }

  const [businessRes, servicesRes] = await Promise.all([
    supabase
      .from('businesses')
      .select('timezone')
      .eq('id', appointment.data.business_id)
      .maybeSingle(),
    supabase
      .from('appointment_services')
      .select('service_name_snapshot')
      .eq('appointment_id', appointment.data.id)
      .order('id', { ascending: true }),
  ]);
  const business = businessTimezoneSchema.safeParse(businessRes.data);
  const services = serviceNameRowsSchema.safeParse(servicesRes.data);
  if (businessRes.error || !business.success || servicesRes.error || !services.success) {
    throw new Error('No se pudo cargar el detalle de la cita para confirmación.');
  }

  const servicesLabel =
    services.data.map((service) => service.service_name_snapshot).join(', ') || 'Servicio';

  return sendMessageToCustomer(supabase, clock, {
    businessId: appointment.data.business_id,
    customerId: appointment.data.customer_id,
    templateKey: 'booking_confirmation',
    dedupeKey: buildBookingConfirmationDedupeKey(appointment.data.id),
    variables: {
      dateTimeLabel: formatMessageDateTimeLabel(
        appointment.data.starts_at,
        business.data.timezone,
      ),
      servicesLabel,
      tokenUrl: `${appBaseUrl()}/t/${appointment.data.access_token}`,
    },
  });
}

/**
 * Sends `queue_turn_near` once per queue entry that has reached position <= 2
 * (`dedupe_key = turn_near:<queue_entry_id>`). Individual send failures never
 * propagate to the queue mutation that triggered them.
 */
export async function notifyQueueTurnNear(
  supabase: SupabaseClient,
  clock: Clock,
  tenant: QueueNotificationTenant,
): Promise<readonly SendBusinessMessageResult[]> {
  const now = clock.now();
  const today = localDateStamp(now, tenant.timeZone);
  const { data, error } = await supabase
    .from('queue_entries')
    .select('id, customer_id, access_token, position')
    .eq('business_id', tenant.businessId)
    .eq('professional_id', tenant.professionalId)
    .eq('queue_date', today)
    .in('status', ['esperando', 'llamado'])
    .gt('position', 0)
    .lte('position', 2)
    .order('position', { ascending: true });
  if (error) {
    throw new Error(`No se pudo cargar la cola para avisos: ${error.message}`);
  }
  const entries = queueEntryRowsSchema.parse(data ?? []);
  const results: SendBusinessMessageResult[] = [];
  for (const entry of entries) {
    try {
      const result = await sendMessageToCustomer(supabase, clock, {
        businessId: tenant.businessId,
        customerId: entry.customer_id,
        templateKey: 'queue_turn_near',
        dedupeKey: buildTurnNearDedupeKey(entry.id),
        variables: {
          position: String(entry.position),
          tokenUrl: `${appBaseUrl()}/t/${entry.access_token}`,
        },
      });
      results.push(result);
    } catch {
      // Never break the queue mutation because a WhatsApp notice failed.
    }
  }
  return results;
}

/** Resolves the tenant behind a queue entry uuid (public join flow) and notifies positions <= 2. */
export async function notifyQueueTurnNearForEntryUuid(
  supabase: SupabaseClient,
  clock: Clock,
  queueEntryUuid: string,
): Promise<readonly SendBusinessMessageResult[]> {
  const { data: entryRow, error: entryError } = await supabase
    .from('queue_entries')
    .select('business_id, professional_id')
    .eq('uuid', queueEntryUuid)
    .maybeSingle();
  if (entryError) {
    throw new Error(`No se pudo cargar el turno para aviso: ${entryError.message}`);
  }
  const entry = queueEntryTenantSchema.safeParse(entryRow);
  if (!entry.success) {
    return [];
  }
  const { data: businessRow, error: businessError } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', entry.data.business_id)
    .maybeSingle();
  const business = businessTimezoneSchema.safeParse(businessRow);
  if (businessError || !business.success) {
    throw new Error('No se pudo cargar el negocio para aviso de turno.');
  }
  return notifyQueueTurnNear(supabase, clock, {
    businessId: entry.data.business_id,
    professionalId: entry.data.professional_id,
    timeZone: business.data.timezone,
  });
}

/** Sends `slot_available` to the first waiting turn (`slot_offer:<entry_id>:<YYYYMMDDHHmm>`). */
export async function notifyFirstWaitingSlotAvailable(
  supabase: SupabaseClient,
  clock: Clock,
  tenant: QueueNotificationTenant & { readonly slotTimeLabel?: string },
): Promise<SendBusinessMessageResult | null> {
  const now = clock.now();
  const today = localDateStamp(now, tenant.timeZone);
  const { data: entryRow, error: entryError } = await supabase
    .from('queue_entries')
    .select('id, customer_id, access_token, position')
    .eq('business_id', tenant.businessId)
    .eq('professional_id', tenant.professionalId)
    .eq('queue_date', today)
    .eq('status', 'esperando')
    .order('position', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (entryError) {
    throw new Error(`No se pudo cargar el primer turno en espera: ${entryError.message}`);
  }
  const entry = queueEntrySingleSchema.safeParse(entryRow);
  if (!entry.success) {
    return null;
  }

  const slotTimeLabel = tenant.slotTimeLabel ?? getZonedTimeLabel(now.toISOString(), tenant.timeZone);
  return sendMessageToCustomer(supabase, clock, {
    businessId: tenant.businessId,
    customerId: entry.data.customer_id,
    templateKey: 'slot_available',
    dedupeKey: buildSlotOfferDedupeKey(entry.data.id, now, tenant.timeZone),
    variables: {
      slotTimeLabel,
      tokenUrl: `${appBaseUrl()}/t/${entry.data.access_token}`,
    },
  });
}
