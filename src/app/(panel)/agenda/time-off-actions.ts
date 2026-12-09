'use server';

import { revalidatePath } from 'next/cache';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { isValidTimeOffRange, zonedDateTimeToUtcIso } from '@/core';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';
import { deleteTimeOffSchema, timeOffSubmissionSchema } from './time-off-schema';

export type CreateTimeOffResult =
  | { readonly status: 'saved' }
  | { readonly status: 'overlap' }
  | { readonly status: 'error' };

export type DeleteTimeOffResult =
  | { readonly status: 'deleted' }
  | { readonly status: 'error' };

export async function createTimeOffAction(input: {
  readonly startDate: string;
  readonly startTime: string;
  readonly endDate: string;
  readonly endTime: string;
  readonly reason: string;
}): Promise<CreateTimeOffResult> {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const parsed = timeOffSubmissionSchema.safeParse(input);
  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  const startsAt = zonedDateTimeToUtcIso(
    parsed.data.startDate,
    parsed.data.startTime,
    context.timezone,
  );
  const endsAt = zonedDateTimeToUtcIso(parsed.data.endDate, parsed.data.endTime, context.timezone);
  if (!startsAt || !endsAt || !isValidTimeOffRange({ startsAt, endsAt })) {
    return { status: 'error' };
  }

  const { error } = await supabase.rpc('create_professional_time_off', {
    p_starts_at: startsAt,
    p_ends_at: endsAt,
    p_reason: parsed.data.reason.length > 0 ? parsed.data.reason : null,
  });

  if (error) {
    return { status: error.message.includes('time_off_overlap') ? 'overlap' : 'error' };
  }

  revalidatePath('/agenda');
  revalidatePath(`/${context.slug}`);
  return { status: 'saved' };
}

export async function deleteTimeOffAction(input: {
  readonly uuid: string;
}): Promise<DeleteTimeOffResult> {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const parsed = deleteTimeOffSchema.safeParse(input);
  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  const { error } = await supabase.rpc('delete_professional_time_off', {
    p_uuid: parsed.data.uuid,
  });
  if (error) {
    return { status: 'error' };
  }

  revalidatePath('/agenda');
  revalidatePath(`/${context.slug}`);
  return { status: 'deleted' };
}
