import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ConfigEnvModule from '@/config/env';
import type * as SupabaseSsrModule from '@supabase/ssr';

const getSupabasePublicConfigMock = vi.hoisted(() => vi.fn());
const createServerClientMock = vi.hoisted(() => vi.fn());

vi.mock('@/config/env', async (importOriginal) => {
  const actual = await importOriginal<typeof ConfigEnvModule>();
  return { ...actual, getSupabasePublicConfig: getSupabasePublicConfigMock };
});

vi.mock('@supabase/ssr', async (importOriginal) => {
  const actual = await importOriginal<typeof SupabaseSsrModule>();
  return { ...actual, createServerClient: createServerClientMock };
});

import { getRequestOrigin, updateSessionAndGuard } from './middleware';

function buildRequest(): NextRequest {
  return new NextRequest('http://internal.local/auth/callback', {
    headers: {
      host: 'internal.local',
      'x-forwarded-host': 'spoofed.example',
      'x-forwarded-proto': 'https',
    },
  });
}

describe('getRequestOrigin', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prefers the configured HTTPS app URL over forwarded headers', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://onzitas.co');
    expect(getRequestOrigin(buildRequest())).toBe('https://onzitas.co');
  });

  it('anchors non-local http URLs instead of trusting forwarded headers', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://app.onzitas.co');
    expect(getRequestOrigin(buildRequest())).toBe('http://app.onzitas.co');
  });

  it('falls back to forwarded headers during local development', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    expect(getRequestOrigin(buildRequest())).toBe('https://spoofed.example');
  });
});

describe('updateSessionAndGuard', () => {
  beforeEach(() => {
    getSupabasePublicConfigMock.mockReset();
    createServerClientMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('skips the Supabase auth round-trip for public paths without auth cookies', async () => {
    const request = new NextRequest('http://localhost:3000/demo-onzitas');
    const response = await updateSessionAndGuard(request);

    expect(response.status).toBe(200);
    expect(getSupabasePublicConfigMock).not.toHaveBeenCalled();
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it('checks the session for private paths and redirects unauthenticated users', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://onzitas.co');
    getSupabasePublicConfigMock.mockReturnValue({
      appUrl: 'https://onzitas.co',
      url: 'https://example.supabase.co',
      anonKey: 'anon-key',
    });
    createServerClientMock.mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      },
    });

    const request = new NextRequest('https://onzitas.co/hoy?tab=1', {
      headers: { host: 'onzitas.co' },
    });
    const response = await updateSessionAndGuard(request);

    expect(createServerClientMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://onzitas.co/login?next=%2Fhoy%3Ftab%3D1',
    );
  });
});
