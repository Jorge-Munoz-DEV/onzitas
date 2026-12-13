import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.hoisted(() => vi.fn());
const createPublicClientMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/adapters/supabase/public-client', () => ({
  createSupabasePublicReadClient: () => createPublicClientMock(),
}));

import { POST } from './route';

function makeRequest(slug: string, body: unknown, headers?: Record<string, string>): NextRequest {
  return new NextRequest(`http://localhost:3000/api/public/businesses/${slug}/appointments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-real-ip': '203.0.113.50',
      ...(headers ?? {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/public/businesses/[slug]/appointments (T-018)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    createPublicClientMock.mockReset();
    createPublicClientMock.mockReturnValue({ rpc: rpcMock });
  });

  it('short-circuits filled honeypot requests with a generic 400 and zero DB calls', async () => {
    const response = await POST(
      makeRequest('estudio-central', {
        serviceUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        startsAt: '2026-12-20T15:00:00.000Z',
        customerName: 'Camila Rojas',
        phone: '+57 300 123 4567',
        dataPolicyAccepted: true,
        whatsappOptIn: false,
        website: 'https://spam.example',
      }),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: 'request_rejected' });
    expect(createPublicClientMock).not.toHaveBeenCalled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('requires Ley 1581 data policy acceptance before calling Postgres', async () => {
    const response = await POST(
      makeRequest('estudio-central', {
        serviceUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        startsAt: '2026-12-20T15:00:00.000Z',
        customerName: 'Camila Rojas',
        phone: '300 123 4567',
        dataPolicyAccepted: false,
      }),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false, code: 'data_policy_required' });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('returns 201 with uuid and accessToken while passing normalized phone and hashed IP', async () => {
    rpcMock.mockResolvedValue({
      data: {
        ok: true,
        appointment_uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        access_token: '0123456789abcdef0123456789abcdef',
        starts_at: '2026-12-20T15:00:00.000Z',
        ends_at: '2026-12-20T15:30:00.000Z',
        total_price_cop: 30000,
        total_duration_min: 30,
      },
      error: null,
    });

    const response = await POST(
      makeRequest('estudio-central', {
        serviceUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        startsAt: '2026-12-20T15:00:00.000Z',
        customerName: '  Camila Rojas  ',
        phone: '300 123 4567',
        dataPolicyAccepted: true,
        whatsappOptIn: true,
        website: '',
      }),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      ok: true,
      appointmentUuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      accessToken: '0123456789abcdef0123456789abcdef',
      startsAt: '2026-12-20T15:00:00.000Z',
      endsAt: '2026-12-20T15:30:00.000Z',
      totalPriceCop: 30000,
      totalDurationMin: 30,
    });

    expect(rpcMock).toHaveBeenCalledTimes(1);
    const [fnName, rpcArgs] = rpcMock.mock.calls[0] as [string, Record<string, unknown>];
    expect(fnName).toBe('create_public_appointment');
    expect(rpcArgs.p_slug).toBe('estudio-central');
    expect(rpcArgs.p_customer_name).toBe('Camila Rojas');
    expect(rpcArgs.p_phone_e164).toBe('+573001234567');
    expect(rpcArgs.p_whatsapp_opt_in).toBe(true);
    expect(rpcArgs.p_client_ip_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('maps slot conflicts to 409 and rate limits to 429 with Retry-After', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { ok: false, code: 'slot_taken' },
      error: null,
    });

    const conflictResponse = await POST(
      makeRequest('estudio-central', {
        serviceUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        startsAt: '2026-12-20T15:00:00.000Z',
        customerName: 'Camila Rojas',
        phone: '+573001234567',
        dataPolicyAccepted: true,
      }),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(conflictResponse.status).toBe(409);
    expect(await conflictResponse.json()).toEqual({ ok: false, code: 'slot_taken' });

    rpcMock.mockResolvedValueOnce({
      data: { ok: false, code: 'rate_limited', retry_after_sec: 300 },
      error: null,
    });

    const limitedResponse = await POST(
      makeRequest('estudio-central', {
        serviceUuids: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
        startsAt: '2026-12-20T15:00:00.000Z',
        customerName: 'Camila Rojas',
        phone: '+573001234567',
        dataPolicyAccepted: true,
      }),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(limitedResponse.status).toBe(429);
    expect(limitedResponse.headers.get('Retry-After')).toBe('300');
    expect(await limitedResponse.json()).toEqual({
      ok: false,
      code: 'rate_limited',
      retryAfterSec: 300,
    });
  });
});
