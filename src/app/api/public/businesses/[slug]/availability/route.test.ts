import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAvailabilityMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/adapters/booking/public-booking', () => ({
  getPublicBookingAvailability: getAvailabilityMock,
}));
vi.mock('@/adapters/supabase/public-client', () => ({
  createSupabasePublicReadClient: () => ({ rpc: rpcMock }),
}));

import { GET } from './route';

const SERVICE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SERVICE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeRequest(slug: string, query: string): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/public/businesses/${slug}/availability${query}`,
  );
}

function okAvailability() {
  return {
    ok: true as const,
    businessUuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    slug: 'estudio-central',
    selectedServices: [],
    totalPriceCop: 40000,
    totalDurationMin: 45,
    availability: {
      generatedAt: '2026-12-13T10:00:00.000Z',
      timeZone: 'America/Bogota',
      totalDurationMin: 45,
      minLeadMinutes: 30,
      slotStepMin: 5,
      days: [
        {
          date: '2026-12-14',
          slots: [{ startsAt: '2026-12-14T15:00:00.000Z', endsAt: '2026-12-14T15:45:00.000Z' }],
        },
      ],
    },
  };
}

describe('GET /api/public/businesses/[slug]/availability (T-019)', () => {
  beforeEach(() => {
    getAvailabilityMock.mockReset();
    rpcMock.mockReset();
  });

  it('rejects malformed slugs and service lists without touching the database', async () => {
    const badSlug = await GET(makeRequest('Invalid Slug', `?services=${SERVICE_A}`), {
      params: Promise.resolve({ slug: 'Invalid Slug' }),
    });
    expect(badSlug.status).toBe(400);
    expect(await badSlug.json()).toEqual({ ok: false, code: 'invalid_input' });

    const noServices = await GET(makeRequest('estudio-central', ''), {
      params: Promise.resolve({ slug: 'estudio-central' }),
    });
    expect(noServices.status).toBe(400);
    expect(await noServices.json()).toEqual({ ok: false, code: 'invalid_input' });

    const duplicated = await GET(
      makeRequest('estudio-central', `?services=${SERVICE_A},${SERVICE_A}`),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );
    expect(duplicated.status).toBe(400);
    expect(getAvailabilityMock).not.toHaveBeenCalled();
  });

  it('returns computed days with no-store caching', async () => {
    getAvailabilityMock.mockResolvedValue(okAvailability());

    const response = await GET(
      makeRequest('estudio-central', `?services=${SERVICE_A},${SERVICE_B}`),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      ok: true,
      timeZone: 'America/Bogota',
      totalPriceCop: 40000,
      totalDurationMin: 45,
      generatedAt: '2026-12-13T10:00:00.000Z',
      days: [
        {
          date: '2026-12-14',
          slots: [{ startsAt: '2026-12-14T15:00:00.000Z', endsAt: '2026-12-14T15:45:00.000Z' }],
        },
      ],
    });

    expect(getAvailabilityMock).toHaveBeenCalledWith({
      slug: 'estudio-central',
      serviceUuids: [SERVICE_A, SERVICE_B],
    });
  });

  it('maps domain failures to their HTTP status', async () => {
    getAvailabilityMock.mockResolvedValue({ ok: false, code: 'business_not_found' });

    const response = await GET(makeRequest('estudio-central', `?services=${SERVICE_A}`), {
      params: Promise.resolve({ slug: 'estudio-central' }),
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, code: 'business_not_found' });
  });

  it('returns 429 without computing availability when the IP limit is exhausted', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { allowed: false, retry_after_sec: 17 },
      error: null,
    });
    const response = await GET(
      new NextRequest(
        `http://localhost:3000/api/public/businesses/estudio-central/availability?services=${SERVICE_A}`,
        { headers: { 'x-real-ip': '203.0.113.7' } },
      ),
      { params: Promise.resolve({ slug: 'estudio-central' }) },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('17');
    expect(await response.json()).toEqual({ ok: false, code: 'rate_limited' });
    expect(getAvailabilityMock).not.toHaveBeenCalled();
  });
});
