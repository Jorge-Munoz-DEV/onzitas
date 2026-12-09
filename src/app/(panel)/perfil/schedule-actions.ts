'use server';

import { revalidatePath } from 'next/cache';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type { WorkingHoursDay } from '@/core';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';
import { workingHoursSubmissionSchema } from './schedule-schema';

export type ScheduleActionResult =
  | { readonly status: 'saved' }
  | { readonly status: 'error' };

export async function saveScheduleAction(input: {
  readonly days: readonly WorkingHoursDay[];
}): Promise<ScheduleActionResult> {
  const user = await requireOnboardedProfessionalUser('/perfil');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const parsed = workingHoursSubmissionSchema.safeParse(input.days);
  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  const { error } = await supabase.rpc('save_professional_working_hours', {
    p_schedule: parsed.data,
  });
  if (error) {
    return { status: 'error' };
  }

  revalidatePath('/perfil');
  revalidatePath('/agenda');
  revalidatePath(`/${context.slug}`);
  return { status: 'saved' };
}
