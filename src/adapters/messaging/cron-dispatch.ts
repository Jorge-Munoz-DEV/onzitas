import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getPublicEnv } from '@/config/env';
import {
  APPOINTMENT_REMINDER_MAX_WINDOW_MIN,
  buildReactivationDedupeKey,
  buildReminderDedupeKey,
  formatMessageDateTimeLabel,
  isAppointmentReminderDue,
  isReactivationEligible,
  isReactivationWindowOpen,
  REACTIVATION_INACTIVE_DAYS,
  type Clock,
  type MessageProvider,
  type SendBusinessMessageResult,
} from '@/core';
import { getPublicBookingAvailability } from '@/adapters/booking/public-booking';
import { sendMessageToCustomer } from './business-message';

const businessRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    slug: z.string().min(1),
    timezone: z.string().min(1),
    vertical: z.string().min(1),
  }),
);

const appointmentRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    business_id: z.number().int().positive(),
    customer_id: z.number().int().positive(),
    starts_at: z.string(),
    access_token: z.string().min(1),
  }),
);

const futureAppointmentRowsSchema = z.array(
  z.object({
    customer_id: z.number().int().positive(),
  }),
);

const reactivationCustomerRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    business_id: z.number().int().positive(),
    last_completed_session_at: z.string(),
  }),
);

const serviceRowsSchema = z.array(
  z.object({
    business_id: z.number().int().positive(),
    uuid: z.string().min(1),
  }),
);

export interface ReactivationSlot {
  readonly startsAt: string;
}

export type ReactivationAvailabilityResolver = (input: {
  readonly businessId: number;
  readonly slug: string;
  readonly timeZone: string;
  readonly serviceUuid: string;
  readonly clock: Clock;
}) => Promise<readonly ReactivationSlot[]>;

export interface DispatchBucketSummary {
  readonly candidates: number;
  readonly sent: number;
  readonly deduplicated: number;
  readonly blocked: number;
  readonly failed: number;
}

export interface MessagingCronDispatchSummary {
  readonly reminders: DispatchBucketSummary;
  readonly reactivations: DispatchBucketSummary;
}

export interface DispatchMessagingCronOptions {
  readonly supabase: SupabaseClient;
  readonly clock: Clock;
  readonly appUrl?: string;
  readonly provider?: MessageProvider;
  readonly availability?: ReactivationAvailabilityResolver;
}

const MS_PER_DAY = 86_400_000;

function emptyBucket(): {
  candidates: number;
  sent: number;
  deduplicated: number;
  blocked: number;
  failed: number;
} {
  return { candidates: 0, sent: 0, deduplicated: 0, blocked: 0, failed: 0 };
}

function tally(
  bucket: ReturnType<typeof emptyBucket>,
  result: SendBusinessMessageResult,
): void {
  if (result.status === 'sent' || result.status === 'simulated') {
    if (result.deduplicated) {
      bucket.deduplicated += 1;
    } else {
      bucket.sent += 1;
    }
  } else if (result.status === 'failed') {
    bucket.failed += 1;
  } else if (result.deduplicated) {
    bucket.deduplicated += 1;
  } else {
    bucket.blocked += 1;
  }
}

async function defaultReactivationAvailability(input: {
  readonly slug: string;
  readonly timeZone: string;
  readonly serviceUuid: string;
  readonly clock: Clock;
}): Promise<readonly ReactivationSlot[]> {
  const result = await getPublicBookingAvailability(
    { slug: input.slug, serviceUuids: [input.serviceUuid] },
    { clock: input.clock },
  );
  if (!result.ok) {
    return [];
  }
  const firstTwoDays = result.availability.days.slice(0, 2);
  return firstTwoDays
    .flatMap((day) => day.slots)
    .slice(0, 2)
    .map((slot) => ({ startsAt: slot.startsAt }));
}

/**
 * Single idempotent cron dispatcher (SPEC §11): sends due 2h reminders and
 * 10:00–11:00 local reactivation offers. Repeated executions rely on the
 * unique `message_log (business_id, dedupe_key)` keys and never duplicate.
 */
export async function dispatchMessagingCron(
  options: DispatchMessagingCronOptions,
): Promise<MessagingCronDispatchSummary> {
  const { supabase, clock } = options;
  const now = clock.now();
  const appUrl = (options.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL).replace(/\/+$/g, '');

  const businessesRes = await supabase
    .from('businesses')
    .select('id, slug, timezone, vertical')
    .eq('is_onboarding_complete', true);
  if (businessesRes.error) {
    throw new Error(`No se pudieron cargar los negocios: ${businessesRes.error.message}`);
  }
  const businesses = businessRowsSchema.parse(businessesRes.data);
  const businessById = new Map(businesses.map((business) => [business.id, business]));

  const reminders = emptyBucket();
  const reactivations = emptyBucket();

  // 1. Appointment reminders: 115–125 min ahead, or 07:05–07:10 for same-day
  // appointments before 09:00 (always inside the 125 min horizon).
  const maxReminderStart = new Date(
    now.getTime() + APPOINTMENT_REMINDER_MAX_WINDOW_MIN * 60_000,
  ).toISOString();
  const appointmentsRes = await supabase
    .from('appointments')
    .select('id, business_id, customer_id, starts_at, access_token')
    .in('status', ['programada', 'confirmada'])
    .gt('starts_at', now.toISOString())
    .lte('starts_at', maxReminderStart);
  if (appointmentsRes.error) {
    throw new Error(`No se pudieron cargar las citas: ${appointmentsRes.error.message}`);
  }
  const appointments = appointmentRowsSchema.parse(appointmentsRes.data);

  for (const appointment of appointments) {
    const business = businessById.get(appointment.business_id);
    if (!business) continue;
    if (!isAppointmentReminderDue(appointment.starts_at, now, business.timezone)) continue;
    reminders.candidates += 1;
    try {
      const result = await sendMessageToCustomer(supabase, clock, {
        businessId: business.id,
        customerId: appointment.customer_id,
        templateKey: 'appointment_reminder',
        dedupeKey: buildReminderDedupeKey(appointment.id),
        variables: {
          dateTimeLabel: formatMessageDateTimeLabel(appointment.starts_at, business.timezone),
          tokenUrl: `${appUrl}/t/${appointment.access_token}`,
        },
        ...(options.provider ? { provider: options.provider } : {}),
      });
      tally(reminders, result);
    } catch {
      reminders.failed += 1;
    }
  }

  // 2. Reactivation: only businesses whose local time is 10:00–11:00.
  const reactivationBusinesses = businesses.filter((business) =>
    isReactivationWindowOpen(now, business.timezone),
  );
  if (reactivationBusinesses.length > 0) {
    const businessIds = reactivationBusinesses.map((business) => business.id);
    const inactiveThreshold = new Date(
      now.getTime() - REACTIVATION_INACTIVE_DAYS * MS_PER_DAY,
    ).toISOString();

    const [customersRes, servicesRes, futureAppointmentsRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id, business_id, last_completed_session_at')
        .in('business_id', businessIds)
        .eq('whatsapp_opt_in', true)
        .is('whatsapp_opted_out_at', null)
        .not('last_completed_session_at', 'is', null)
        .lte('last_completed_session_at', inactiveThreshold),
      supabase
        .from('services')
        .select('business_id, uuid')
        .in('business_id', businessIds)
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      supabase
        .from('appointments')
        .select('customer_id')
        .in('business_id', businessIds)
        .in('status', ['programada', 'confirmada'])
        .gt('starts_at', now.toISOString()),
    ]);
    if (customersRes.error || servicesRes.error || futureAppointmentsRes.error) {
      throw new Error('No se pudieron cargar los candidatos de reactivación.');
    }
    const customers = reactivationCustomerRowsSchema.parse(customersRes.data);
    const services = serviceRowsSchema.parse(servicesRes.data);
    const activeAppointmentCustomers = new Set(
      futureAppointmentRowsSchema
        .parse(futureAppointmentsRes.data)
        .map((row) => row.customer_id),
    );

    const serviceByBusiness = new Map<number, string>();
    for (const service of services) {
      if (!serviceByBusiness.has(service.business_id)) {
        serviceByBusiness.set(service.business_id, service.uuid);
      }
    }
    const resolver = options.availability ?? defaultReactivationAvailability;
    const customersByBusiness = new Map<number, typeof customers>();
    for (const customer of customers) {
      const list = customersByBusiness.get(customer.business_id) ?? [];
      list.push(customer);
      customersByBusiness.set(customer.business_id, list);
    }

    for (const business of reactivationBusinesses) {
      const businessCustomers = customersByBusiness.get(business.id) ?? [];
      if (businessCustomers.length === 0) continue;
      const serviceUuid = serviceByBusiness.get(business.id);
      if (!serviceUuid) continue;

      let slots: readonly ReactivationSlot[] = [];
      try {
        slots = await resolver({
          businessId: business.id,
          slug: business.slug,
          timeZone: business.timezone,
          serviceUuid,
          clock,
        });
      } catch {
        slots = [];
      }
      if (slots.length < 2) continue;
      const slotOneLabel = formatMessageDateTimeLabel(slots[0]!.startsAt, business.timezone);
      const slotTwoLabel = formatMessageDateTimeLabel(slots[1]!.startsAt, business.timezone);

      for (const customer of businessCustomers) {
        const eligible = isReactivationEligible({
          lastCompletedSessionAt: customer.last_completed_session_at,
          now,
          hasActiveFutureAppointment: activeAppointmentCustomers.has(customer.id),
          availableSlotCount: slots.length,
        });
        if (!eligible) continue;
        reactivations.candidates += 1;
        try {
          const result = await sendMessageToCustomer(supabase, clock, {
            businessId: business.id,
            customerId: customer.id,
            templateKey: 'reactivation',
            dedupeKey: buildReactivationDedupeKey(customer.id, now),
            variables: {
              slotOneLabel,
              slotTwoLabel,
              bookingUrl: `${appUrl}/${business.slug}/reservar`,
            },
            ...(options.provider ? { provider: options.provider } : {}),
          });
          tally(reactivations, result);
        } catch {
          reactivations.failed += 1;
        }
      }
    }
  }

  return { reminders, reactivations };
}
