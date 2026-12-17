import type { MessageTemplateKey } from '../ports/message-provider';

export const DEFAULT_MESSAGING_TIME_ZONE = 'America/Bogota';

export const WHATSAPP_OPT_OUT_KEYWORD = 'BAJA';
export const WHATSAPP_OPT_OUT_INSTRUCTION =
  'Responde BAJA para no recibir más mensajes.';

export const MESSAGING_WINDOW_START_HOUR = 7;
export const MESSAGING_WINDOW_END_HOUR = 21;

export const AUTOMATED_MESSAGE_TEMPLATES: readonly MessageTemplateKey[] = [
  'appointment_reminder',
  'queue_turn_near',
  'slot_available',
  'reactivation',
];

export const APPOINTMENT_REMINDER_MIN_WINDOW_MIN = 115;
export const APPOINTMENT_REMINDER_MAX_WINDOW_MIN = 125;
export const EARLY_REMINDER_START_MINUTE_OF_DAY = 7 * 60 + 5;
export const EARLY_REMINDER_END_MINUTE_OF_DAY = 7 * 60 + 10;
export const EARLY_REMINDER_BEFORE_HOUR = 9;

export const REACTIVATION_INACTIVE_DAYS = 14;
export const REACTIVATION_WINDOW_START_HOUR = 10;
export const REACTIVATION_WINDOW_END_HOUR = 11;
export const REACTIVATION_REQUIRED_SLOTS = 2;

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const REACTIVATION_CYCLE_MS = REACTIVATION_INACTIVE_DAYS * MS_PER_DAY;

export interface ZonedDateTimeParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

export function getZonedDateTimeParts(
  instant: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): ZonedDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number.parseInt(found.value, 10) : 0;
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
    second: read('second'),
  };
}

export function getBillingMonth(
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): string {
  const parts = getZonedDateTimeParts(now, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}`;
}

export function getLocalStamp(
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): string {
  const parts = getZonedDateTimeParts(now, timeZone);
  return `${parts.year}${String(parts.month).padStart(2, '0')}${String(parts.day).padStart(
    2,
    '0',
  )}${String(parts.hour).padStart(2, '0')}${String(parts.minute).padStart(2, '0')}`;
}

export function isAutomatedMessageTemplate(templateKey: MessageTemplateKey): boolean {
  return AUTOMATED_MESSAGE_TEMPLATES.includes(templateKey);
}

/**
 * Allowed window is [07:00, 21:00) in the business time zone. Automated
 * templates are blocked outside it; immediate ones (booking/receipt) are not.
 */
export function isWithinMessagingWindow(
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): boolean {
  const parts = getZonedDateTimeParts(now, timeZone);
  return parts.hour >= MESSAGING_WINDOW_START_HOUR && parts.hour < MESSAGING_WINDOW_END_HOUR;
}

export interface MessagingCustomerState {
  readonly whatsappOptIn: boolean;
  readonly whatsappOptedOutAt: string | Date | null;
}

export type MessagePolicyBlockedStatus =
  | 'blocked_opt_out'
  | 'blocked_limit'
  | 'blocked_quiet_hours';

export interface EvaluateMessagePolicyInput {
  readonly templateKey: MessageTemplateKey;
  readonly now: Date;
  readonly timeZone?: string;
  readonly customer: MessagingCustomerState;
  readonly monthlySentCount: number;
  readonly monthlyLimit: number;
}

export type MessagePolicyDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly status: MessagePolicyBlockedStatus;
      readonly reason: string;
    };

export function hasWhatsappConsent(customer: MessagingCustomerState): boolean {
  return customer.whatsappOptIn && customer.whatsappOptedOutAt === null;
}

/**
 * Evaluates the hard messaging rules in the exact order required by SPEC §11:
 * opt-out -> monthly cap -> allowed hours (automated templates only).
 * Dedupe is enforced by the unique `message_log (business_id, dedupe_key)`
 * constraint and the opt-out footer is verified at render time.
 */
export function evaluateMessagePolicy(input: EvaluateMessagePolicyInput): MessagePolicyDecision {
  if (!hasWhatsappConsent(input.customer)) {
    return {
      allowed: false,
      status: 'blocked_opt_out',
      reason: 'customer_without_whatsapp_consent',
    };
  }
  if (input.monthlyLimit <= 0 || input.monthlySentCount >= input.monthlyLimit) {
    return {
      allowed: false,
      status: 'blocked_limit',
      reason: 'monthly_whatsapp_limit_reached',
    };
  }
  const timeZone = input.timeZone ?? DEFAULT_MESSAGING_TIME_ZONE;
  if (
    isAutomatedMessageTemplate(input.templateKey) &&
    !isWithinMessagingWindow(input.now, timeZone)
  ) {
    return {
      allowed: false,
      status: 'blocked_quiet_hours',
      reason: 'outside_allowed_messaging_window',
    };
  }
  return { allowed: true };
}

export function isWhatsappOptOutCommand(text: string): boolean {
  const normalized = text.trim().replace(/[.!]+$/g, '').trim().toUpperCase();
  return normalized === WHATSAPP_OPT_OUT_KEYWORD;
}

export interface OptOutTransition {
  readonly whatsappOptIn: false;
  readonly whatsappOptedOutAt: string;
}

export function applyOptOutTransition(now: Date): OptOutTransition {
  return {
    whatsappOptIn: false,
    whatsappOptedOutAt: now.toISOString(),
  };
}

export function hasOptOutInstruction(renderedBody: string): boolean {
  return renderedBody.includes(WHATSAPP_OPT_OUT_INSTRUCTION);
}

export function buildBookingConfirmationDedupeKey(appointmentId: number): string {
  return `booking_confirmation:${appointmentId}`;
}

export function buildReminderDedupeKey(appointmentId: number): string {
  return `reminder_2h:${appointmentId}`;
}

export function buildTurnNearDedupeKey(queueEntryId: number): string {
  return `turn_near:${queueEntryId}`;
}

export function buildSlotOfferDedupeKey(
  queueEntryId: number,
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): string {
  return `slot_offer:${queueEntryId}:${getLocalStamp(now, timeZone)}`;
}

export function getReactivationCycle(now: Date): number {
  return Math.floor(now.getTime() / REACTIVATION_CYCLE_MS);
}

export function buildReactivationDedupeKey(customerId: number, now: Date): string {
  return `reactivation:${customerId}:${getReactivationCycle(now)}`;
}

export function buildReceiptSummaryDedupeKey(receiptId: number): string {
  return `receipt_summary:${receiptId}`;
}

function toTimestampMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/**
 * SPEC §11 reminder window: appointment must be 115–125 minutes away, or the
 * cron runs at 07:05 local for same-day appointments starting before 09:00.
 */
export function isAppointmentReminderDue(
  startsAt: Date | string,
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): boolean {
  const startMs = toTimestampMs(startsAt);
  const nowMs = now.getTime();
  if (!Number.isFinite(startMs) || startMs <= nowMs) {
    return false;
  }
  const minutesUntil = (startMs - nowMs) / MS_PER_MINUTE;
  if (
    minutesUntil >= APPOINTMENT_REMINDER_MIN_WINDOW_MIN &&
    minutesUntil <= APPOINTMENT_REMINDER_MAX_WINDOW_MIN
  ) {
    return true;
  }

  const nowParts = getZonedDateTimeParts(now, timeZone);
  const minuteOfDay = nowParts.hour * 60 + nowParts.minute;
  if (
    minuteOfDay < EARLY_REMINDER_START_MINUTE_OF_DAY ||
    minuteOfDay >= EARLY_REMINDER_END_MINUTE_OF_DAY
  ) {
    return false;
  }
  const startParts = getZonedDateTimeParts(new Date(startMs), timeZone);
  const sameLocalDate =
    startParts.year === nowParts.year &&
    startParts.month === nowParts.month &&
    startParts.day === nowParts.day;
  return sameLocalDate && startParts.hour < EARLY_REMINDER_BEFORE_HOUR;
}

export function isReactivationWindowOpen(
  now: Date,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): boolean {
  const parts = getZonedDateTimeParts(now, timeZone);
  return parts.hour >= REACTIVATION_WINDOW_START_HOUR && parts.hour < REACTIVATION_WINDOW_END_HOUR;
}

export interface ReactivationEligibilityInput {
  readonly lastCompletedSessionAt: Date | string | null;
  readonly now: Date;
  readonly hasActiveFutureAppointment: boolean;
  readonly availableSlotCount: number;
}

export function isReactivationEligible(input: ReactivationEligibilityInput): boolean {
  if (!input.lastCompletedSessionAt) {
    return false;
  }
  const lastMs = toTimestampMs(input.lastCompletedSessionAt);
  const nowMs = input.now.getTime();
  if (!Number.isFinite(lastMs) || lastMs > nowMs) {
    return false;
  }
  if (nowMs - lastMs < REACTIVATION_INACTIVE_DAYS * MS_PER_DAY) {
    return false;
  }
  if (input.hasActiveFutureAppointment) {
    return false;
  }
  return input.availableSlotCount >= REACTIVATION_REQUIRED_SLOTS;
}

export function formatCopLabel(amountCop: number): string {
  const safe = Number.isInteger(amountCop) && amountCop >= 0 ? amountCop : 0;
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(safe)}`;
}

/** Human label for messages, e.g. "jue, 17 dic · 15:30". */
export function formatMessageDateTimeLabel(
  instant: Date | string,
  timeZone: string = DEFAULT_MESSAGING_TIME_ZONE,
): string {
  const date = instant instanceof Date ? instant : new Date(instant);
  const dateLabel = new Intl.DateTimeFormat('es-CO', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat('es-CO', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `${dateLabel} · ${timeLabel}`;
}
