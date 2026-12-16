import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { SystemClock } from '@/adapters/clock/system-clock';
import { hashClientIpForRateLimit, normalizeIpLiteral } from '@/adapters/http/client-ip';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import {
  computePublicBookingAvailability,
  isHoneypotTriggered,
  mapPublicBookingRpcResponse,
  type Clock,
  type PublicBookingAvailabilityResult,
  type PublicBookingResult,
  type PublicBookingScheduleContext,
} from '@/core';
import {
  bookingServiceUuidsSchema,
  bookingSlugSchema,
  publicBookingContextRpcSchema,
  publicBookingSubmissionSchema,
} from './public-booking-schema';

export interface PublicBookingDependencies {
  readonly supabase?: SupabaseClient | null;
  readonly clock?: Clock;
  readonly clientIp?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Loads non-PII occupancy via `get_public_booking_context` (`anon` client) and computes
 * bookable slots in `src/core/` with the shared queue prediction engine.
 */
export async function getPublicBookingAvailability(
  params: {
    readonly slug: string;
    readonly serviceUuids: readonly string[];
  },
  deps: PublicBookingDependencies = {},
): Promise<PublicBookingAvailabilityResult> {
  const parsedSlug = bookingSlugSchema.safeParse(params.slug);
  const parsedServices = bookingServiceUuidsSchema.safeParse(params.serviceUuids);
  if (!parsedSlug.success || !parsedServices.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const supabase =
    deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const { data, error } = await supabase.rpc('get_public_booking_context', {
    p_slug: parsedSlug.data,
  });

  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  if (data === null) {
    return { ok: false, code: 'business_not_found' };
  }

  const parsedContext = publicBookingContextRpcSchema.safeParse(data);
  if (!parsedContext.success) {
    return { ok: false, code: 'upstream_error' };
  }

  const raw = parsedContext.data;
  const scheduleContext: PublicBookingScheduleContext = {
    businessUuid: raw.business_uuid,
    slug: raw.slug,
    timeZone: raw.timezone,
    services: raw.services.map((service) => ({
      uuid: service.uuid,
      name: service.name,
      priceCop: service.price_cop,
      durationMin: service.duration_min,
      sortOrder: service.sort_order,
    })),
    workingHours: raw.working_hours.map((day) => ({
      dayOfWeek: day.day_of_week,
      isWorking: day.is_working,
      startTime: day.start_time,
      endTime: day.end_time,
      breakStart: day.break_start,
      breakEnd: day.break_end,
    })),
    timeOff: raw.time_off.map((range) => ({
      startsAt: range.starts_at,
      endsAt: range.ends_at,
    })),
    appointments: raw.appointments.map((appointment) => ({
      startsAt: appointment.starts_at,
      endsAt: appointment.ends_at,
      status: appointment.status,
    })),
    activeSession: raw.active_session
      ? {
          startedAt: raw.active_session.started_at,
          estimatedDurationMin: raw.active_session.estimated_duration_min,
          ...(raw.active_session.historical_mean_min !== null
            ? { historicalMeanMin: raw.active_session.historical_mean_min }
            : {}),
        }
      : null,
    lateToleranceMin: raw.business.late_tolerance_min,
    queueEntries: raw.queue_entries.map((entry) => ({
      position: entry.position,
      status: entry.status,
      manualOffsetMin: entry.manual_offset_min,
      durationMin: entry.duration_min,
      services: entry.services.map((service) => ({
        serviceUuid: service.service_uuid,
        durationMin: service.duration_min,
      })),
    })),
    history: raw.history.map((sample) => ({
      serviceUuid: sample.service_uuid,
      endedAt: sample.ended_at,
      durationSec: sample.duration_sec,
    })),
  };

  const clock = deps.clock ?? new SystemClock();
  try {
    return computePublicBookingAvailability(clock, scheduleContext, parsedServices.data);
  } catch {
    return { ok: false, code: 'upstream_error' };
  }
}

/**
 * Validates and submits a public appointment booking using only the public `anon` client.
 * Honeypot hits short-circuit with a generic rejection before touching Postgres.
 */
export async function submitPublicBooking(
  slug: string,
  rawBody: unknown,
  deps: PublicBookingDependencies = {},
): Promise<PublicBookingResult> {
  if (!isRecord(rawBody)) {
    return { ok: false, code: 'invalid_input' };
  }

  const rawHoneypot = rawBody.website;
  if (rawHoneypot !== undefined && rawHoneypot !== null && typeof rawHoneypot !== 'string') {
    return { ok: false, code: 'request_rejected' };
  }
  if (typeof rawHoneypot === 'string' && isHoneypotTriggered(rawHoneypot)) {
    return { ok: false, code: 'request_rejected' };
  }

  const parsedSlug = bookingSlugSchema.safeParse(slug);
  if (!parsedSlug.success) {
    return { ok: false, code: 'invalid_input' };
  }

  if (rawBody.dataPolicyAccepted === false) {
    return { ok: false, code: 'data_policy_required' };
  }

  const parsedBody = publicBookingSubmissionSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { ok: false, code: 'invalid_input' };
  }

  if (!parsedBody.data.dataPolicyAccepted) {
    return { ok: false, code: 'data_policy_required' };
  }

  const startsAtIso = new Date(Date.parse(parsedBody.data.startsAt)).toISOString();

  const supabase =
    deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const canonicalIp = normalizeIpLiteral(deps.clientIp ?? null);
  const clientIpHash = canonicalIp ? hashClientIpForRateLimit(canonicalIp) : null;

  const { data, error } = await supabase.rpc('create_public_appointment', {
    p_slug: parsedSlug.data,
    p_service_uuids: parsedBody.data.serviceUuids,
    p_starts_at: startsAtIso,
    p_customer_name: parsedBody.data.customerName,
    p_phone_e164: parsedBody.data.phone,
    p_data_policy_accepted: parsedBody.data.dataPolicyAccepted,
    p_whatsapp_opt_in: parsedBody.data.whatsappOptIn,
    p_client_ip_hash: clientIpHash,
  });

  return mapPublicBookingRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}
