'use server';

import { revalidatePath } from 'next/cache';
import {
  submitFinishSession,
  submitSetSessionExtra,
  submitStartSession,
} from '@/adapters/session/professional-session';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import type {
  SessionFinishResult,
  SessionSourceType,
  SessionStartResult,
  SetSessionExtraResult,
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

export async function setSessionExtraAction(input: {
  readonly sessionUuid: string;
  readonly serviceUuid: string;
  readonly included: boolean;
}): Promise<SetSessionExtraResult> {
  await requireOnboardedProfessionalUser('/hoy/sesion');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitSetSessionExtra(supabase, input);
  if (result.ok) {
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
  }
  return result;
}
