import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  groupHistorySamples,
  historicalMeanMinForActiveSession,
} from './professional-queue';

describe('professional queue historical mean helpers', () => {
  it('groups samples by service_id', () => {
    const grouped = groupHistorySamples([
      { service_id: 10, ended_at: '2026-12-15T12:00:00Z', duration_sec: 1800 },
      { service_id: 10, ended_at: '2026-12-15T13:00:00Z', duration_sec: 2400 },
      { service_id: 20, ended_at: '2026-12-15T14:00:00Z', duration_sec: 900 },
    ]);

    expect(grouped.get(10)).toHaveLength(2);
    expect(grouped.get(20)).toEqual([{ endedAt: '2026-12-15T14:00:00Z', durationSec: 900 }]);
  });

  it('computes the moving average over the latest 20 samples when >= 3 valid samples exist', () => {
    const samples = groupHistorySamples(
      Array.from({ length: 25 }, (_, index) => ({
        service_id: 1,
        ended_at: new Date(Date.UTC(2026, 11, 1, index, 0, 0)).toISOString(),
        // Oldest 5 (hours 0..4) are 600s; newest 20 (hours 5..24) are 1800s -> 30 min.
        duration_sec: index < 5 ? 600 : 1800,
      })),
    );

    expect(historicalMeanMinForActiveSession([{ service_id: 1, quantity: 1 }], samples)).toBe(30);
  });

  it('returns undefined when samples < 3, quantity > 1, multi-item, or service_id is null', () => {
    const samples = groupHistorySamples([
      { service_id: 1, ended_at: '2026-12-15T10:00:00Z', duration_sec: 1800 },
      { service_id: 1, ended_at: '2026-12-15T11:00:00Z', duration_sec: 1800 },
      { service_id: 2, ended_at: '2026-12-15T10:00:00Z', duration_sec: 1800 },
      { service_id: 2, ended_at: '2026-12-15T11:00:00Z', duration_sec: 1800 },
      { service_id: 2, ended_at: '2026-12-15T12:00:00Z', duration_sec: 1800 },
    ]);

    expect(historicalMeanMinForActiveSession([{ service_id: 1, quantity: 1 }], samples)).toBeUndefined();
    expect(historicalMeanMinForActiveSession([{ service_id: 2, quantity: 2 }], samples)).toBeUndefined();
    expect(
      historicalMeanMinForActiveSession(
        [
          { service_id: 2, quantity: 1 },
          { service_id: 1, quantity: 1 },
        ],
        samples,
      ),
    ).toBeUndefined();
    expect(historicalMeanMinForActiveSession([{ service_id: null, quantity: 1 }], samples)).toBeUndefined();
  });

  it('clamps the computed historical mean to [5, 9600] minutes and ignores invalid durations', () => {
    const lowSamples = groupHistorySamples([
      { service_id: 3, ended_at: '2026-12-15T10:00:00Z', duration_sec: 60 },
      { service_id: 3, ended_at: '2026-12-15T11:00:00Z', duration_sec: 60 },
      { service_id: 3, ended_at: '2026-12-15T12:00:00Z', duration_sec: 60 },
      { service_id: 3, ended_at: '2026-12-15T13:00:00Z', duration_sec: 0 },
    ]);
    expect(historicalMeanMinForActiveSession([{ service_id: 3, quantity: 1 }], lowSamples)).toBe(5);

    const highSamples = groupHistorySamples([
      { service_id: 4, ended_at: '2026-12-15T10:00:00Z', duration_sec: 700_000 },
      { service_id: 4, ended_at: '2026-12-15T11:00:00Z', duration_sec: 700_000 },
      { service_id: 4, ended_at: '2026-12-15T12:00:00Z', duration_sec: 700_000 },
    ]);
    expect(historicalMeanMinForActiveSession([{ service_id: 4, quantity: 1 }], highSamples)).toBe(9600);
  });
});
