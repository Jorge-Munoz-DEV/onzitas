'use server';

import { revalidatePath } from 'next/cache';
import { submitManualAppointment } from '@/adapters/agenda/daily-agenda';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type { ManualBookingResult } from '@/core';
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
    revalidatePath('/agenda');
    revalidatePath('/hoy');
  }

  return result;
}
