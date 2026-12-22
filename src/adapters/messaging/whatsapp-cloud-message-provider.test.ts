import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

import type { Clock, SendMessageInput } from '@/core';
import type { ServerEnv } from '@/config/server-env';
import { createMessageProvider } from './message-provider-factory';
import {
  META_TEMPLATE_LANGUAGE,
  META_TEMPLATE_NAMES,
  WhatsAppCloudMessageProvider,
  type WhatsAppCloudMessageProviderOptions,
} from './whatsapp-cloud-message-provider';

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
    templateParameters: [
      'Camila',
      'Estudio Norte',
      'lun 21 dic, 10:30 a. m.',
      'Corte clásico',
      'Cra. 10 # 20-30',
      'https://onzitas.vercel.app/t/abc123',
    ],
    dedupeKey: 'booking_confirmation:1',
    billingMonth: '2026-12',
    ...overrides,
  };
}

function makeSupabase(options: {
  readonly existing?: unknown;
  readonly raceWinner?: unknown;
  readonly insertError?: { code?: string; message: string } | null;
}) {
  const maybeSingle = vi.fn(async () => ({ data: options.existing ?? null, error: null }));
  const secondMaybeSingle = vi.fn(async () => ({
    data: options.raceWinner ?? null,
    error: null,
  }));
  const insert = vi.fn(async () => ({ error: options.insertError ?? null }));

  let selectCall = 0;
  const from = vi.fn((table: string) => {
    expect(table).toBe('message_log');
    return {
      select: () => {
        selectCall += 1;
        const single = selectCall === 1 ? maybeSingle : secondMaybeSingle;
        return {
          eq: () => ({
            eq: () => ({ maybeSingle: single }),
          }),
        };
      },
      insert,
    };
  });

  const supabase = { from } as unknown as SupabaseClient;
  return { supabase, insert, maybeSingle, secondMaybeSingle, from };
}

function makeProvider(
  supabase: SupabaseClient,
  fetchImpl: typeof fetch,
  overrides: Partial<WhatsAppCloudMessageProviderOptions> = {},
): WhatsAppCloudMessageProvider {
  return new WhatsAppCloudMessageProvider({
    clock: makeClock(),
    supabase,
    accessToken: 'test-access-token',
    phoneNumberId: '123456789',
    fetchImpl,
    ...overrides,
  });
}

describe('WhatsAppCloudMessageProvider (T-037)', () => {
  it('posts the approved template with positional parameters and stores the wamid', async () => {
    const { supabase, insert, from } = makeSupabase({});
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.HBgLNTcz' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput());

    expect(result).toEqual({
      provider: 'whatsapp_cloud',
      status: 'sent',
      sentAt: NOW,
      deduplicated: false,
      externalMessageId: 'wamid.HBgLNTcz',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://graph.facebook.com/v23.0/123456789/messages');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-access-token');
    expect(JSON.parse(String(init.body))).toEqual({
      messaging_product: 'whatsapp',
      to: '573001234567',
      type: 'template',
      template: {
        name: 'booking_confirmation',
        language: { code: 'es_CO' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Camila' },
              { type: 'text', text: 'Estudio Norte' },
              { type: 'text', text: 'lun 21 dic, 10:30 a. m.' },
              { type: 'text', text: 'Corte clásico' },
              { type: 'text', text: 'Cra. 10 # 20-30' },
              { type: 'text', text: 'https://onzitas.vercel.app/t/abc123' },
            ],
          },
        ],
      },
    });
    expect(from).toHaveBeenCalledWith('message_log');
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        business_id: 10,
        customer_id: 20,
        template_key: 'booking_confirmation',
        provider: 'whatsapp_cloud',
        status: 'sent',
        dedupe_key: 'booking_confirmation:1',
        billing_month: '2026-12',
        sent_at: NOW.toISOString(),
        external_message_id: 'wamid.HBgLNTcz',
      }),
    );
  });

  it('maps every internal template key to its approved Meta name and language', async () => {
    expect(META_TEMPLATE_NAMES).toEqual({
      booking_confirmation: 'booking_confirmation',
      appointment_reminder: 'appointment_reminder',
      queue_turn_near: 'turno_por_comenzar',
      slot_available: 'slot_available',
      reactivation: 'reactivation',
      receipt_summary: 'receipt_summary',
    });
    expect(META_TEMPLATE_LANGUAGE).toBe('es_CO');

    for (const templateKey of Object.keys(META_TEMPLATE_NAMES) as Array<
      keyof typeof META_TEMPLATE_NAMES
    >) {
      const { supabase } = makeSupabase({});
      const fetchImpl = vi.fn(async () =>
        new Response(JSON.stringify({ messages: [{ id: `wamid.${templateKey}` }] }), {
          status: 200,
        }),
      ) as unknown as typeof fetch;
      const provider = makeProvider(supabase, fetchImpl);
      const result = await provider.send(
        makeInput({
          templateKey,
          templateParameters: ['uno', 'dos', '  ', 'cuatro'],
        }),
      );
      expect(result.status).toBe('sent');
      const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        RequestInit,
      ];
      const body = JSON.parse(String(init.body)) as {
        type: string;
        template: {
          name: string;
          language: { code: string };
          components: Array<{ parameters: Array<{ text: string }> }>;
        };
      };
      expect(body.type).toBe('template');
      expect(body.template.name).toBe(META_TEMPLATE_NAMES[templateKey]);
      expect(body.template.language.code).toBe('es_CO');
      expect(body.template.components[0]?.parameters.map((p) => p.text)).toEqual([
        'uno',
        'dos',
        '-',
        'cuatro',
      ]);
    }
  });

  it('fails clearly without calling Meta when template parameters are missing', async () => {
    const { supabase, insert } = makeSupabase({});
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput({ templateParameters: undefined }));

    expect(result).toMatchObject({
      provider: 'whatsapp_cloud',
      status: 'failed',
      sentAt: null,
      deduplicated: false,
      errorMessage: 'whatsapp_cloud_missing_template_parameters',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('deduplicates without calling Meta when the row already exists', async () => {
    const { supabase, insert } = makeSupabase({
      existing: {
        id: 7,
        status: 'sent',
        sent_at: NOW.toISOString(),
        external_message_id: 'wamid.EXISTING',
        error_message: null,
      },
    });
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput());

    expect(result).toEqual({
      provider: 'whatsapp_cloud',
      status: 'sent',
      sentAt: NOW,
      deduplicated: true,
      externalMessageId: 'wamid.EXISTING',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('returns failed without inserting when Meta rejects the request', async () => {
    const { supabase, insert } = makeSupabase({});
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput());

    expect(result).toMatchObject({
      provider: 'whatsapp_cloud',
      status: 'failed',
      sentAt: null,
      deduplicated: false,
    });
    expect(result.errorMessage).toContain('whatsapp_cloud_401');
    expect(insert).not.toHaveBeenCalled();
  });

  it('treats a concurrent 23505 unique violation as deduplicated', async () => {
    const { supabase, insert, secondMaybeSingle } = makeSupabase({
      existing: null,
      raceWinner: {
        id: 99,
        status: 'sent',
        sent_at: NOW.toISOString(),
        external_message_id: 'wamid.RACE',
        error_message: null,
      },
      insertError: { code: '23505', message: 'duplicate key value violates unique constraint' },
    });
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.CONCURRENT' }] }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput());

    expect(insert).toHaveBeenCalledTimes(1);
    expect(secondMaybeSingle).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      provider: 'whatsapp_cloud',
      status: 'sent',
      sentAt: NOW,
      deduplicated: true,
      externalMessageId: 'wamid.RACE',
    });
  });

  it('fails when Meta responds 200 without a message id', async () => {
    const { supabase, insert } = makeSupabase({});
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const provider = makeProvider(supabase, fetchImpl);

    const result = await provider.send(makeInput());

    expect(result).toMatchObject({
      status: 'failed',
      errorMessage: 'whatsapp_cloud_missing_message_id',
    });
    expect(insert).not.toHaveBeenCalled();
  });
});

describe('createMessageProvider factory (T-037)', () => {
  const baseEnv: ServerEnv = {
    MESSAGE_PROVIDER: 'simulator',
  };

  it('returns the simulator by default', () => {
    const provider = createMessageProvider({ clock: makeClock(), env: baseEnv });
    expect(provider.name).toBe('simulator');
  });

  it('builds the WhatsApp Cloud provider when configured and fails clearly without credentials', () => {
    const { supabase } = makeSupabase({});
    const provider = createMessageProvider({
      clock: makeClock(),
      supabase,
      env: {
        MESSAGE_PROVIDER: 'whatsapp_cloud',
        WHATSAPP_ACCESS_TOKEN: 'token',
        WHATSAPP_PHONE_NUMBER_ID: '123456789',
        WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-token-123',
        WHATSAPP_APP_SECRET: 'app-secret-123',
        WHATSAPP_API_VERSION: 'v23.0',
      },
    });
    expect(provider.name).toBe('whatsapp_cloud');

    expect(() =>
      createMessageProvider({
        clock: makeClock(),
        env: { MESSAGE_PROVIDER: 'whatsapp_cloud' },
      }),
    ).toThrow(/Supabase/);
    expect(() =>
      createMessageProvider({
        clock: makeClock(),
        supabase,
        env: { MESSAGE_PROVIDER: 'whatsapp_cloud', WHATSAPP_ACCESS_TOKEN: 'token' },
      }),
    ).toThrow(/WHATSAPP_ACCESS_TOKEN y WHATSAPP_PHONE_NUMBER_ID/);
  });
});
