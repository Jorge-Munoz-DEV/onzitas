'use server';

import { revalidatePath } from 'next/cache';
import { SystemClock } from '@/adapters/clock/system-clock';
import {
  notifyFirstWaitingSlotAvailable,
  notifyQueueTurnNear,
} from '@/adapters/messaging/notification-triggers';
import {
  submitLateAppointmentResolution,
  submitManualQueueEntry,
  submitQueueOffset,
  submitQueueStatus,
} from '@/adapters/queue/professional-queue-controls';
import { loadProfessionalQueueDay } from '@/adapters/queue/professional-queue';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import {
  getZonedTimeLabel,
  type LateAppointmentAction,
  type ProfessionalQueueResult,
  type ProfessionalQueueStatusTarget,
  type SendBusinessMessageResult,
} from '@/core';
import { resolveOwnedBusinessContext } from './owned-business';

export type SendSlotOfferResult =
  | {
      readonly ok: true;
      readonly status: SendBusinessMessageResult['status'];
      readonly deduplicated: boolean;
    }
  | { readonly ok: false; readonly code: 'unavailable' | 'not_found' | 'error' };

async function runQueueMutation(
  submit: (supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>) => Promise<ProfessionalQueueResult>,
): Promise<ProfessionalQueueResult> {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }
  const result = await submit(supabase);
  if (result.ok) {
    try {
      const owned = await resolveOwnedBusinessContext(supabase, user.id);
      if (owned) {
        await notifyQueueTurnNear(supabase, new SystemClock(), {
          businessId: owned.businessId,
          professionalId: owned.professionalId,
          timeZone: owned.timezone,
        });
      }
    } catch {
      // Notifications must never break the queue mutation.
    }
    revalidatePath('/hoy');
    revalidatePath('/agenda');
    revalidatePath('/mensajes');
  }
  return result;
}

export async function addManualQueueEntryAction(input: {
  readonly serviceUuid: string;
  readonly customerName: string;
  readonly phone: string;
}): Promise<ProfessionalQueueResult> {
  return runQueueMutation((supabase) => submitManualQueueEntry(supabase, input));
}

export async function adjustQueueOffsetAction(input: {
  readonly queueUuid: string;
  readonly deltaMin: number;
}): Promise<ProfessionalQueueResult> {
  return runQueueMutation((supabase) => submitQueueOffset(supabase, input));
}

export async function setQueueStatusAction(input: {
  readonly queueUuid: string;
  readonly targetStatus: ProfessionalQueueStatusTarget;
}): Promise<ProfessionalQueueResult> {
  return runQueueMutation((supabase) => submitQueueStatus(supabase, input));
}

export async function resolveLateAppointmentAction(input: {
  readonly appointmentUuid: string;
  readonly action: LateAppointmentAction;
}): Promise<ProfessionalQueueResult> {
  return runQueueMutation((supabase) => submitLateAppointmentResolution(supabase, input));
}

export async function sendSlotAvailableOfferAction(): Promise<SendSlotOfferResult> {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }
  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    return { ok: false, code: 'unavailable' };
  }

  const clock = new SystemClock();
  try {
    const queueDay = await loadProfessionalQueueDay(supabase, clock, {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
      timeZone: owned.timezone,
    });
    const gap = queueDay.freedGap;
    let slotTimeLabel: string | undefined;
    if (gap) {
      const gapStart = new Date(Date.parse(gap.gapEndAt) - gap.gapMin * 60_000);
      if (Number.isFinite(gapStart.getTime())) {
        slotTimeLabel = getZonedTimeLabel(gapStart.toISOString(), owned.timezone);
      }
    }
    const result = await notifyFirstWaitingSlotAvailable(supabase, clock, {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
      timeZone: owned.timezone,
      ...(slotTimeLabel ? { slotTimeLabel } : {}),
    });
    if (!result) {
      return { ok: false, code: 'not_found' };
    }
    revalidatePath('/mensajes');
    revalidatePath('/hoy');
    return { ok: true, status: result.status, deduplicated: result.deduplicated };
  } catch {
    return { ok: false, code: 'error' };
  }
}
