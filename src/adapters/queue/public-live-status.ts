import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { SystemClock } from '@/adapters/clock/system-clock';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import {
  buildPredictionQueueEntries,
  estimateQueueWaitMin,
  isValidBusinessSlug,
  type Clock,
  type WorkingHoursDay,
} from '@/core';
import {
  queueActiveSessionSchema,
  queueAppointmentRowSchema,
  queueBusinessToleranceSchema,
  queueContextEntrySchema,
  queueHistorySampleSchema,
  queueTimeOffRowSchema,
  queueWorkingHoursRowSchema,
} from './queue-schema';

const liveContextRpcSchema = z.object({
  works_today: z.boolean(),
  is_open_now: z.boolean(),
  has_active_session: z.boolean(),
  waiting_queue_count: z.number().int().nonnegative(),
  timezone: z.string().min(1),
  business: queueBusinessToleranceSchema,
  working_hours: z.array(queueWorkingHoursRowSchema),
  time_off: z.array(queueTimeOffRowSchema),
  appointments: z.array(queueAppointmentRowSchema),
  active_session: queueActiveSessionSchema,
  queue_entries: z.array(queueContextEntrySchema),
  history: z.array(queueHistorySampleSchema),
});

export interface PublicLiveStatus {
  readonly worksToday: boolean;
  readonly isOpenNow: boolean;
  readonly hasActiveSession: boolean;
  readonly waitingQueueCount: number;
  readonly estimatedWaitMin: number;
}

export type PublicLiveStatusResult =
  | { readonly ok: true; readonly status: PublicLiveStatus }
  | {
      readonly ok: false;
      readonly code: 'invalid_slug' | 'not_found' | 'unavailable' | 'upstream_error';
    };

export interface PublicLiveStatusDependencies {
  readonly supabase?: SupabaseClient | null;
  readonly clock?: Clock;
}

/**
 * Loads the public live context through `anon` and computes `estimatedWaitMin`
 * with the same pure queue prediction engine used by the panel and `/t/{token}`.
 */
export async function getPublicLiveStatus(
  slug: string,
  deps: PublicLiveStatusDependencies = {},
): Promise<PublicLiveStatusResult> {
  if (!isValidBusinessSlug(slug)) {
    return { ok: false, code: 'invalid_slug' };
  }

  const supabase =
    deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const { data, error } = await supabase.rpc('get_public_business_live_context', {
    p_slug: slug,
  });
  if (error) {
    return { ok: false, code: 'upstream_error' };
  }
  if (data === null || data === undefined) {
    return { ok: false, code: 'not_found' };
  }

  const parsed = liveContextRpcSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, code: 'upstream_error' };
  }

  const raw = parsed.data;
  const workingHours: WorkingHoursDay[] = raw.working_hours.map((row) => ({
    dayOfWeek: row.day_of_week,
    isWorking: row.is_working,
    startTime: row.start_time,
    endTime: row.end_time,
    breakStart: row.break_start,
    breakEnd: row.break_end,
  }));

  try {
    const clock = deps.clock ?? new SystemClock();
    const estimatedWaitMin = estimateQueueWaitMin(clock, {
      timeZone: raw.timezone,
      workingHours,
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
      queueEntries: buildPredictionQueueEntries(
        raw.queue_entries.map((entry) => ({
          position: entry.position,
          status: entry.status,
          manualOffsetMin: entry.manual_offset_min,
          durationMin: entry.duration_min,
          services: entry.services.map((service) => ({
            serviceUuid: service.service_uuid,
            durationMin: service.duration_min,
          })),
        })),
        raw.history.map((sample) => ({
          serviceUuid: sample.service_uuid,
          endedAt: sample.ended_at,
          durationSec: sample.duration_sec,
        })),
      ),
    });

    return {
      ok: true,
      status: {
        worksToday: raw.works_today,
        isOpenNow: raw.is_open_now,
        hasActiveSession: raw.has_active_session,
        waitingQueueCount: raw.waiting_queue_count,
        estimatedWaitMin,
      },
    };
  } catch {
    return { ok: false, code: 'upstream_error' };
  }
}
