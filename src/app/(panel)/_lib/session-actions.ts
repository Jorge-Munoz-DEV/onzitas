'use server';

import { revalidatePath } from 'next/cache';
import {
  submitFinishSession,
  submitStartSession,
} from '@/adapters/session/professional-session';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type {
  SessionFinishResult,
  SessionSourceType,
  SessionStartResult,
} from '@/core';

export async function startSessionAction(input: {
  readonly sourceType: SessionSourceType;
  readonly sourceUuid: string;
}): Promise<SessionStartResult> {
  await requireOnboardedProfessionalUser('/hoy');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitStartSession(supabase, input);
  if (result.ok) {
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
    revalidatePath('/agenda');
  }
  return result;
}

export async function finishSessionAction(input: {
  readonly sessionUuid: string;
}): Promise<SessionFinishResult> {
  await requireOnboardedProfessionalUser('/hoy/sesion');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitFinishSession(supabase, input);
  if (result.ok) {
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
    revalidatePath('/agenda');
  }
  return result;
}
