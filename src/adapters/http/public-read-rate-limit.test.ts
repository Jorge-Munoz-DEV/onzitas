import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { consumePublicReadRateLimit } from './public-read-rate-limit';

const VERCEL_ENV = { VERCEL: '1', NODE_ENV: 'production' } as const;

function headers(ip: string | null): { get(name: string): string | null } {
  return {
    get(name: string) {
      if (name === 'x-vercel-forwarded-for') return ip;
      return null;
    },
  };
}

function fakeClient(rpcResult: { data: unknown; error: unknown }) {
  return { rpc: vi.fn().mockResolvedValue(rpcResult) } as unknown as SupabaseClient;
}

describe('consumePublicReadRateLimit', () => {
  it('fails open when no trusted client IP is available', async () => {
    const supabase = fakeClient({ data: { allowed: false, retry_after_sec: 10 }, error: null });
    const result = await consumePublicReadRateLimit('slugs', headers(null), {
      supabase,
      envSource: VERCEL_ENV,
    });
    expect(result).toEqual({ allowed: true, retryAfterSec: 0 });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('forwards the hashed IP and route to the SQL limiter', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { allowed: false, retry_after_sec: 42 },
      error: null,
    });
    const supabase = { rpc } as unknown as SupabaseClient;

    const result = await consumePublicReadRateLimit('availability', headers('203.0.113.7'), {
      supabase,
      envSource: VERCEL_ENV,
    });

    expect(result).toEqual({ allowed: false, retryAfterSec: 42 });
    expect(rpc).toHaveBeenCalledWith('consume_public_read_rate_limit', {
      p_route: 'availability',
      p_client_ip_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('allows the request when the RPC errors or returns an invalid payload', async () => {
    const errored = await consumePublicReadRateLimit('live', headers('203.0.113.7'), {
      supabase: fakeClient({ data: null, error: { message: 'boom' } }),
      envSource: VERCEL_ENV,
    });
    expect(errored).toEqual({ allowed: true, retryAfterSec: 0 });

    const malformed = await consumePublicReadRateLimit('live', headers('203.0.113.7'), {
      supabase: fakeClient({ data: { allowed: 'no' }, error: null }),
      envSource: VERCEL_ENV,
    });
    expect(malformed).toEqual({ allowed: true, retryAfterSec: 0 });
  });
});
