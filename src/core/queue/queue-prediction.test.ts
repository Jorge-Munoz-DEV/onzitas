import { describe, expect, it } from 'vitest';
import {
  estimateServiceDurationMin,
  estimateTurnDurationMin,
  predictQueueTimeline,
  type Clock,
  type PredictionQueueEntry,
  type WorkingHoursDay,
} from '@/core';

const BOGOTA = 'America/Bogota';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

function fullWeek(
  overrides: Partial<Record<number, Partial<WorkingHoursDay>>> = {},
): WorkingHoursDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '13:00',
    breakEnd: '14:00',
    ...(overrides[dayOfWeek] ?? {}),
  }));
}

function entry(
  id: number,
  durationMin: number,
  extra: Partial<PredictionQueueEntry> = {},
): PredictionQueueEntry {
  return { id, position: id, status: 'esperando', durationMin, manualOffsetMin: 0, ...extra };
}

// Monday 2026-12-14. Bogotá is UTC-5: 10:00 local = 15:00Z.
const starts = (prediction: ReturnType<typeof predictQueueTimeline>): string[] =>
  prediction.entries.map((item) => item.estimatedStartAt);

describe('service duration estimate (SPEC §9.1)', () => {
  const sample = (day: number, minutes: number) => ({
    endedAt: `2026-11-${String(day).padStart(2, '0')}T20:00:00.000Z`,
    durationSec: minutes * 60,
  });

  it('falls back to the catalog duration with fewer than 3 samples', () => {
    expect(
      estimateServiceDurationMin({
        serviceId: 1,
        catalogDurationMin: 30,
        samples: [sample(1, 50), sample(2, 50)],
      }),
    ).toBe(30);
    expect(estimateServiceDurationMin({ serviceId: 1, catalogDurationMin: 30 })).toBe(30);
  });

  it('averages samples once there are at least 3', () => {
    expect(
      estimateServiceDurationMin({
        serviceId: 1,
        catalogDurationMin: 30,
        samples: [sample(1, 40), sample(2, 50), sample(3, 45)],
      }),
    ).toBe(45);
  });

  it('only uses the 20 most recent sessions regardless of input order', () => {
    const old = Array.from({ length: 5 }, (_, index) => sample(index + 1, 100));
    const recent = Array.from({ length: 20 }, (_, index) => sample(index + 6, 30));
    expect(
      estimateServiceDurationMin({
        serviceId: 1,
        catalogDurationMin: 45,
        samples: [...old, ...recent].reverse(),
      }),
    ).toBe(30);
  });

  it('ignores invalid samples and rounds to whole minutes', () => {
    expect(
      estimateServiceDurationMin({
        serviceId: 1,
        catalogDurationMin: 30,
        samples: [
          sample(1, 20),
          { endedAt: 'bad', durationSec: 9999 },
          { endedAt: '2026-11-05T20:00:00.000Z', durationSec: 0 },
        ],
      }),
    ).toBe(30);
    expect(
      estimateServiceDurationMin({
        serviceId: 1,
        catalogDurationMin: 30,
        samples: [
          { endedAt: '2026-11-01T20:00:00.000Z', durationSec: 1700 },
          { endedAt: '2026-11-02T20:00:00.000Z', durationSec: 1700 },
          { endedAt: '2026-11-03T20:00:00.000Z', durationSec: 1700 },
        ],
      }),
    ).toBe(28);
  });

  it('sums per-service estimates and rejects empty or invalid input', () => {
    expect(
      estimateTurnDurationMin([
        { serviceId: 1, catalogDurationMin: 30 },
        {
          serviceId: 2,
          catalogDurationMin: 15,
          samples: [sample(1, 20), sample(2, 20), sample(3, 20)],
        },
      ]),
    ).toBe(50);
    expect(() => estimateTurnDurationMin([])).toThrow();
    expect(() => estimateServiceDurationMin({ serviceId: 1, catalogDurationMin: 2 })).toThrow();
  });
});

describe('queue prediction (SPEC §9)', () => {
  it('mixes an active session, a fixed appointment, the break and the queue', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:10:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: { startedAt: '2026-12-14T14:55:00.000Z', estimatedDurationMin: 35 },
      appointments: [
        {
          startsAt: '2026-12-14T15:45:00.000Z',
          endsAt: '2026-12-14T16:15:00.000Z',
          status: 'confirmada',
        },
      ],
      queueEntries: [entry(1, 30), entry(2, 45), entry(3, 40)],
    });

    // Session ends 10:30; 30 min does not fit before 10:45 → 11:15; 45 min fits 11:45–12:30;
    // 40 min does not fit before the 13:00 break → 14:00.
    expect(prediction.workingToday).toBe(true);
    expect(starts(prediction)).toEqual([
      '2026-12-14T16:15:00.000Z',
      '2026-12-14T16:45:00.000Z',
      '2026-12-14T19:00:00.000Z',
    ]);
    expect(prediction.entries.map((item) => item.queuePosition)).toEqual([1, 2, 3]);
    expect(prediction.entries[2]?.estimatedEndAt).toBe('2026-12-14T19:40:00.000Z');
    expect(prediction.cursorStartAt).toBe('2026-12-14T15:30:00.000Z');
  });

  it('uses the larger of the turn estimate and the historical mean for the session end', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:10:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: {
        startedAt: '2026-12-14T15:00:00.000Z',
        estimatedDurationMin: 20,
        historicalMeanMin: 40,
      },
      queueEntries: [entry(1, 30)],
    });
    expect(starts(prediction)).toEqual(['2026-12-14T15:40:00.000Z']);
  });

  it('starts from now when an overrunning session is already past its estimate', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T16:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: { startedAt: '2026-12-14T15:00:00.000Z', estimatedDurationMin: 30 },
      queueEntries: [entry(1, 30)],
    });
    expect(starts(prediction)).toEqual(['2026-12-14T16:00:00.000Z']);
  });

  it('waits for the shift to open when the queue forms before opening', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T12:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30)],
    });
    expect(starts(prediction)).toEqual(['2026-12-14T14:00:00.000Z']);
  });

  it('propagates manual offsets to the rest of the queue', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30, { manualOffsetMin: 10 }), entry(2, 30), entry(3, 30)],
    });
    expect(starts(prediction)).toEqual([
      '2026-12-14T15:10:00.000Z',
      '2026-12-14T15:40:00.000Z',
      '2026-12-14T16:10:00.000Z',
    ]);
  });

  it('never predicts before now with a negative offset but still pulls the queue forward', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30, { manualOffsetMin: -5 }), entry(2, 30)],
    });
    expect(starts(prediction)).toEqual(['2026-12-14T15:00:00.000Z', '2026-12-14T15:25:00.000Z']);
  });

  it('rounds estimates to the nearest 5 minutes', () => {
    const early = predictQueueTimeline(clockAt('2026-12-14T15:07:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30), entry(2, 30)],
    });
    expect(starts(early)).toEqual(['2026-12-14T15:05:00.000Z', '2026-12-14T15:35:00.000Z']);

    const late = predictQueueTimeline(clockAt('2026-12-14T15:08:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30)],
    });
    expect(starts(late)).toEqual(['2026-12-14T15:10:00.000Z']);
  });

  it('orders by position, and skips non-active entries', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [
        entry(3, 15, { position: 3 }),
        entry(1, 30, { position: 1, status: 'completado' }),
        entry(2, 20, { position: 2, status: 'llamado' }),
        entry(4, 10, { position: 4, status: 'cancelado' }),
        entry(5, 10, { position: 5, status: 'en_curso' }),
      ],
    });
    expect(prediction.entries.map((item) => item.id)).toEqual([2, 3]);
    expect(starts(prediction)).toEqual(['2026-12-14T15:00:00.000Z', '2026-12-14T15:20:00.000Z']);
  });

  it('allows a turn to end exactly where a fixed block begins', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T17:55:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 5), entry(2, 5)],
    });
    // 12:55–13:00 fits right before the break; the next one resumes at 14:00.
    expect(starts(prediction)).toEqual(['2026-12-14T17:55:00.000Z', '2026-12-14T19:00:00.000Z']);
  });

  it('respects time off and merges overlapping fixed blocks', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      timeOff: [{ startsAt: '2026-12-14T15:00:00.000Z', endsAt: '2026-12-14T15:30:00.000Z' }],
      appointments: [
        {
          startsAt: '2026-12-14T15:20:00.000Z',
          endsAt: '2026-12-14T16:00:00.000Z',
          status: 'programada',
        },
      ],
      queueEntries: [entry(1, 30)],
    });
    expect(starts(prediction)).toEqual(['2026-12-14T16:00:00.000Z']);
  });

  it('ignores cancelled appointments and appointments expired past the late tolerance', () => {
    const appointments = [
      {
        startsAt: '2026-12-14T15:00:00.000Z',
        endsAt: '2026-12-14T15:30:00.000Z',
        status: 'programada' as const,
      },
      {
        startsAt: '2026-12-14T15:30:00.000Z',
        endsAt: '2026-12-14T16:00:00.000Z',
        status: 'cancelada' as const,
      },
    ];
    const expired = predictQueueTimeline(clockAt('2026-12-14T15:20:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      appointments,
      queueEntries: [entry(1, 30)],
    });
    expect(starts(expired)).toEqual(['2026-12-14T15:20:00.000Z']);

    const withinTolerance = predictQueueTimeline(clockAt('2026-12-14T15:05:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      appointments,
      queueEntries: [entry(1, 30)],
    });
    expect(starts(withinTolerance)).toEqual(['2026-12-14T15:30:00.000Z']);
  });

  it('flags turns that would end after closing time', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-14T22:30:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 20), entry(2, 45)],
    });
    expect(prediction.entries.map((item) => item.exceedsShift)).toEqual([false, true]);
  });

  it('evaluates exceedsShift after applying manualOffsetMin', () => {
    // Closing is 18:00 local = 23:00Z. At 22:30Z, a 20-min turn ends 22:50Z (inside shift),
    // but +15 min offset pushes it to 23:05Z (exceedsShift = true).
    const pushedOut = predictQueueTimeline(clockAt('2026-12-14T22:30:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 20, { manualOffsetMin: 15 })],
    });
    expect(pushedOut.entries[0]?.exceedsShift).toBe(true);

    // Active session finishes at 22:45Z while now is 22:30Z, so slotStart=22:45Z would end 23:05Z,
    // but -10 min offset pulls exactStart to 22:35Z -> exactEnd 22:55Z <= 23:00Z (false).
    const pulledIn = predictQueueTimeline(clockAt('2026-12-14T22:30:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: { startedAt: '2026-12-14T22:15:00.000Z', estimatedDurationMin: 30 },
      queueEntries: [entry(1, 20, { manualOffsetMin: -10 })],
    });
    expect(pulledIn.entries[0]?.exceedsShift).toBe(false);
  });

  it('returns no estimates on non-working days', () => {
    const prediction = predictQueueTimeline(clockAt('2026-12-13T15:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30)],
    });
    expect(prediction.workingToday).toBe(false);
    expect(prediction.entries).toEqual([]);
  });

  it('uses the business-local day around UTC midnight', () => {
    // 2026-12-15T02:00Z is still Monday 21:00 in Bogotá (after closing) → exceeds shift.
    const prediction = predictQueueTimeline(clockAt('2026-12-15T02:00:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [entry(1, 30)],
    });
    expect(prediction.workingToday).toBe(true);
    expect(prediction.entries[0]?.exceedsShift).toBe(true);
  });

  it('is deterministic and does not mutate its input', () => {
    const queueEntries = [entry(2, 30), entry(1, 30)];
    const snapshot = JSON.stringify(queueEntries);
    const input = { timeZone: BOGOTA, workingHours: fullWeek(), queueEntries };
    const first = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), input);
    const second = predictQueueTimeline(clockAt('2026-12-14T15:00:00.000Z'), input);
    expect(second).toEqual(first);
    expect(JSON.stringify(queueEntries)).toBe(snapshot);
  });

  it('rejects invalid input', () => {
    const base = { timeZone: BOGOTA, workingHours: fullWeek(), queueEntries: [entry(1, 30)] };
    const clock = clockAt('2026-12-14T15:00:00.000Z');
    expect(() => predictQueueTimeline(clock, { ...base, timeZone: 'Nope/Zone' })).toThrow();
    expect(() => predictQueueTimeline(clock, { ...base, workingHours: [] })).toThrow();
    expect(() => predictQueueTimeline(clock, { ...base, queueEntries: [entry(1, 3)] })).toThrow();
    expect(() =>
      predictQueueTimeline(clock, { ...base, queueEntries: [entry(1, 30, { manualOffsetMin: 1.5 })] }),
    ).toThrow();
    expect(() => predictQueueTimeline(clockAt('nope'), base)).toThrow();
    expect(() =>
      predictQueueTimeline(clock, {
        ...base,
        activeSession: { startedAt: 'bad', estimatedDurationMin: 30 },
      }),
    ).toThrow();
  });
});
