import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

import { verifyMetaWebhookSignature } from './whatsapp-webhook-signature';
import { processWhatsAppWebhook } from './whatsapp-webhook';

const NOW = new Date('2026-12-17T15:00:00.000Z');

describe('verifyMetaWebhookSignature (T-037)', () => {
  const secret = 'meta-app-secret-value';
  const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  const validSignature = `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;

  it('accepts a valid HMAC signature and rejects tampered or malformed headers', () => {
    expect(verifyMetaWebhookSignature(rawBody, validSignature, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(`${rawBody} `, validSignature, secret)).toBe(false);
    expect(verifyMetaWebhookSignature(rawBody, null, secret)).toBe(false);
    expect(verifyMetaWebhookSignature(rawBody, 'md5=abc', secret)).toBe(false);
    expect(verifyMetaWebhookSignature(rawBody, 'sha256=zzzz', secret)).toBe(false);
    expect(verifyMetaWebhookSignature(rawBody, 'sha256=abcd', secret)).toBe(false);
  });
});

interface FakeWebhookSupabase {
  readonly supabase: SupabaseClient;
  readonly customerUpdates: Array<Record<string, unknown>>;
  readonly messageUpdates: Array<Record<string, unknown>>;
}

function makeFakeWebhookSupabase(): FakeWebhookSupabase {
  const customerUpdates: Array<Record<string, unknown>> = [];
  const messageUpdates: Array<Record<string, unknown>> = [];
  const from = vi.fn((table: string) => ({
    update: (payload: Record<string, unknown>) => {
      if (table === 'customers') customerUpdates.push(payload);
      if (table === 'message_log') messageUpdates.push(payload);
      const filtered = {
        eq: () => filtered,
        select: async () => ({ data: [{ id: 1 }], error: null }),
      };
      return filtered;
    },
  }));
  return {
    supabase: { from } as unknown as SupabaseClient,
    customerUpdates,
    messageUpdates,
  };
}

describe('processWhatsAppWebhook (T-037)', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              messages: [
                {
                  from: '573001234567',
                  id: 'wamid.INBOUND1',
                  type: 'text',
                  text: { body: 'baja.' },
                },
                {
                  from: '573001234567',
                  id: 'wamid.INBOUND2',
                  type: 'text',
                  text: { body: 'Hola, ¿qué horarios tienen?' },
                },
              ],
              statuses: [
                {
                  id: 'wamid.FAILED1',
                  status: 'failed',
                  errors: [{ code: 131026, title: 'Message undeliverable' }],
                },
                { id: 'wamid.DELIVERED1', status: 'delivered' },
              ],
            },
          },
        ],
      },
    ],
  };

  it('opts out customers on BAJA and marks failed deliveries in message_log', async () => {
    const fake = makeFakeWebhookSupabase();

    const summary = await processWhatsAppWebhook(fake.supabase, payload, NOW);

    expect(summary).toEqual({ optOuts: 1, failedStatuses: 1 });
    expect(fake.customerUpdates).toEqual([
      {
        whatsapp_opt_in: false,
        whatsapp_opted_out_at: NOW.toISOString(),
      },
    ]);
    expect(fake.messageUpdates).toEqual([
      {
        status: 'failed',
        error_message: '131026 Message undeliverable',
      },
    ]);
  });

  it('rejects payloads that do not match the Meta webhook shape', async () => {
    const fake = makeFakeWebhookSupabase();
    await expect(
      processWhatsAppWebhook(fake.supabase, { object: 'page', entry: [] }, NOW),
    ).rejects.toThrow('invalid_whatsapp_webhook_payload');
  });
});
