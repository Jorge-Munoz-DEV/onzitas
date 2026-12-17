import type { SupabaseClient } from '@supabase/supabase-js';
import {
  validateSendMessageInput,
  type Clock,
  type MessageProvider,
  type SendMessageInput,
  type SendMessageResult,
} from '@/core';

export interface SimulatedMessageRecord extends SendMessageInput {
  readonly sentAt: Date;
}

export interface SimulatorMessageProviderOptions {
  readonly clock: Clock;
  readonly supabase?: SupabaseClient;
}

interface MessageLogSelectRow {
  readonly id: number;
  readonly sent_at: string | null;
}

function memoryKey(input: Pick<SendMessageInput, 'businessId' | 'dedupeKey'>): string {
  return `${input.businessId}:${input.dedupeKey}`;
}

function duplicatedResult(
  provider: 'simulator',
  dedupeKey: string,
  sentAt: Date | null,
  rowId?: number,
): SendMessageResult {
  return {
    provider,
    status: 'simulated',
    sentAt,
    deduplicated: true,
    externalMessageId: rowId !== undefined ? `sim:${rowId}` : `sim:${dedupeKey}`,
  };
}

export class SimulatorMessageProvider implements MessageProvider {
  readonly name = 'simulator' as const;
  private readonly clock: Clock;
  private readonly supabase: SupabaseClient | undefined;
  private readonly history = new Map<string, SimulatedMessageRecord>();

  constructor(options: SimulatorMessageProviderOptions) {
    this.clock = options.clock;
    this.supabase = options.supabase;
  }

  async send(rawInput: SendMessageInput): Promise<SendMessageResult> {
    const input = validateSendMessageInput(rawInput);

    const existingMemory = this.history.get(memoryKey(input));
    if (existingMemory && !this.supabase) {
      return duplicatedResult(this.name, input.dedupeKey, existingMemory.sentAt);
    }

    const now = this.clock.now();

    if (this.supabase) {
      const { data: existingRow, error: lookupError } = await this.supabase
        .from('message_log')
        .select('id, sent_at')
        .eq('business_id', input.businessId)
        .eq('dedupe_key', input.dedupeKey)
        .maybeSingle<MessageLogSelectRow>();

      if (lookupError) {
        return {
          provider: this.name,
          status: 'failed',
          sentAt: null,
          deduplicated: false,
          errorMessage: lookupError.message,
        };
      }

      if (existingRow) {
        const persistedAt = existingRow.sent_at ? new Date(existingRow.sent_at) : now;
        return duplicatedResult(this.name, input.dedupeKey, persistedAt, existingRow.id);
      }

      const { data: insertedRow, error: insertError } = await this.supabase
        .from('message_log')
        .insert({
          business_id: input.businessId,
          customer_id: input.customerId,
          template_key: input.templateKey,
          provider: this.name,
          status: 'simulated',
          dedupe_key: input.dedupeKey,
          rendered_body: input.renderedBody,
          billing_month: input.billingMonth,
          sent_at: now.toISOString(),
        })
        .select('id, sent_at')
        .single<MessageLogSelectRow>();

      if (insertError) {
        if (insertError.code === '23505') {
          // Another concurrent worker inserted the same (business_id, dedupe_key);
          // the retry must be reported as deduplicated, never as failed (DT-AUD-MSG-RACE).
          const { data: winnerRow } = await this.supabase
            .from('message_log')
            .select('id, sent_at')
            .eq('business_id', input.businessId)
            .eq('dedupe_key', input.dedupeKey)
            .maybeSingle<MessageLogSelectRow>();
          const persistedAt = winnerRow?.sent_at ? new Date(winnerRow.sent_at) : now;
          return duplicatedResult(this.name, input.dedupeKey, persistedAt, winnerRow?.id);
        }
        return {
          provider: this.name,
          status: 'failed',
          sentAt: null,
          deduplicated: false,
          errorMessage: insertError.message,
        };
      }

      const record: SimulatedMessageRecord = { ...input, sentAt: now };
      this.history.set(memoryKey(input), record);

      return {
        provider: this.name,
        status: 'simulated',
        sentAt: now,
        deduplicated: false,
        externalMessageId: `sim:${insertedRow.id}`,
      };
    }

    const record: SimulatedMessageRecord = { ...input, sentAt: now };
    this.history.set(memoryKey(input), record);

    return {
      provider: this.name,
      status: 'simulated',
      sentAt: now,
      deduplicated: false,
      externalMessageId: `sim:${input.dedupeKey}`,
    };
  }

  getDispatchedMessages(): ReadonlyArray<SimulatedMessageRecord> {
    return Array.from(this.history.values());
  }

  clear(): void {
    this.history.clear();
  }
}
