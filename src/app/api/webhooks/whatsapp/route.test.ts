import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));

const adminMock = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
}));
vi.mock('@/adapters/supabase/admin', () => adminMock);

import { GET, POST } from './route';

function makeAdminClient() {
  const customerUpdate = vi.fn(() => ({
    eq: () => ({ select: async () => ({ data: [{ id: 1 }], error: null }) }),
  }));
  const messageUpdate = vi.fn(() => ({
    eq: () => ({
      eq: () => ({ select: async () => ({ data: [{ id: 2 }], error: null }) }),
    }),
  }));
  return {
    from: vi.fn((table: string) =>
      table === 'customers'
        ? { update: customerUpdate }
        : { update: messageUpdate },
    ),
    customerUpdate,
    messageUpdate,
  };
}

describe('/api/webhooks/whatsapp (T-037)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('answers GET verification only with the configured verify token', async () => {
    vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'verify-token-123');

    const ok = await GET(
      new NextRequest(
        'http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-token-123&hub.challenge=abc123',
      ),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('abc123');

    const bad = await GET(
      new NextRequest(
        'http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc123',
      ),
    );
    expect(bad.status).toBe(403);
  });

  it('returns 403 on GET when no verify token is configured', async () => {
    vi.stubEnv('WHATSAPP_WEBHOOK_VERIFY_TOKEN', '');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=anything&hub.challenge=abc',
      ),
    );
    expect(response.status).toBe(403);
  });

  it('validates X-Hub-Signature-256 on POST when WHATSAPP_APP_SECRET is set', async () => {
    vi.stubEnv('WHATSAPP_APP_SECRET', 'meta-app-secret');
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });

    const unsigned = await POST(
      new NextRequest('http://localhost/api/webhooks/whatsapp', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(unsigned.status).toBe(401);
    expect(adminMock.createSupabaseAdminClient).not.toHaveBeenCalled();

    const signature = `sha256=${createHmac('sha256', 'meta-app-secret').update(body, 'utf8').digest('hex')}`;
    adminMock.createSupabaseAdminClient.mockReturnValue(makeAdminClient());
    const signed = await POST(
      new NextRequest('http://localhost/api/webhooks/whatsapp', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'x-hub-signature-256': signature,
        },
      }),
    );
    expect(signed.status).toBe(200);
    expect(await signed.json()).toEqual({ ok: true, optOuts: 0, failedStatuses: 0 });
  });

  it('processes BAJA and failed statuses through the admin client', async () => {
    vi.stubEnv('WHATSAPP_APP_SECRET', '');
    const admin = makeAdminClient();
    adminMock.createSupabaseAdminClient.mockReturnValue(admin);

    const response = await POST(
      new NextRequest('http://localhost/api/webhooks/whatsapp', {
        method: 'POST',
        body: JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              changes: [
                {
                  value: {
                    messages: [
                      {
                        from: '573001234567',
                        type: 'text',
                        text: { body: 'BAJA' },
                      },
                    ],
                    statuses: [
                      {
                        id: 'wamid.FAIL',
                        status: 'failed',
                        errors: [{ code: 131026, message: 'undeliverable' }],
                      },
                    ],
                  },
                },
              ],
            },
          ],
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, optOuts: 1, failedStatuses: 1 });
    expect(admin.customerUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ whatsapp_opt_in: false }),
    );
    expect(admin.messageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' }),
    );
  });

  it('returns 400 for invalid JSON and 503 when the admin client is unavailable', async () => {
    vi.stubEnv('WHATSAPP_APP_SECRET', '');
    const badJson = await POST(
      new NextRequest('http://localhost/api/webhooks/whatsapp', {
        method: 'POST',
        body: '{not-json',
      }),
    );
    expect(badJson.status).toBe(400);

    adminMock.createSupabaseAdminClient.mockReturnValue(null);
    const unavailable = await POST(
      new NextRequest('http://localhost/api/webhooks/whatsapp', {
        method: 'POST',
        body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
      }),
    );
    expect(unavailable.status).toBe(503);
  });
});
