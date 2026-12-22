'use server';

import { revalidatePath } from 'next/cache';
import { SystemClock } from '@/adapters/clock/system-clock';
import { sendMessageToCustomer } from '@/adapters/messaging/business-message';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { getPublicEnv } from '@/config/env';
import {
  applyOptOutTransition,
  getLocalStamp,
  type SendBusinessMessageResult,
} from '@/core';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';

export interface SimulateOptOutResult {
  readonly ok: boolean;
  readonly alreadyOptedOut?: boolean;
}

export interface SendTestMessageResult {
  readonly ok: boolean;
  readonly status?: SendBusinessMessageResult['status'];
  readonly deduplicated?: boolean;
  readonly errorMessage?: string;
}

export async function simulateCustomerOptOutAction(input: {
  readonly customerId: number;
}): Promise<SimulateOptOutResult> {
  const user = await requireOnboardedProfessionalUser('/mensajes');
  if (!Number.isInteger(input.customerId) || input.customerId <= 0) {
    return { ok: false };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false };
  }
  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    return { ok: false };
  }

  const { data: customer, error: customerError } = await supabase
    .from('customers')
    .select('id, whatsapp_opt_in, whatsapp_opted_out_at')
    .eq('business_id', owned.businessId)
    .eq('id', input.customerId)
    .maybeSingle();
  if (customerError || !customer) {
    return { ok: false };
  }
  if (customer.whatsapp_opt_in === false && customer.whatsapp_opted_out_at !== null) {
    return { ok: true, alreadyOptedOut: true };
  }

  const transition = applyOptOutTransition(new SystemClock().now());
  const { error: updateError } = await supabase
    .from('customers')
    .update({
      whatsapp_opt_in: transition.whatsappOptIn,
      whatsapp_opted_out_at: transition.whatsappOptedOutAt,
    })
    .eq('business_id', owned.businessId)
    .eq('id', input.customerId);
  if (updateError) {
    return { ok: false };
  }

  revalidatePath('/mensajes');
  return { ok: true, alreadyOptedOut: false };
}

export async function sendTestMessageAction(input: {
  readonly customerId: number;
}): Promise<SendTestMessageResult> {
  const user = await requireOnboardedProfessionalUser('/mensajes');
  if (!Number.isInteger(input.customerId) || input.customerId <= 0) {
    return { ok: false };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false };
  }
  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    return { ok: false };
  }

  const [queueRes, appointmentRes] = await Promise.all([
    supabase
      .from('queue_entries')
      .select('access_token')
      .eq('business_id', owned.businessId)
      .eq('customer_id', input.customerId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ access_token: string }>(),
    supabase
      .from('appointments')
      .select('access_token')
      .eq('business_id', owned.businessId)
      .eq('customer_id', input.customerId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ access_token: string }>(),
  ]);

  const appUrl = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/g, '');
  const accessToken = queueRes.data?.access_token ?? appointmentRes.data?.access_token ?? null;
  const tokenUrl = accessToken
    ? `${appUrl}/t/${accessToken}`
    : `${appUrl}/${owned.slug}/reservar`;

  const clock = new SystemClock();
  const now = clock.now();
  try {
    const result = await sendMessageToCustomer(supabase, clock, {
      businessId: owned.businessId,
      customerId: input.customerId,
      templateKey: 'queue_turn_near',
      dedupeKey: `test_send:${input.customerId}:${getLocalStamp(now, owned.timezone)}:${now.getTime()}`,
      variables: {
        position: '1',
        tokenUrl,
      },
    });
    revalidatePath('/mensajes');
    return {
      ok: true,
      status: result.status,
      deduplicated: result.deduplicated,
      ...('errorMessage' in result && result.errorMessage
        ? { errorMessage: result.errorMessage }
        : {}),
    };
  } catch (error) {
    return {
      ok: false,
      errorMessage: error instanceof Error ? error.message : undefined,
    };
  }
}
