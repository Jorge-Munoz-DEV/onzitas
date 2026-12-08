import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRequestOrigin } from './middleware';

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

  it('falls back to forwarded headers during local development', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    expect(getRequestOrigin(buildRequest())).toBe('https://spoofed.example');
  });
});
