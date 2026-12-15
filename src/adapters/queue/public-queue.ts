import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ACCESS_TOKEN_PATTERN,
  estimateTurnDurationMin,
  predictQueueTimeline,
  type Clock,
  type PredictionAppointmentStatus,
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
      readonly code: 'invalid_token' | 'not_found' | 'unavailable' | 'upstream_error';
    };

export type LeaveQueueResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'invalid_input' | 'not_found' | 'upstream_error' };

export interface PublicQueueDependencies {
  readonly supabase?: SupabaseClient | null;
  readonly clock: Clock;
}

function resolveSupabase(deps: { readonly supabase?: SupabaseClient | null }): SupabaseClient | null {
  return deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
}

type QueueDayContext = {
  readonly entry: {
    readonly uuid: string;
    readonly status: PredictionQueueStatus;
    readonly position: number;
    readonly queue_date: string;
    readonly manual_offset_min: number;
    readonly customer_name: string;
  };
  readonly business: {
    readonly name: string;
    readonly slug: string;
    readonly vertical: string;
    readonly timezone: string;
  };
  readonly queue_entries: readonly {
    readonly position: number;
    readonly status: PredictionQueueStatus;
    readonly manual_offset_min: number;
    readonly duration_min: number;
    readonly services: readonly { readonly service_uuid: string; readonly duration_min: number }[];
  }[];
  readonly working_hours: readonly {
    readonly day_of_week: number;
    readonly is_working: boolean;
    readonly start_time: string;
    readonly end_time: string;
    readonly break_start: string | null;
    readonly break_end: string | null;
  }[];
  readonly time_off: readonly { readonly starts_at: string; readonly ends_at: string }[];
  readonly appointments: readonly {
    readonly starts_at: string;
    readonly ends_at: string;
    readonly status: PredictionAppointmentStatus;
  }[];
  readonly active_session: {
    readonly started_at: string;
    readonly estimated_duration_min: number;
  } | null;
  readonly history: readonly {
    readonly service_uuid: string;
    readonly ended_at: string;
    readonly duration_sec: number;
  }[];
};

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

function groupHistoryByService(
  history: QueueDayContext['history'],
): Map<string, { endedAt: string; durationSec: number }[]> {
  const samples = new Map<string, { endedAt: string; durationSec: number }[]>();
  for (const sample of history) {
    const bucket = samples.get(sample.service_uuid) ?? [];
    bucket.push({ endedAt: sample.ended_at, durationSec: sample.duration_sec });
    samples.set(sample.service_uuid, bucket);
  }
  return samples;
}

function estimateEntryDurationMin(
  entry: QueueDayContext['queue_entries'][number],
  samplesByService: Map<string, { endedAt: string; durationSec: number }[]>,
): number {
  if (entry.services.length === 0) {
    return Math.min(9600, Math.max(5, entry.duration_min));
  }
  return estimateTurnDurationMin(
    entry.services.map((service) => ({
      serviceId: service.service_uuid,
      catalogDurationMin: service.duration_min,
      samples: samplesByService.get(service.service_uuid) ?? [],
    })),
  );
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

  const { data, error } = await supabase.rpc('get_queue_day_context', {
    p_access_token: token.trim(),
  });
  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  if (data === null || data === undefined) {
    return { ok: false, code: 'not_found' };
  }

  const parsed = queueDayContextRpcSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, code: 'upstream_error' };
  }

  const context = parsed.data as QueueDayContext;
  const samplesByService = groupHistoryByService(context.history);
  const queueEntries = context.queue_entries.map((entry) => ({
    id: entry.position,
    position: entry.position,
    status: entry.status,
    durationMin: estimateEntryDurationMin(entry, samplesByService),
    manualOffsetMin: entry.manual_offset_min,
  }));

  const ownEntry = queueEntries.find((entry) => entry.position === context.entry.position);
  let prediction: { estimatedStartAt: string; estimatedEndAt: string; exceedsShift: boolean } | null =
    null;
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
            }
          : null,
        queueEntries,
      });
      workingToday = timeline.workingToday;
      const predicted = timeline.entries.find((entry) => entry.id === ownEntry.id);
      if (predicted) {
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
      position: context.entry.position,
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
  deps: Pick<PublicQueueDependencies, 'supabase'> = {},
): Promise<LeaveQueueResult> {
  if (typeof token !== 'string' || !ACCESS_TOKEN_PATTERN.test(token.trim())) {
    return { ok: false, code: 'invalid_input' };
  }
  const supabase = resolveSupabase(deps);
  if (!supabase) {
    return { ok: false, code: 'upstream_error' };
  }
  const { data, error } = await supabase.rpc('leave_queue', {
    p_access_token: token.trim(),
  });
  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  return data === true ? { ok: true } : { ok: false, code: 'not_found' };
}
