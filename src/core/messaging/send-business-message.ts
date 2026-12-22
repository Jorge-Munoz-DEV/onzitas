import type { MessageProvider } from '../ports/message-provider';
import {
  validateSendMessageInput,
  type MessageProviderName,
  type MessageTemplateKey,
  type SendMessageInput,
  type SendMessageResult,
} from '../ports/message-provider';
import {
  evaluateMessagePolicy,
  hasOptOutInstruction,
  type MessagePolicyBlockedStatus,
  type MessagingCustomerState,
} from './policy';

export interface BlockedMessageLogEntry {
  readonly businessId: number;
  readonly customerId: number;
  readonly templateKey: MessageTemplateKey;
  readonly provider: MessageProviderName;
  readonly status: MessagePolicyBlockedStatus;
  readonly dedupeKey: string;
  readonly renderedBody: string;
  readonly billingMonth: string;
  readonly errorMessage: string;
}

export interface BlockedMessageLogResult {
  readonly deduplicated: boolean;
}

export interface MessageLogPort {
  recordBlocked(entry: BlockedMessageLogEntry): Promise<BlockedMessageLogResult>;
}

export interface SendBusinessMessageCommand {
  readonly businessId: number;
  readonly customerId: number;
  readonly recipientPhoneE164: string;
  readonly templateKey: MessageTemplateKey;
  readonly renderedBody: string;
  readonly templateParameters?: readonly string[];
  readonly dedupeKey: string;
  readonly billingMonth: string;
  readonly timeZone?: string;
  readonly now: Date;
  readonly customer: MessagingCustomerState;
  readonly monthlySentCount: number;
  readonly monthlyLimit: number;
}

export type SendBusinessMessageResult =
  | SendMessageResult
  | {
      readonly provider: MessageProviderName;
      readonly status: MessagePolicyBlockedStatus;
      readonly sentAt: null;
      readonly deduplicated: boolean;
      readonly errorMessage: string;
    };

export interface SendBusinessMessageDependencies {
  readonly provider: MessageProvider;
  readonly log: MessageLogPort;
}

/**
 * Central messaging use case (SPEC §11): validates input, applies the hard
 * policy rules in order and only then delegates to the configured provider.
 * Dedupe is enforced by the provider/log unique keys. Blocked outcomes are
 * persisted with a `blocked:` prefix so they stay visible in the inbox without
 * consuming the canonical dedupe key of a future allowed send.
 */
export async function sendBusinessMessage(
  command: SendBusinessMessageCommand,
  deps: SendBusinessMessageDependencies,
): Promise<SendBusinessMessageResult> {
  const input: SendMessageInput = validateSendMessageInput({
    businessId: command.businessId,
    customerId: command.customerId,
    recipientPhoneE164: command.recipientPhoneE164,
    templateKey: command.templateKey,
    renderedBody: command.renderedBody,
    ...(command.templateParameters !== undefined
      ? { templateParameters: command.templateParameters }
      : {}),
    dedupeKey: command.dedupeKey,
    billingMonth: command.billingMonth,
  });

  if (!hasOptOutInstruction(input.renderedBody)) {
    throw new Error('El mensaje no incluye la instrucción obligatoria de BAJA.');
  }

  const decision = evaluateMessagePolicy({
    templateKey: input.templateKey,
    now: command.now,
    ...(command.timeZone ? { timeZone: command.timeZone } : {}),
    customer: command.customer,
    monthlySentCount: command.monthlySentCount,
    monthlyLimit: command.monthlyLimit,
  });

  if (!decision.allowed) {
    const logged = await deps.log.recordBlocked({
      businessId: input.businessId,
      customerId: input.customerId,
      templateKey: input.templateKey,
      provider: deps.provider.name,
      status: decision.status,
      dedupeKey: `blocked:${input.dedupeKey}`,
      renderedBody: input.renderedBody,
      billingMonth: input.billingMonth,
      errorMessage: decision.reason,
    });
    return {
      provider: deps.provider.name,
      status: decision.status,
      sentAt: null,
      deduplicated: logged.deduplicated,
      errorMessage: decision.reason,
    };
  }

  return deps.provider.send(input);
}
