'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { getVertical } from '@/verticals';
import {
  onboardingSubmissionSchema,
  type OnboardingActionState,
} from './schema';

function readString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

export async function completeOnboardingAction(
  _previousState: OnboardingActionState,
  formData: FormData,
): Promise<OnboardingActionState> {
  let schedule: unknown;
  try {
    schedule = JSON.parse(readString(formData, 'schedule')) as unknown;
  } catch {
    return { status: 'error', code: 'invalid_data' };
  }

  const parsed = onboardingSubmissionSchema.safeParse({
    businessName: readString(formData, 'businessName'),
    professionalName: readString(formData, 'professionalName'),
    slug: readString(formData, 'slug'),
    vertical: readString(formData, 'vertical'),
    schedule,
    serviceName: readString(formData, 'serviceName'),
    servicePriceCop: readString(formData, 'servicePriceCop'),
    serviceDurationMin: readString(formData, 'serviceDurationMin'),
  });

  if (!parsed.success) {
    return { status: 'error', code: 'invalid_data' };
  }

  let sessionTargetMin: number;
  try {
    sessionTargetMin = getVertical(parsed.data.vertical).manifest.defaultSessionTargetMin;
  } catch {
    return { status: 'error', code: 'invalid_data' };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error', code: 'try_again' };
  }

  const { error } = await supabase.rpc('complete_professional_onboarding', {
    p_business_name: parsed.data.businessName,
    p_professional_name: parsed.data.professionalName,
    p_slug: parsed.data.slug,
    p_vertical: parsed.data.vertical,
    p_session_target_min: sessionTargetMin,
    p_schedule: parsed.data.schedule,
    p_service: {
      name: parsed.data.serviceName,
      priceCop: parsed.data.servicePriceCop,
      durationMin: parsed.data.serviceDurationMin,
    },
  });

  if (error) {
    if (error.message.includes('slug_unavailable')) {
      return { status: 'error', code: 'slug_unavailable' };
    }
    if (error.message.includes('onboarding_already_completed')) {
      return { status: 'error', code: 'already_completed' };
    }
    if (error.code === '22023') {
      return { status: 'error', code: 'invalid_data' };
    }
    return { status: 'error', code: 'try_again' };
  }

  revalidatePath('/');
  revalidatePath(`/${parsed.data.slug}`);
  redirect('/hoy');
}
