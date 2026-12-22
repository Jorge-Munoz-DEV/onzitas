export const MESSAGE_TEMPLATE_KEYS = [
  'booking_confirmation',
  'appointment_reminder',
  'queue_turn_near',
  'slot_available',
  'reactivation',
  'receipt_summary',
] as const;

export type MessageTemplateKey = (typeof MESSAGE_TEMPLATE_KEYS)[number];

export const MESSAGE_PROVIDERS = ['simulator', 'whatsapp_cloud'] as const;
export type MessageProviderName = (typeof MESSAGE_PROVIDERS)[number];

export const MESSAGE_LOG_STATUSES = [
  'queued',
  'sent',
  'simulated',
  'blocked_limit',
  'blocked_opt_out',
  'blocked_quiet_hours',
  'failed',
] as const;

export type MessageLogStatus = (typeof MESSAGE_LOG_STATUSES)[number];

export interface SendMessageInput {
  readonly businessId: number;
  readonly customerId: number;
  readonly recipientPhoneE164: string;
  readonly templateKey: MessageTemplateKey;
  readonly renderedBody: string;
  readonly templateParameters?: readonly string[];
  readonly dedupeKey: string;
  readonly billingMonth: string;
}

export interface SendMessageResult {
  readonly provider: MessageProviderName;
  readonly status: 'sent' | 'simulated' | 'failed';
  readonly sentAt: Date | null;
  readonly deduplicated: boolean;
  readonly externalMessageId?: string;
  readonly errorMessage?: string;
}

export interface MessageProvider {
  readonly name: MessageProviderName;
  send(input: SendMessageInput): Promise<SendMessageResult>;
}

const E164_REGEX = /^\+[1-9][0-9]{7,14}$/;
const BILLING_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function validateSendMessageInput(input: SendMessageInput): SendMessageInput {
  if (!Number.isInteger(input.businessId) || input.businessId <= 0) {
    throw new Error('businessId debe ser un entero positivo.');
  }
  if (!Number.isInteger(input.customerId) || input.customerId <= 0) {
    throw new Error('customerId debe ser un entero positivo.');
  }
  if (!E164_REGEX.test(input.recipientPhoneE164)) {
    throw new Error('El teléfono debe estar en formato E.164 (ej. +573001234567).');
  }
  if (!(MESSAGE_TEMPLATE_KEYS as readonly string[]).includes(input.templateKey)) {
    throw new Error('Plantilla de mensaje inválida.');
  }
  if (input.renderedBody.trim().length === 0) {
    throw new Error('El cuerpo del mensaje no puede estar vacío.');
  }
  if (input.templateParameters !== undefined) {
    if (
      !Array.isArray(input.templateParameters) ||
      input.templateParameters.length === 0 ||
      input.templateParameters.some((value) => typeof value !== 'string')
    ) {
      throw new Error('templateParameters debe ser una lista no vacía de textos.');
    }
  }
  if (input.dedupeKey.trim().length === 0) {
    throw new Error('dedupeKey es obligatorio.');
  }
  if (!BILLING_MONTH_REGEX.test(input.billingMonth)) {
    throw new Error('billingMonth debe tener formato YYYY-MM.');
  }
  return input;
}
