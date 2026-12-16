import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FakeClock } from '@/adapters/clock/fake-clock';
import { hashClientIpForRateLimit } from '@/adapters/http/client-ip';
import { getPublicQueueStatus, leaveQueueByToken } from './public-queue';

const VALID_TOKEN = 'b'.repeat(32);

function makeFakeSupabase(
  payload: unknown,
  error: { code?: string; message: string } | null = null,
) {
  const rpc = vi.fn().mockResolvedValue({ data: payload, error });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

function workingHours() {
  return Array.from({ length: 7 }, (_, day) => ({
    day_of_week: day,
    is_working: day === 2,
    start_time: '09:00',
    end_time: '18:00',
    break_start: day === 2 ? '12:00' : null,
    break_end: day === 2 ? '13:00' : null,
  }));
}

function queueContext(overrides: Record<string, unknown> = {}) {
  return {
    type: 'queue',
    entry: {
      uuid: '11111111-2222-4333-8444-555555555555',
      status: 'esperando',
      position: 2,
      queue_date: '2026-12-15',
      manual_offset_min: 0,
      customer_name: 'Camila',
    },
    business: {
      name: 'Estudio Norte',
      slug: 'estudio-norte',
      vertical: 'demo_minimal',
      timezone: 'America/Bogota',
      late_tolerance_min: 10,
    },
    queue_entries: [
      {
        position: 1,
        status: 'esperando',
        manual_offset_min: 0,
        duration_min: 30,
        services: [{ service_uuid: '99999999-5555-4999-8999-999999999995', duration_min: 30 }],
      },
      {
        position: 2,
        status: 'esperando',
        manual_offset_min: 0,
        duration_min: 30,
        services: [{ service_uuid: '99999999-5555-4999-8999-999999999995', duration_min: 30 }],
      },
    ],
    working_hours: workingHours(),
    time_off: [],
    appointments: [],
    active_session: null,
    history: [],
    ...overrides,
  };
}

describe('public queue adapter (T-023)', () => {
  it('rejects malformed tokens before calling Supabase', async () => {
    const { client, rpc } = makeFakeSupabase(queueContext());
    await expect(
      getPublicQueueStatus('short', { supabase: client, clock: new FakeClock('2026-12-15T15:00:00Z') }),
    ).resolves.toEqual({ ok: false, code: 'invalid_token' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('computes the token holder estimate with the shared queue engine', async () => {
    const { client, rpc } = makeFakeSupabase(queueContext());
    const result = await getPublicQueueStatus(VALID_TOKEN, {
      supabase: client,
      clock: new FakeClock('2026-12-15T15:00:00Z'), // 10:00 in Bogota
    });

    expect(rpc).toHaveBeenCalledWith('get_queue_day_context', { p_access_token: VALID_TOKEN });
    expect(result).toEqual({
      ok: true,
      view: {
        type: 'queue',
        uuid: '11111111-2222-4333-8444-555555555555',
        status: 'esperando',
        position: 2,
        queueDate: '2026-12-15',
        estimatedStartAt: '2026-12-15T15:30:00.000Z',
        estimatedEndAt: '2026-12-15T16:00:00.000Z',
        exceedsShift: false,
        workingToday: true,
        customerName: 'Camila',
        businessName: 'Estudio Norte',
        businessSlug: 'estudio-norte',
        vertical: 'demo_minimal',
        timezone: 'America/Bogota',
      },
    });
  });

  it('returns no estimate for a cancelled turn and sanitizes RPC failures', async () => {
    const cancelled = makeFakeSupabase(
      queueContext({
        entry: {
          ...queueContext().entry,
          status: 'cancelado',
        },
      }),
    );
    const result = await getPublicQueueStatus(VALID_TOKEN, {
      supabase: cancelled.client,
      clock: new FakeClock('2026-12-15T15:00:00Z'),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.view.status).toBe('cancelado');
      expect(result.view.estimatedStartAt).toBeNull();
      expect(result.view.estimatedEndAt).toBeNull();
    }

    const failing = makeFakeSupabase(null, { code: 'XX000', message: 'internal detail' });
    await expect(
      getPublicQueueStatus(VALID_TOKEN, {
        supabase: failing.client,
        clock: new FakeClock('2026-12-15T15:00:00Z'),
      }),
    ).resolves.toEqual({ ok: false, code: 'upstream_error' });
  });

  it('delegates leave_queue and maps the boolean result', async () => {
    const leaving = makeFakeSupabase(true);
    await expect(leaveQueueByToken(VALID_TOKEN, { supabase: leaving.client })).resolves.toEqual({
      ok: true,
    });
    expect(leaving.rpc).toHaveBeenCalledWith('leave_queue', { p_access_token: VALID_TOKEN });

    const alreadyLeft = makeFakeSupabase(false);
    await expect(
      leaveQueueByToken(VALID_TOKEN, { supabase: alreadyLeft.client }),
    ).resolves.toEqual({ ok: false, code: 'not_found' });
  });

  it('propagates business late tolerance, active session historical mean, and hashed client IP', async () => {
    const { client, rpc } = makeFakeSupabase(
      queueContext({
        business: {
          name: 'Estudio Norte',
          slug: 'estudio-norte',
          vertical: 'demo_minimal',
          timezone: 'America/Bogota',
          late_tolerance_min: 30,
        },
        appointments: [
          {
            starts_at: '2026-12-15T14:40:00.000Z',
            ends_at: '2026-12-15T15:10:00.000Z',
            status: 'programada',
          },
        ],
        active_session: {
          started_at: '2026-12-15T14:50:00.000Z',
          estimated_duration_min: 15,
          historical_mean_min: 40,
        },
      }),
    );

    const result = await getPublicQueueStatus(VALID_TOKEN, {
      supabase: client,
      clock: new FakeClock('2026-12-15T15:00:00Z'),
      clientIp: '198.51.100.77',
    });

    const expectedIpHash = hashClientIpForRateLimit('198.51.100.77');
    expect(rpc).toHaveBeenCalledWith('get_queue_day_context', {
      p_access_token: VALID_TOKEN,
      p_client_ip_hash: expectedIpHash,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Active session finishes at 14:50 + 40m = 15:30; entry 1 (30m) takes 15:30..16:00,
      // and entry 2 starts at 16:00 (already past the late appointment because tolerance=30 kept 15:10).
      expect(result.view.estimatedStartAt).toBe('2026-12-15T16:00:00.000Z');
    }

    const leaving = makeFakeSupabase(true);
    await expect(
      leaveQueueByToken(VALID_TOKEN, {
        supabase: leaving.client,
        clientIp: '198.51.100.77',
      }),
    ).resolves.toEqual({ ok: true });
    expect(leaving.rpc).toHaveBeenCalledWith('leave_queue', {
      p_access_token: VALID_TOKEN,
      p_client_ip_hash: expectedIpHash,
    });
  });

  it('surfaces rate_limited without throwing upstream_error', async () => {
    const { client } = makeFakeSupabase({ ok: false, code: 'rate_limited' });
    await expect(
      getPublicQueueStatus(VALID_TOKEN, {
        supabase: client,
        clock: new FakeClock('2026-12-15T15:00:00Z'),
      }),
    ).resolves.toEqual({ ok: false, code: 'rate_limited' });
  });
});
