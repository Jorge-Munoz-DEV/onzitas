'use server';

import { revalidatePath } from 'next/cache';
import { SystemClock } from '@/adapters/clock/system-clock';
import {
  submitAppointmentReschedule,
  submitAppointmentStatusTransition,
  submitManualAppointment,
} from '@/adapters/agenda/daily-agenda';
import { sendBookingConfirmationForAppointment } from '@/adapters/messaging/notification-triggers';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type {
  ManualBookingResult,
  PanelAppointmentStatusResult,
  PanelTargetAppointmentStatus,
  RescheduleAppointmentResult,
} from '@/core';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';

export async function createManualAppointmentAction(input: {
  readonly date: string;
  readonly startTime: string;
  readonly serviceUuids: readonly string[];
  readonly customerName: string;
  readonly phone: string;
}): Promise<ManualBookingResult> {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { ok: false, code: 'unauthorized' };
  }

  const result = await submitManualAppointment(supabase, context.timezone, input);
  if (result.ok) {
    try {
      await sendBookingConfirmationForAppointment(
        supabase,
        new SystemClock(),
        result.appointmentUuid,
      );
    } catch {
      // Messaging is a side effect: manual booking must still succeed.
    }
    revalidatePath('/agenda');
    revalidatePath('/hoy');
    revalidatePath('/mensajes');
  }

  return result;
}

export async function transitionAppointmentStatusAction(input: {
  readonly appointmentUuid: string;
  readonly targetStatus: PanelTargetAppointmentStatus;
}): Promise<PanelAppointmentStatusResult> {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { ok: false, code: 'unauthorized' };
  }

  const result = await submitAppointmentStatusTransition(supabase, input);
  if (result.ok) {
    revalidatePath('/agenda');
    revalidatePath('/hoy');
  }

  return result;
}

export async function rescheduleAppointmentAction(input: {
  readonly appointmentUuid: string;
  readonly date: string;
  readonly startTime: string;
}): Promise<RescheduleAppointmentResult> {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { ok: false, code: 'unauthorized' };
  }

  const result = await submitAppointmentReschedule(supabase, context.timezone, input);
  if (result.ok) {
    revalidatePath('/agenda');
    revalidatePath('/hoy');
  }

  return result;
}
