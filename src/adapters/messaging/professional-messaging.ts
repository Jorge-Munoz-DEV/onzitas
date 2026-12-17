import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  getBillingMonth,
  MESSAGE_LOG_STATUSES,
  MESSAGE_PROVIDERS,
  MESSAGE_TEMPLATE_KEYS,
  type Clock,
  type MessageLogStatus,
  type MessageProviderName,
  type MessageTemplateKey,
} from '@/core';

const messageLogRowSchema = z.object({
  id: z.number().int().positive(),
  customer_id: z.number().int().positive(),
  template_key: z.enum(MESSAGE_TEMPLATE_KEYS),
  provider: z.enum(MESSAGE_PROVIDERS),
  status: z.enum(MESSAGE_LOG_STATUSES),
  dedupe_key: z.string(),
  rendered_body: z.string(),
  billing_month: z.string(),
  error_message: z.string().nullable(),
  sent_at: z.string().nullable(),
  created_at: z.string(),
});

const messageLogRowsSchema = z.array(messageLogRowSchema);

const customerOptionRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    full_name: z.string().min(1),
    phone_e164: z.string().min(1),
    whatsapp_opt_in: z.boolean(),
    whatsapp_opted_out_at: z.string().nullable(),
  }),
);

const businessLimitSchema = z.object({
  whatsapp_monthly_limit: z.number().int().nonnegative(),
});

export interface MessagingInboxEntry {
  readonly id: number;
  readonly customerId: number;
  readonly customerName: string;
  readonly templateKey: MessageTemplateKey;
  readonly provider: MessageProviderName;
  readonly status: MessageLogStatus;
  readonly dedupeKey: string;
  readonly renderedBody: string;
  readonly errorMessage: string | null;
  readonly sentAt: string | null;
  readonly createdAt: string;
}

export interface MessagingCustomerOption {
  readonly id: number;
  readonly fullName: string;
  readonly phoneE164: string;
  readonly whatsappOptIn: boolean;
  readonly whatsappOptedOutAt: string | null;
}

export interface ProfessionalMessagingView {
  readonly billingMonth: string;
  readonly monthlyLimit: number;
  readonly monthlyUsed: number;
  readonly limitReached: boolean;
  readonly entries: readonly MessagingInboxEntry[];
  readonly customers: readonly MessagingCustomerOption[];
}

const INBOX_LIMIT = 50;

export async function loadProfessionalMessagingCenter(
  supabase: SupabaseClient,
  clock: Clock,
  tenant: { readonly businessId: number; readonly timeZone: string },
): Promise<ProfessionalMessagingView> {
  const now = clock.now();
  const billingMonth = getBillingMonth(now, tenant.timeZone);

  const [businessRes, logRes, countRes, customersRes] = await Promise.all([
    supabase
      .from('businesses')
      .select('whatsapp_monthly_limit')
      .eq('id', tenant.businessId)
      .single(),
    supabase
      .from('message_log')
      .select(
        'id, customer_id, template_key, provider, status, dedupe_key, rendered_body, billing_month, error_message, sent_at, created_at',
      )
      .eq('business_id', tenant.businessId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(INBOX_LIMIT),
    supabase
      .from('message_log')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', tenant.businessId)
      .eq('billing_month', billingMonth)
      .in('status', ['sent', 'simulated']),
    supabase
      .from('customers')
      .select('id, full_name, phone_e164, whatsapp_opt_in, whatsapp_opted_out_at')
      .eq('business_id', tenant.businessId)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(30),
  ]);

  if (businessRes.error || logRes.error || countRes.error || customersRes.error) {
    throw new Error('No se pudo cargar la bandeja de mensajes.');
  }
  const parsedBusiness = businessLimitSchema.safeParse(businessRes.data);
  const parsedLogs = messageLogRowsSchema.safeParse(logRes.data);
  const parsedCustomers = customerOptionRowsSchema.safeParse(customersRes.data);
  if (!parsedBusiness.success || !parsedLogs.success || !parsedCustomers.success) {
    throw new Error('Los datos de la bandeja de mensajes no son válidos.');
  }

  const customerIds = Array.from(new Set(parsedLogs.data.map((row) => row.customer_id)));
  const nameById = new Map<number, string>();
  if (customerIds.length > 0) {
    const { data: logCustomers, error: logCustomersError } = await supabase
      .from('customers')
      .select('id, full_name')
      .eq('business_id', tenant.businessId)
      .in('id', customerIds);
    if (logCustomersError) {
      throw new Error('No se pudieron cargar los clientes de la bandeja.');
    }
    for (const row of logCustomers ?? []) {
      if (
        typeof row === 'object' &&
        row !== null &&
        'id' in row &&
        'full_name' in row &&
        typeof row.id === 'number' &&
        typeof row.full_name === 'string'
      ) {
        nameById.set(row.id, row.full_name);
      }
    }
  }

  const monthlyLimit = parsedBusiness.data.whatsapp_monthly_limit;
  const monthlyUsed = countRes.count ?? 0;

  return {
    billingMonth,
    monthlyLimit,
    monthlyUsed,
    limitReached: monthlyUsed >= monthlyLimit,
    entries: parsedLogs.data.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      customerName: nameById.get(row.customer_id) ?? 'Cliente',
      templateKey: row.template_key,
      provider: row.provider,
      status: row.status,
      dedupeKey: row.dedupe_key,
      renderedBody: row.rendered_body,
      errorMessage: row.error_message,
      sentAt: row.sent_at,
      createdAt: row.created_at,
    })),
    customers: parsedCustomers.data.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      phoneE164: row.phone_e164,
      whatsappOptIn: row.whatsapp_opt_in,
      whatsappOptedOutAt: row.whatsapp_opted_out_at,
    })),
  };
}
