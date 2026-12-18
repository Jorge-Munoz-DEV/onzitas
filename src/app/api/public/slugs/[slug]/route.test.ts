import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/adapters/supabase/public-client', () => ({
  createSupabasePublicReadClient: () => ({ rpc: rpcMock }),
}));

import { GET } from './route';

function callRoute(slug: string): Promise<Response> {
  return GET(new NextRequest(`http://localhost/api/public/slugs/${slug}`), {
    params: Promise.resolve({ slug }),
  });
}

describe('GET /api/public/slugs/[slug]', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('rejects malformed and reserved slugs without hitting the database', async () => {
    for (const slug of ['onboarding', 'sitemap-xml', 'ab', 'Mal Slug']) {
      const response = await callRoute(slug);
      expect(response.status).toBe(400);
    }
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('reports availability from the database for valid slugs', async () => {
    rpcMock.mockResolvedValueOnce({ data: true, error: null });
    const free = await callRoute('estudio-luna');
    expect(free.status).toBe(200);
    expect(await free.json()).toEqual({ slug: 'estudio-luna', available: true });
    expect(free.headers.get('cache-control')).toBe('no-store');

    rpcMock.mockResolvedValueOnce({ data: false, error: null });
    const taken = await callRoute('estudio-sol');
    expect(taken.status).toBe(200);
    expect(await taken.json()).toEqual({ slug: 'estudio-sol', available: false });
  });

  it('responds 500 when the availability RPC fails', async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    const response = await callRoute('estudio-luna');
    expect(response.status).toBe(500);
  });

  it('returns 429 before querying slug availability when the IP limit is exhausted', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { allowed: false, retry_after_sec: 30 },
      error: null,
    });
    const response = await GET(
      new NextRequest('http://localhost/api/public/slugs/estudio-luna', {
        headers: { 'x-real-ip': '203.0.113.7' },
      }),
      { params: Promise.resolve({ slug: 'estudio-luna' }) },
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'rate_limited' });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith(
      'consume_public_read_rate_limit',
      expect.objectContaining({ p_route: 'slugs' }),
    );
  });
});
