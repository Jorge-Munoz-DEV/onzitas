import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SimulatorMessageProvider } from './simulator-message-provider';
import type { Clock, SendMessageInput } from '@/core';

const NOW = new Date('2026-12-17T15:00:00.000Z');

function makeClock(): Clock {
  return { now: () => NOW };
}

function makeInput(overrides: Partial<SendMessageInput> = {}): SendMessageInput {
  return {
    businessId: 10,
    customerId: 20,
    recipientPhoneE164: '+573001234567',
    templateKey: 'booking_confirmation',
    renderedBody: 'Hola Camila. Responde BAJA para no recibir más mensajes.',
    dedupeKey: 'booking_confirmation:1',
    billingMonth: '2026-12',
    ...overrides,
  };
}

describe('SimulatorMessageProvider (T-035)', () => {
  it('scopes the dedupe lookup by business_id and deduplicates cleanly', async () => {
    const eq = vi.fn();
    const maybeSingle = vi.fn(async () => ({
      data: { id: 7, sent_at: NOW.toISOString() },
      error: null,
    }));
    const from = vi.fn(() => ({
      select: () => ({
        eq: (...args: unknown[]) => {
          eq(...args);
          return {
            eq: (...innerArgs: unknown[]) => {
              eq(...innerArgs);
              return { maybeSingle };
            },
          };
        },
      }),
    }));
    const supabase = { from } as unknown as SupabaseClient;

    const provider = new SimulatorMessageProvider({ clock: makeClock(), supabase });
    const result = await provider.send(makeInput());

    expect(result).toMatchObject({
      provider: 'simulator',
      status: 'simulated',
      deduplicated: true,
      externalMessageId: 'sim:7',
    });
    expect(eq).toHaveBeenCalledWith('business_id', 10);
    expect(eq).toHaveBeenCalledWith('dedupe_key', 'booking_confirmation:1');
  });

  it('treats a 23505 unique violation from a concurrent insert as deduplicated (DT-AUD-MSG-RACE)', async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: 99, sent_at: null }, error: null });

    const lookupChain = {
      eq: () => ({
        eq: () => ({
          maybeSingle,
        }),
      }),
    };
    const insertSingle = vi.fn(async () => ({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    }));
    const from = vi.fn()
      .mockReturnValueOnce({
        select: () => lookupChain,
      })
      .mockReturnValueOnce({
        insert: () => ({
          select: () => ({ single: insertSingle }),
        }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({ eq: () => ({ maybeSingle }) }),
        }),
      });
    const supabase = { from } as unknown as SupabaseClient;

    const provider = new SimulatorMessageProvider({ clock: makeClock(), supabase });
    const result = await provider.send(makeInput());

    expect(result).toMatchObject({
      status: 'simulated',
      deduplicated: true,
      externalMessageId: 'sim:99',
    });
  });

  it('keeps in-memory dedupe isolated per business', async () => {
    const provider = new SimulatorMessageProvider({ clock: makeClock() });
    const first = await provider.send(makeInput({ businessId: 1 }));
    const sameKeyOtherBusiness = await provider.send(makeInput({ businessId: 2 }));
    const retry = await provider.send(makeInput({ businessId: 1 }));

    expect(first.deduplicated).toBe(false);
    expect(sameKeyOtherBusiness.deduplicated).toBe(false);
    expect(retry.deduplicated).toBe(true);
  });
});
