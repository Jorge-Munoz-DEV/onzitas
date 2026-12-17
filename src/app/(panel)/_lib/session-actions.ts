'use server';

import { revalidatePath } from 'next/cache';
import { SystemClock } from '@/adapters/clock/system-clock';
import { sendMessageToCustomer } from '@/adapters/messaging/business-message';
import { notifyQueueTurnNear } from '@/adapters/messaging/notification-triggers';
import { confirmPaymentInputSchema } from '@/adapters/session/session-schema';
import {
  submitConfirmPayment,
  submitFinishSession,
  submitSetSessionExtra,
  submitStartSession,
} from '@/adapters/session/professional-session';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import {
  buildReceiptSummaryDedupeKey,
  formatCopLabel,
  type ConfirmPaymentResult,
  type SendBusinessMessageResult,
  type SessionFinishResult,
  type SessionSourceType,
  type SessionStartResult,
  type SetSessionExtraResult,
} from '@/core';
import { resolveOwnedBusinessContext } from './owned-business';

export type SendReceiptSummaryResult =
  | {
      readonly ok: true;
      readonly status: SendBusinessMessageResult['status'];
      readonly deduplicated: boolean;
    }
  | { readonly ok: false; readonly code: 'unavailable' | 'not_found' | 'error' };

export async function startSessionAction(input: {
  readonly sourceType: SessionSourceType;
  readonly sourceUuid: string;
}): Promise<SessionStartResult> {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitStartSession(supabase, input);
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
      // Notifications must never break session start.
    }
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
    revalidatePath('/agenda');
    revalidatePath('/mensajes');
  }
  return result;
}

export async function finishSessionAction(input: {
  readonly sessionUuid: string;
}): Promise<SessionFinishResult> {
  const user = await requireOnboardedProfessionalUser('/hoy/sesion');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitFinishSession(supabase, input);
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
      // Notifications must never break session finish.
    }
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
    revalidatePath('/agenda');
    revalidatePath('/mensajes');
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

export async function confirmPaymentAction(input: {
  readonly receiptUuid: string;
  readonly paymentMethodCode: string;
  readonly amountCop: number;
  readonly tipCop: number;
}): Promise<ConfirmPaymentResult> {
  const parsed = confirmPaymentInputSchema.safeParse(input);
  if (!parsed.success) {
    await requireOnboardedProfessionalUser('/hoy');
    return { ok: false, code: 'invalid_input' };
  }

  await requireOnboardedProfessionalUser(`/hoy/recibo/${parsed.data.receiptUuid}`);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const result = await submitConfirmPayment(supabase, parsed.data);
  if (result.ok) {
    revalidatePath('/hoy');
    revalidatePath('/hoy/sesion');
    revalidatePath(`/hoy/recibo/${parsed.data.receiptUuid}`);
  }
  return result;
}

export async function sendReceiptSummaryAction(input: {
  readonly receiptUuid: string;
}): Promise<SendReceiptSummaryResult> {
  const user = await requireOnboardedProfessionalUser(`/hoy/recibo/${input.receiptUuid}`);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.receiptUuid)
  ) {
    return { ok: false, code: 'not_found' };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }
  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    return { ok: false, code: 'unavailable' };
  }

  const { data: receipt, error: receiptError } = await supabase
    .from('receipts')
    .select('id, customer_id, session_id, subtotal_cop')
    .eq('uuid', input.receiptUuid)
    .eq('business_id', owned.businessId)
    .eq('professional_id', owned.professionalId)
    .maybeSingle<{
      id: number;
      customer_id: number;
      session_id: number;
      subtotal_cop: number;
    }>();
  if (receiptError) {
    return { ok: false, code: 'error' };
  }
  if (!receipt) {
    return { ok: false, code: 'not_found' };
  }

  const { data: items, error: itemsError } = await supabase
    .from('session_items')
    .select('service_name_snapshot, unit_price_cop, quantity')
    .eq('session_id', receipt.session_id)
    .eq('business_id', owned.businessId)
    .order('id', { ascending: true });
  if (itemsError) {
    return { ok: false, code: 'error' };
  }

  const itemsSummary =
    (items ?? [])
      .map(
        (item) =>
          `${item.service_name_snapshot} x${item.quantity} (${formatCopLabel(
            item.unit_price_cop * item.quantity,
          )})`,
      )
      .join(' · ') || 'Servicios de la atención';

  try {
    const result = await sendMessageToCustomer(supabase, new SystemClock(), {
      businessId: owned.businessId,
      customerId: receipt.customer_id,
      templateKey: 'receipt_summary',
      dedupeKey: buildReceiptSummaryDedupeKey(receipt.id),
      variables: {
        itemsSummary,
        totalCopLabel: formatCopLabel(receipt.subtotal_cop),
      },
    });
    revalidatePath('/mensajes');
    revalidatePath(`/hoy/recibo/${input.receiptUuid}`);
    return { ok: true, status: result.status, deduplicated: result.deduplicated };
  } catch {
    return { ok: false, code: 'error' };
  }
}
