import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const parseServerEnvMock = vi.hoisted(() => vi.fn());
const createAdminMock = vi.hoisted(() => vi.fn());
const dispatchMock = vi.hoisted(() => vi.fn());

vi.mock('server-only', () => ({}));
vi.mock('@/config/server-env', () => ({
  parseServerEnv: () => parseServerEnvMock(),
}));
vi.mock('@/adapters/supabase/admin', () => ({
  createSupabaseAdminClient: () => createAdminMock(),
}));
vi.mock('@/adapters/messaging/cron-dispatch', () => ({
  dispatchMessagingCron: (...args: unknown[]) => dispatchMock(...args),
}));

import { POST } from './route';

function makeRequest(authorization?: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/internal/cron/dispatch', {
    method: 'POST',
    headers: authorization ? { Authorization: authorization } : undefined,
  });
}

describe('POST /api/internal/cron/dispatch (T-036)', () => {
  const secret = 'a'.repeat(32);

  beforeEach(() => {
    parseServerEnvMock.mockReset();
    createAdminMock.mockReset();
    dispatchMock.mockReset();
    parseServerEnvMock.mockReturnValue({ CRON_SECRET: secret, MESSAGE_PROVIDER: 'simulator' });
  });

  it('rejects missing or wrong Bearer token with 401 and no admin call', async () => {
    const missing = await POST(makeRequest());
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ ok: false, code: 'unauthorized' });

    const wrong = await POST(makeRequest(`Bearer ${'b'.repeat(32)}`));
    expect(wrong.status).toBe(401);
    expect(createAdminMock).not.toHaveBeenCalled();
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('returns 500 when CRON_SECRET is not configured', async () => {
    parseServerEnvMock.mockReturnValue({ MESSAGE_PROVIDER: 'simulator' });
    const response = await POST(makeRequest(`Bearer ${secret}`));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, code: 'cron_not_configured' });
  });

  it('returns 503 when the admin client is unavailable', async () => {
    createAdminMock.mockReturnValue(null);
    const response = await POST(makeRequest(`Bearer ${secret}`));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, code: 'unavailable' });
  });

  it('dispatches and returns the idempotent summary with a valid token', async () => {
    createAdminMock.mockReturnValue({ from: vi.fn() });
    dispatchMock.mockResolvedValue({
      reminders: { candidates: 1, sent: 1, deduplicated: 0, blocked: 0, failed: 0 },
      reactivations: { candidates: 0, sent: 0, deduplicated: 0, blocked: 0, failed: 0 },
    });

    const response = await POST(makeRequest(`Bearer ${secret}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      reminders: { candidates: 1, sent: 1 },
    });
    expect(createAdminMock).toHaveBeenCalledTimes(1);
    expect(dispatchMock).toHaveBeenCalledTimes(1);
  });
});
