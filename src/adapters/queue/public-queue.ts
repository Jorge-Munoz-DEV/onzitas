import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { hashClientIpForRateLimit, normalizeIpLiteral } from '@/adapters/http/client-ip';
import {
  ACCESS_TOKEN_PATTERN,
  buildPredictionQueueEntries,
  predictQueueTimeline,
  type Clock,
  type PredictionQueueStatus,
  type WorkingHoursDay,
} from '@/core';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import { queueDayContextRpcSchema } from './queue-schema';

export interface PublicQueueLiveView {
  readonly type: 'queue';
  readonly uuid: string;
  readonly status: PredictionQueueStatus;
  readonly position: number;
  readonly queueDate: string;
  readonly estimatedStartAt: string | null;
  readonly estimatedEndAt: string | null;
  readonly exceedsShift: boolean;
  readonly workingToday: boolean;
  readonly customerName: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly vertical: string;
  readonly timezone: string;
}

export type PublicQueueStatusResult =
  | { readonly ok: true; readonly view: PublicQueueLiveView }
  | {
      readonly ok: false;
      readonly code:
        | 'invalid_token'
        | 'not_found'
        | 'rate_limited'
        | 'unavailable'
        | 'upstream_error';
    };

export type LeaveQueueResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'invalid_input' | 'not_found' | 'upstream_error' };

export interface PublicQueueDependencies {
  readonly supabase?: SupabaseClient | null;
  readonly clock: Clock;
  readonly clientIp?: string | null;
}

function resolveSupabase(deps: { readonly supabase?: SupabaseClient | null }): SupabaseClient | null {
  return deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
}

function resolveClientIpHash(clientIp?: string | null): string | null {
  const canonicalIp = normalizeIpLiteral(clientIp ?? null);
  return canonicalIp ? hashClientIpForRateLimit(canonicalIp) : null;
}

type QueueDayContext = z.output<typeof queueDayContextRpcSchema>;

function mapWorkingHours(rows: QueueDayContext['working_hours']): WorkingHoursDay[] {
  return rows.map((row) => ({
    dayOfWeek: row.day_of_week,
    isWorking: row.is_working,
    startTime: row.start_time,
    endTime: row.end_time,
    breakStart: row.break_start,
    breakEnd: row.break_end,
  }));
}

/**
 * Reads the token holder's queue context and recomputes the positional estimate
 * with the same pure engine used by the professional panel (SPEC §9).
 * Only anonymized occupancy leaves Postgres; the token owner's own name is the
 * single identity included in the response.
 */
export async function getPublicQueueStatus(
  token: string,
  deps: PublicQueueDependencies,
): Promise<PublicQueueStatusResult> {
  if (typeof token !== 'string' || !ACCESS_TOKEN_PATTERN.test(token.trim())) {
    return { ok: false, code: 'invalid_token' };
  }

  const supabase = resolveSupabase(deps);
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const clientIpHash = resolveClientIpHash(deps.clientIp);
  const { data, error } = await supabase.rpc('get_queue_day_context', {
    p_access_token: token.trim(),
    ...(clientIpHash ? { p_client_ip_hash: clientIpHash } : {}),
  });
  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  if (data === null || data === undefined) {
    return { ok: false, code: 'not_found' };
  }
  if (
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (data as { ok?: unknown }).ok === false &&
    (data as { code?: unknown }).code === 'rate_limited'
  ) {
    return { ok: false, code: 'rate_limited' };
  }

  const parsed = queueDayContextRpcSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, code: 'upstream_error' };
  }

  const context: QueueDayContext = parsed.data;
  const queueEntries = buildPredictionQueueEntries(
    context.queue_entries.map((entry) => ({
      position: entry.position,
      status: entry.status,
      manualOffsetMin: entry.manual_offset_min,
      durationMin: entry.duration_min,
      services: entry.services.map((service) => ({
        serviceUuid: service.service_uuid,
        durationMin: service.duration_min,
      })),
    })),
    context.history.map((sample) => ({
      serviceUuid: sample.service_uuid,
      endedAt: sample.ended_at,
      durationSec: sample.duration_sec,
    })),
  );

  const ownEntry = queueEntries.find((entry) => entry.position === context.entry.position);
  let prediction: { estimatedStartAt: string; estimatedEndAt: string; exceedsShift: boolean } | null =
    null;
  let predictedPosition: number | null = null;
  let workingToday = false;

  if (
    ownEntry &&
    (context.entry.status === 'esperando' || context.entry.status === 'llamado')
  ) {
    try {
      const timeline = predictQueueTimeline(deps.clock, {
        timeZone: context.business.timezone,
        workingHours: mapWorkingHours(context.working_hours),
        timeOff: context.time_off.map((range) => ({
          startsAt: range.starts_at,
          endsAt: range.ends_at,
        })),
        appointments: context.appointments.map((appointment) => ({
          startsAt: appointment.starts_at,
          endsAt: appointment.ends_at,
          status: appointment.status,
        })),
        activeSession: context.active_session
          ? {
              startedAt: context.active_session.started_at,
              estimatedDurationMin: context.active_session.estimated_duration_min,
              ...(context.active_session.historical_mean_min !== null
                ? { historicalMeanMin: context.active_session.historical_mean_min }
                : {}),
            }
          : null,
        queueEntries,
        lateToleranceMin: context.business.late_tolerance_min,
      });
      workingToday = timeline.workingToday;
      const predicted = timeline.entries.find((entry) => entry.id === ownEntry.id);
      if (predicted) {
        predictedPosition = predicted.queuePosition;
        prediction = {
          estimatedStartAt: predicted.estimatedStartAt,
          estimatedEndAt: predicted.estimatedEndAt,
          exceedsShift: predicted.exceedsShift,
        };
      }
    } catch {
      return { ok: false, code: 'upstream_error' };
    }
  }

  return {
    ok: true,
    view: {
      type: 'queue',
      uuid: context.entry.uuid,
      status: context.entry.status,
      position: predictedPosition ?? context.entry.position,
      queueDate: context.entry.queue_date,
      estimatedStartAt: prediction?.estimatedStartAt ?? null,
      estimatedEndAt: prediction?.estimatedEndAt ?? null,
      exceedsShift: prediction?.exceedsShift ?? false,
      workingToday,
      customerName: context.entry.customer_name,
      businessName: context.business.name,
      businessSlug: context.business.slug,
      vertical: context.business.vertical,
      timezone: context.business.timezone,
    },
  };
}

export async function leaveQueueByToken(
  token: string,
  deps: Pick<PublicQueueDependencies, 'supabase' | 'clientIp'> = {},
): Promise<LeaveQueueResult> {
  if (typeof token !== 'string' || !ACCESS_TOKEN_PATTERN.test(token.trim())) {
    return { ok: false, code: 'invalid_input' };
  }
  const supabase = resolveSupabase(deps);
  if (!supabase) {
    return { ok: false, code: 'upstream_error' };
  }
  const clientIpHash = resolveClientIpHash(deps.clientIp);
  const { data, error } = await supabase.rpc('leave_queue', {
    p_access_token: token.trim(),
    ...(clientIpHash ? { p_client_ip_hash: clientIpHash } : {}),
  });
  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  return data === true ? { ok: true } : { ok: false, code: 'not_found' };
}
