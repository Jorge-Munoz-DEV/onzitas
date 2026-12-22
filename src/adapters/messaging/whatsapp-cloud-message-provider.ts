import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  validateSendMessageInput,
  type Clock,
  type MessageProvider,
  type MessageTemplateKey,
  type SendMessageInput,
  type SendMessageResult,
} from '@/core';

export const DEFAULT_WHATSAPP_API_VERSION = 'v23.0';
export const META_TEMPLATE_LANGUAGE = 'es_CO';

/** Internal template keys mapped to the template names approved in Meta Business Manager. */
export const META_TEMPLATE_NAMES: Readonly<Record<MessageTemplateKey, string>> = {
  booking_confirmation: 'booking_confirmation',
  appointment_reminder: 'appointment_reminder',
  queue_turn_near: 'turno_por_comenzar',
  slot_available: 'slot_available',
  reactivation: 'reactivation',
  receipt_summary: 'receipt_summary',
};

function normalizeTemplateParameter(value: string): string {
  return value.trim().length === 0 ? '-' : value;
}
const DEFAULT_GRAPH_BASE_URL = 'https://graph.facebook.com';
const REQUEST_TIMEOUT_MS = 10_000;

export interface WhatsAppCloudMessageProviderOptions {
  readonly clock: Clock;
  readonly supabase: SupabaseClient;
  readonly accessToken: string;
  readonly phoneNumberId: string;
  readonly apiVersion?: string;
  readonly graphBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

interface MessageLogLookupRow {
  readonly id: number;
  readonly status: string;
  readonly sent_at: string | null;
  readonly external_message_id: string | null;
  readonly error_message: string | null;
}

function duplicatedFromRow(
  provider: 'whatsapp_cloud',
  row: MessageLogLookupRow,
  now: Date,
): SendMessageResult {
  if (row.status === 'sent' || row.status === 'simulated') {
    return {
      provider,
      status: row.status,
      sentAt: row.sent_at ? new Date(row.sent_at) : now,
      deduplicated: true,
      ...(row.external_message_id ? { externalMessageId: row.external_message_id } : {}),
    };
  }
  if (row.status === 'failed') {
    return {
      provider,
      status: 'failed',
      sentAt: null,
      deduplicated: true,
      ...(row.external_message_id ? { externalMessageId: row.external_message_id } : {}),
      errorMessage: row.error_message ?? 'whatsapp_message_failed',
    };
  }
  return {
    provider,
    status: 'sent',
    sentAt: row.sent_at ? new Date(row.sent_at) : now,
    deduplicated: true,
    ...(row.external_message_id ? { externalMessageId: row.external_message_id } : {}),
  };
}

/**
 * Meta WhatsApp Cloud API provider (SPEC §11). Sends the approved message
 * template as `type: 'template'` with positional body parameters, stores the
 * returned `wamid` as `external_message_id` and keeps the same tenant-scoped
 * dedupe contract as `SimulatorMessageProvider`.
 */
export class WhatsAppCloudMessageProvider implements MessageProvider {
  readonly name = 'whatsapp_cloud' as const;
  private readonly clock: Clock;
  private readonly supabase: SupabaseClient;
  private readonly accessToken: string;
  private readonly phoneNumberId: string;
  private readonly apiVersion: string;
  private readonly graphBaseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WhatsAppCloudMessageProviderOptions) {
    if (!options.accessToken.trim()) {
      throw new Error('WHATSAPP_ACCESS_TOKEN es obligatorio para WhatsAppCloudMessageProvider.');
    }
    if (!options.phoneNumberId.trim()) {
      throw new Error(
        'WHATSAPP_PHONE_NUMBER_ID es obligatorio para WhatsAppCloudMessageProvider.',
      );
    }
    this.clock = options.clock;
    this.supabase = options.supabase;
    this.accessToken = options.accessToken;
    this.phoneNumberId = options.phoneNumberId;
    this.apiVersion = options.apiVersion?.trim() || DEFAULT_WHATSAPP_API_VERSION;
    this.graphBaseUrl = (options.graphBaseUrl ?? DEFAULT_GRAPH_BASE_URL).replace(/\/+$/g, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private get messagesEndpoint(): string {
    return `${this.graphBaseUrl}/${this.apiVersion}/${this.phoneNumberId}/messages`;
  }

  private async findExistingRow(input: SendMessageInput): Promise<MessageLogLookupRow | null> {
    const { data, error } = await this.supabase
      .from('message_log')
      .select('id, status, sent_at, external_message_id, error_message')
      .eq('business_id', input.businessId)
      .eq('dedupe_key', input.dedupeKey)
      .maybeSingle<MessageLogLookupRow>();
    if (error) {
      throw error;
    }
    return data;
  }

  async send(rawInput: SendMessageInput): Promise<SendMessageResult> {
    const input = validateSendMessageInput(rawInput);
    const now = this.clock.now();

    let existing: MessageLogLookupRow | null;
    try {
      existing = await this.findExistingRow(input);
    } catch (error) {
      return {
        provider: this.name,
        status: 'failed',
        sentAt: null,
        deduplicated: false,
        errorMessage:
          error instanceof Error ? error.message : 'whatsapp_dedupe_lookup_failed',
      };
    }
    if (existing) {
      return duplicatedFromRow(this.name, existing, now);
    }

    const to = input.recipientPhoneE164.replace(/^\+/, '');
    const templateParameters = input.templateParameters;
    if (!templateParameters || templateParameters.length === 0) {
      return {
        provider: this.name,
        status: 'failed',
        sentAt: null,
        deduplicated: false,
        errorMessage: 'whatsapp_cloud_missing_template_parameters',
      };
    }

    let externalMessageId: string;
    try {
      const response = await this.fetchImpl(this.messagesEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: META_TEMPLATE_NAMES[input.templateKey],
            language: { code: META_TEMPLATE_LANGUAGE },
            components: [
              {
                type: 'body',
                parameters: templateParameters.map((value) => ({
                  type: 'text',
                  text: normalizeTemplateParameter(value),
                })),
              },
            ],
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        return {
          provider: this.name,
          status: 'failed',
          sentAt: null,
          deduplicated: false,
          errorMessage: `whatsapp_cloud_${response.status}: ${errorText.trim().slice(0, 300)}`.trim(),
        };
      }

      const payload = (await response.json().catch(() => null)) as unknown;
      const messageId =
        typeof payload === 'object' &&
        payload !== null &&
        'messages' in payload &&
        Array.isArray((payload as { messages?: unknown }).messages)
          ? ((payload as { messages: Array<{ id?: unknown }> }).messages[0]?.id ?? null)
          : null;
      if (typeof messageId !== 'string' || messageId.trim().length === 0) {
        return {
          provider: this.name,
          status: 'failed',
          sentAt: null,
          deduplicated: false,
          errorMessage: 'whatsapp_cloud_missing_message_id',
        };
      }
      externalMessageId = messageId;
    } catch (error) {
      return {
        provider: this.name,
        status: 'failed',
        sentAt: null,
        deduplicated: false,
        errorMessage:
          error instanceof Error ? `whatsapp_cloud_request_failed: ${error.message}` : 'whatsapp_cloud_request_failed',
      };
    }

    const { error: insertError } = await this.supabase.from('message_log').insert({
      business_id: input.businessId,
      customer_id: input.customerId,
      template_key: input.templateKey,
      provider: this.name,
      status: 'sent',
      dedupe_key: input.dedupeKey,
      rendered_body: input.renderedBody,
      billing_month: input.billingMonth,
      sent_at: now.toISOString(),
      external_message_id: externalMessageId,
    });

    if (insertError) {
      if (insertError.code === '23505') {
        try {
          const winner = await this.findExistingRow(input);
          if (winner) {
            return duplicatedFromRow(this.name, winner, now);
          }
        } catch {
          // Fall through to the delivered result: Meta already accepted the message.
        }
        return {
          provider: this.name,
          status: 'sent',
          sentAt: now,
          deduplicated: true,
          externalMessageId,
        };
      }
      return {
        provider: this.name,
        status: 'sent',
        sentAt: now,
        deduplicated: false,
        externalMessageId,
        errorMessage: insertError.message,
      };
    }

    return {
      provider: this.name,
      status: 'sent',
      sentAt: now,
      deduplicated: false,
      externalMessageId,
    };
  }
}
