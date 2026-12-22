import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getPublicEnv } from '@/config/env';
import {
  buildBookingConfirmationDedupeKey,
  buildReminderDedupeKey,
  buildReceiptSummaryDedupeKey,
  buildSlotOfferDedupeKey,
  buildTurnNearDedupeKey,
  buildReactivationDedupeKey,
  getBillingMonth,
  sendBusinessMessage,
  type Clock,
  type MessageLogPort,
  type MessageProvider,
  type MessageTemplateKey,
  type SendBusinessMessageResult,
} from '@/core';
import {
  resolveVerticalOrDefault,
  getWhatsappTemplateParameterValues,
  renderWhatsappTemplate,
} from '@/verticals';
import { createMessageProvider } from './message-provider-factory';

const businessRowSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  timezone: z.string().min(1),
  address: z.string().nullable(),
  vertical: z.string().min(1),
  whatsapp_monthly_limit: z.number().int().nonnegative(),
});

const customerRowSchema = z.object({
  full_name: z.string().min(1),
  phone_e164: z.string().min(1),
  whatsapp_opt_in: z.boolean(),
  whatsapp_opted_out_at: z.string().nullable(),
});

export interface SendBusinessMessageParams {
  readonly businessId: number;
  readonly customerId: number;
  readonly templateKey: MessageTemplateKey;
  readonly dedupeKey?: string;
  readonly variables: Readonly<Record<string, string>>;
  readonly provider?: MessageProvider;
}

export function buildDefaultDedupeKey(
  templateKey: MessageTemplateKey,
  entityId: number,
  now: Date,
  timeZone: string = 'America/Bogota',
): string {
  switch (templateKey) {
    case 'booking_confirmation':
      return buildBookingConfirmationDedupeKey(entityId);
    case 'appointment_reminder':
      return buildReminderDedupeKey(entityId);
    case 'queue_turn_near':
      return buildTurnNearDedupeKey(entityId);
    case 'slot_available':
      return buildSlotOfferDedupeKey(entityId, now, timeZone);
    case 'reactivation':
      return buildReactivationDedupeKey(entityId, now);
    case 'receipt_summary':
      return buildReceiptSummaryDedupeKey(entityId);
  }
}

export function appBaseUrl(): string {
  return getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/g, '');
}

class SupabaseBlockedMessageLog implements MessageLogPort {
  constructor(private readonly supabase: SupabaseClient) {}

  async recordBlocked(
    entry: Parameters<MessageLogPort['recordBlocked']>[0],
  ): Promise<{ readonly deduplicated: boolean }> {
    const { error } = await this.supabase.from('message_log').insert({
      business_id: entry.businessId,
      customer_id: entry.customerId,
      template_key: entry.templateKey,
      provider: entry.provider,
      status: entry.status,
      dedupe_key: entry.dedupeKey,
      rendered_body: entry.renderedBody,
      billing_month: entry.billingMonth,
      error_message: entry.errorMessage,
    });
    if (error && error.code !== '23505') {
      throw new Error(`No se pudo registrar el mensaje bloqueado: ${error.message}`);
    }
    return { deduplicated: error?.code === '23505' };
  }
}

/**
 * Adapter orchestration around the pure `sendBusinessMessage` use case:
 * loads tenant/customer data, renders the vertical template, evaluates the
 * hard policy rules and persists via the configured provider.
 */
export async function sendMessageToCustomer(
  supabase: SupabaseClient,
  clock: Clock,
  params: SendBusinessMessageParams,
): Promise<SendBusinessMessageResult> {
  const [businessRes, customerRes] = await Promise.all([
    supabase
      .from('businesses')
      .select('name, slug, timezone, address, vertical, whatsapp_monthly_limit')
      .eq('id', params.businessId)
      .single(),
    supabase
      .from('customers')
      .select('full_name, phone_e164, whatsapp_opt_in, whatsapp_opted_out_at')
      .eq('business_id', params.businessId)
      .eq('id', params.customerId)
      .single(),
  ]);

  const business = businessRowSchema.safeParse(businessRes.data);
  const customer = customerRowSchema.safeParse(customerRes.data);
  if (!businessRes.error && businessRes.data === null) {
    throw new Error('No se encontró el negocio para enviar el mensaje.');
  }
  if (businessRes.error || !business.success) {
    throw new Error('No se pudo cargar el negocio para enviar el mensaje.');
  }
  if (customerRes.error || !customer.success) {
    throw new Error('No se pudo cargar el cliente para enviar el mensaje.');
  }

  const biz = business.data;
  const cust = customer.data;
  const now = clock.now();
  const billingMonth = getBillingMonth(now, biz.timezone);
  const dedupeKey =
    params.dedupeKey ?? buildDefaultDedupeKey(params.templateKey, params.customerId, now, biz.timezone);

  const countRes = await supabase
    .from('message_log')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', params.businessId)
    .eq('billing_month', billingMonth)
    .in('status', ['sent', 'simulated']);
  if (countRes.error) {
    throw new Error(`No se pudo contar el uso mensual de mensajes: ${countRes.error.message}`);
  }

  const vertical = resolveVerticalOrDefault(biz.vertical);
  const mergedVariables: Record<string, string> = {
    customerName: cust.full_name,
    businessName: biz.name,
    addressLabel: biz.address ?? '',
    bookingUrl: `${appBaseUrl()}/${biz.slug}`,
    ...params.variables,
  };
  const renderedBody = renderWhatsappTemplate(
    vertical.copy,
    params.templateKey,
    mergedVariables,
  );
  const templateParameters = getWhatsappTemplateParameterValues(
    params.templateKey,
    mergedVariables,
  );

  const provider = params.provider ?? createMessageProvider({ clock, supabase });

  return sendBusinessMessage(
    {
      businessId: params.businessId,
      customerId: params.customerId,
      recipientPhoneE164: cust.phone_e164,
      templateKey: params.templateKey,
      renderedBody,
      templateParameters,
      dedupeKey,
      billingMonth,
      timeZone: biz.timezone,
      now,
      customer: {
        whatsappOptIn: cust.whatsapp_opt_in,
        whatsappOptedOutAt: cust.whatsapp_opted_out_at,
      },
      monthlySentCount: countRes.count ?? 0,
      monthlyLimit: biz.whatsapp_monthly_limit,
    },
    {
      provider,
      log: new SupabaseBlockedMessageLog(supabase),
    },
  );
}
