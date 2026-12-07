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

    const existingMemory = this.history.get(input.dedupeKey);
    if (existingMemory && !this.supabase) {
      return {
        provider: this.name,
        status: 'simulated',
        sentAt: existingMemory.sentAt,
        deduplicated: true,
        externalMessageId: `sim:${input.dedupeKey}`,
      };
    }

    const now = this.clock.now();

    if (this.supabase) {
      const { data: existingRow, error: lookupError } = await this.supabase
        .from('message_log')
        .select('id, sent_at')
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
        return {
          provider: this.name,
          status: 'simulated',
          sentAt: persistedAt,
          deduplicated: true,
          externalMessageId: `sim:${existingRow.id}`,
        };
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
        return {
          provider: this.name,
          status: 'failed',
          sentAt: null,
          deduplicated: false,
          errorMessage: insertError.message,
        };
      }

      const record: SimulatedMessageRecord = { ...input, sentAt: now };
      this.history.set(input.dedupeKey, record);

      return {
        provider: this.name,
        status: 'simulated',
        sentAt: now,
        deduplicated: false,
        externalMessageId: `sim:${insertedRow.id}`,
      };
    }

    const record: SimulatedMessageRecord = { ...input, sentAt: now };
    this.history.set(input.dedupeKey, record);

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
