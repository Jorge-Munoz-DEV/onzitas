import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { applyOptOutTransition, isWhatsappOptOutCommand, isValidE164Phone } from '@/core';

export const WHATSAPP_WEBHOOK_PAYLOAD_SCHEMA = z
  .object({
    object: z.literal('whatsapp_business_account'),
    entry: z.array(
      z.object({
        changes: z.array(
          z.object({
            value: z
              .object({
                messages: z
                  .array(
                    z.object({
                      from: z.string().min(1),
                      id: z.string().optional(),
                      type: z.string().optional(),
                      text: z.object({ body: z.string() }).optional(),
                    }),
                  )
                  .optional(),
                statuses: z
                  .array(
                    z.object({
                      id: z.string().min(1),
                      status: z.string().min(1),
                      errors: z
                        .array(
                          z.object({
                            code: z.number().optional(),
                            title: z.string().optional(),
                            message: z.string().optional(),
                          }),
                        )
                        .optional(),
                    }),
                  )
                  .optional(),
              })
              .passthrough(),
          }),
        ),
      }),
    ),
  })
  .passthrough();

export interface WhatsAppWebhookSummary {
  readonly optOuts: number;
  readonly failedStatuses: number;
}

function normalizeWhatsAppSender(rawFrom: string): string | null {
  const trimmed = rawFrom.trim();
  if (trimmed.length === 0) return null;
  const candidate = trimmed.startsWith('+') ? trimmed : `+${trimmed.replace(/[^0-9]/g, '')}`;
  return isValidE164Phone(candidate) ? candidate : null;
}

function formatStatusErrors(
  errors: ReadonlyArray<{ code?: number; title?: string; message?: string }> | undefined,
): string {
  if (!errors || errors.length === 0) {
    return 'whatsapp_delivery_failed';
  }
  return errors
    .map((error) => {
      const parts = [error.title, error.message].filter(
        (part): part is string => typeof part === 'string' && part.trim().length > 0,
      );
      const label = parts.join(': ') || 'whatsapp_delivery_failed';
      return typeof error.code === 'number' ? `${error.code} ${label}` : label;
    })
    .join(' | ')
    .slice(0, 500);
}

/**
 * Applies a verified Meta webhook payload: incoming `BAJA` messages opt the
 * matching customer phone out across tenants, and failed delivery statuses
 * mark the corresponding `message_log` row as failed (freeing monthly quota).
 */
export async function processWhatsAppWebhook(
  supabase: SupabaseClient,
  rawPayload: unknown,
  now: Date,
): Promise<WhatsAppWebhookSummary> {
  const parsed = WHATSAPP_WEBHOOK_PAYLOAD_SCHEMA.safeParse(rawPayload);
  if (!parsed.success) {
    throw new Error('invalid_whatsapp_webhook_payload');
  }

  let optOuts = 0;
  let failedStatuses = 0;
  const optOutTransition = applyOptOutTransition(now);

  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      for (const message of change.value.messages ?? []) {
        const textBody = message.text?.body;
        if (!textBody || !isWhatsappOptOutCommand(textBody)) {
          continue;
        }
        const phone = normalizeWhatsAppSender(message.from);
        if (!phone) {
          continue;
        }
        const { data: updated, error } = await supabase
          .from('customers')
          .update({
            whatsapp_opt_in: optOutTransition.whatsappOptIn,
            whatsapp_opted_out_at: optOutTransition.whatsappOptedOutAt,
          })
          .eq('phone_e164', phone)
          .select('id');
        if (error) {
          throw new Error(`No se pudo procesar BAJA para ${phone}: ${error.message}`);
        }
        optOuts += Array.isArray(updated) ? updated.length : 0;
      }

      for (const status of change.value.statuses ?? []) {
        if (status.status !== 'failed') {
          continue;
        }
        const { data: updated, error } = await supabase
          .from('message_log')
          .update({
            status: 'failed',
            error_message: formatStatusErrors(status.errors),
          })
          .eq('provider', 'whatsapp_cloud')
          .eq('external_message_id', status.id)
          .select('id');
        if (error) {
          throw new Error(`No se pudo actualizar el estado de ${status.id}: ${error.message}`);
        }
        failedStatuses += Array.isArray(updated) ? updated.length : 0;
      }
    }
  }

  return { optOuts, failedStatuses };
}
