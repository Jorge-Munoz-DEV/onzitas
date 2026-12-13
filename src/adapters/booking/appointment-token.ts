import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import {
  mapAppointmentTokenActionResponse,
  type AppointmentActionResult,
  type PublicTokenView,
} from '@/core';
import { appointmentTokenSchema, tokenStatusRpcSchema } from './appointment-token-schema';

export interface AppointmentTokenDependencies {
  readonly supabase?: SupabaseClient | null;
}

export type PublicTokenStatusResult =
  | { readonly ok: true; readonly view: PublicTokenView }
  | {
      readonly ok: false;
      readonly code: 'invalid_token' | 'not_found' | 'unavailable' | 'upstream_error';
    };

function resolveSupabase(deps: AppointmentTokenDependencies): SupabaseClient | null {
  return deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
}

function toCanonicalIso(value: string): string {
  return new Date(Date.parse(value)).toISOString();
}

/**
 * Reads the private appointment/queue view through `get_token_status` using only
 * the public `anon` client. The token itself is the credential, so it is never
 * enriched with sequential IDs or third-party customer data.
 */
export async function getPublicTokenStatus(
  token: string,
  deps: AppointmentTokenDependencies = {},
): Promise<PublicTokenStatusResult> {
  const parsedToken = appointmentTokenSchema.safeParse(token);
  if (!parsedToken.success) {
    return { ok: false, code: 'invalid_token' };
  }

  const supabase = resolveSupabase(deps);
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const { data, error } = await supabase.rpc('get_token_status', {
    p_access_token: parsedToken.data,
  });

  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  if (data === null || data === undefined) {
    return { ok: false, code: 'not_found' };
  }

  const parsed = tokenStatusRpcSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, code: 'upstream_error' };
  }

  if (parsed.data.type === 'queue') {
    return {
      ok: true,
      view: {
        type: 'queue',
        uuid: parsed.data.uuid,
        status: parsed.data.status,
        position: parsed.data.position,
        queueDate: parsed.data.queue_date,
        estimatedStartAt: parsed.data.estimated_start_at
          ? toCanonicalIso(parsed.data.estimated_start_at)
          : null,
        customerName: parsed.data.customer_name,
        businessName: parsed.data.business.name,
        businessSlug: parsed.data.business.slug,
        vertical: parsed.data.business.vertical,
        timezone: parsed.data.business.timezone,
      },
    };
  }

  const appointment = parsed.data;
  return {
    ok: true,
    view: {
      type: 'appointment',
      uuid: appointment.uuid,
      status: appointment.status,
      startsAt: toCanonicalIso(appointment.starts_at),
      endsAt: toCanonicalIso(appointment.ends_at),
      totalPriceCop: appointment.total_price_cop,
      totalDurationMin: appointment.total_duration_min,
      cancelledAt: appointment.cancelled_at ? toCanonicalIso(appointment.cancelled_at) : null,
      cancellationSource: appointment.cancellation_source,
      customerName: appointment.customer_name,
      business: appointment.business,
      professionalDisplayName: appointment.professional.display_name,
      services: appointment.services.map((service) => ({
        name: service.name,
        priceCop: service.price_cop,
        durationMin: service.duration_min,
      })),
    },
  };
}

async function runAppointmentAction(
  rpc: 'confirm_appointment' | 'cancel_appointment',
  token: string,
  deps: AppointmentTokenDependencies,
): Promise<AppointmentActionResult> {
  const parsedToken = appointmentTokenSchema.safeParse(token);
  if (!parsedToken.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const supabase = resolveSupabase(deps);
  if (!supabase) {
    return { ok: false, code: 'upstream_error' };
  }

  const { data, error } = await supabase.rpc(rpc, { p_access_token: parsedToken.data });

  return mapAppointmentTokenActionResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}

export function confirmAppointmentAttendance(
  token: string,
  deps: AppointmentTokenDependencies = {},
): Promise<AppointmentActionResult> {
  return runAppointmentAction('confirm_appointment', token, deps);
}

export function cancelAppointmentByToken(
  token: string,
  deps: AppointmentTokenDependencies = {},
): Promise<AppointmentActionResult> {
  return runAppointmentAction('cancel_appointment', token, deps);
}
