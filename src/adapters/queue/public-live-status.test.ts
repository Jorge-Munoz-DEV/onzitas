import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FakeClock } from '@/adapters/clock/fake-clock';
import { getPublicLiveStatus } from './public-live-status';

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
    break_start: null,
    break_end: null,
  }));
}

function liveContext(overrides: Record<string, unknown> = {}) {
  return {
    works_today: true,
    is_open_now: true,
    has_active_session: true,
    waiting_queue_count: 1,
    timezone: 'America/Bogota',
    business: {
      late_tolerance_min: 10,
    },
    working_hours: workingHours(),
    time_off: [],
    appointments: [],
    active_session: null,
    queue_entries: [
      {
        position: 1,
        status: 'esperando',
        manual_offset_min: 0,
        duration_min: 20,
        services: [{ service_uuid: '99999999-5555-4999-8999-999999999995', duration_min: 20 }],
      },
    ],
    history: [],
    ...overrides,
  };
}

describe('public live status adapter', () => {
  it('propagates business late tolerance and active session historical mean into estimatedWaitMin', async () => {
    const { client, rpc } = makeFakeSupabase(
      liveContext({
        business: { late_tolerance_min: 30 },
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

    const result = await getPublicLiveStatus('estudio-norte', {
      supabase: client,
      clock: new FakeClock('2026-12-15T15:00:00Z'), // 10:00 in Bogota
    });

    expect(rpc).toHaveBeenCalledWith('get_public_business_live_context', {
      p_slug: 'estudio-norte',
    });
    // Session ends at 14:50 + 40m = 15:30; the 14:40..15:10 appointment is still
    // protected by tolerance=30 (past 15:30 anyway), then 20m queue turn ends 15:50 -> 50 min wait.
    expect(result).toEqual({
      ok: true,
      status: {
        worksToday: true,
        isOpenNow: true,
        hasActiveSession: true,
        waitingQueueCount: 1,
        estimatedWaitMin: 50,
      },
    });
  });

  it('uses business late tolerance when an earlier appointment blocks the queue', async () => {
    const { client } = makeFakeSupabase(
      liveContext({
        has_active_session: false,
        business: { late_tolerance_min: 30 },
        appointments: [
          {
            starts_at: '2026-12-15T14:40:00.000Z',
            ends_at: '2026-12-15T15:15:00.000Z',
            status: 'programada',
          },
        ],
      }),
    );

    const result = await getPublicLiveStatus('estudio-norte', {
      supabase: client,
      clock: new FakeClock('2026-12-15T15:00:00Z'),
    });

    // At 15:00, the 14:40..15:15 appointment is 20 min late -> still blocks with tolerance=30,
    // so the 20m turn runs 15:15..15:35 -> 35 min wait instead of 20 min.
    expect(result).toEqual({
      ok: true,
      status: {
        worksToday: true,
        isOpenNow: true,
        hasActiveSession: false,
        waitingQueueCount: 1,
        estimatedWaitMin: 35,
      },
    });
  });

  it('returns upstream_error when the RPC payload omits required fields', async () => {
    const { client } = makeFakeSupabase({ works_today: true });
    await expect(
      getPublicLiveStatus('estudio-norte', {
        supabase: client,
        clock: new FakeClock('2026-12-15T15:00:00Z'),
      }),
    ).resolves.toEqual({ ok: false, code: 'upstream_error' });
  });
});
