'use server';

import { revalidatePath } from 'next/cache';
import {
  submitLateAppointmentResolution,
  submitManualQueueEntry,
  submitQueueOffset,
  submitQueueStatus,
} from '@/adapters/queue/professional-queue-controls';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type {
  LateAppointmentAction,
  ProfessionalQueueResult,
  ProfessionalQueueStatusTarget,
} from '@/core';

async function runQueueMutation(
  submit: (supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>) => Promise<ProfessionalQueueResult>,
): Promise<ProfessionalQueueResult> {
  await requireOnboardedProfessionalUser('/hoy');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }
  const result = await submit(supabase);
  if (result.ok) {
    revalidatePath('/hoy');
    revalidatePath('/agenda');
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
