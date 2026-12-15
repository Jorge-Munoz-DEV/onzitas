import { describe, expect, it } from 'vitest';
import {
  estimateQueueWaitMin,
  projectQueueBusyRanges,
  predictQueueTimeline,
  type Clock,
  type WorkingHoursDay,
} from '@/core';
import {
  buildPredictionQueueEntries,
  groupHistorySamplesByService,
  type QueueContextEntry,
} from './queue-context';
import type { PredictionQueueEntry } from './queue-prediction';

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
  position: number,
  durationMin: number,
  extra: Partial<QueueContextEntry> = {},
): QueueContextEntry {
  return {
    position,
    status: 'esperando',
    manualOffsetMin: 0,
    durationMin,
    services: [],
    ...extra,
  };
}

describe('queue context mapping to prediction entries', () => {
  const serviceUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const samples = (count: number, minutes: number) =>
    Array.from({ length: count }, (_, index) => ({
      serviceUuid,
      endedAt: `2026-12-${String(index + 1).padStart(2, '0')}T20:00:00.000Z`,
      durationSec: minutes * 60,
    }));

  it('groups history samples by service and estimates each turn from its services', () => {
    const grouped = groupHistorySamplesByService(samples(3, 40));
    expect(grouped.get(serviceUuid)).toHaveLength(3);

    const entries = buildPredictionQueueEntries(
      [
        entry(1, 30, {
          services: [{ serviceUuid, durationMin: 30 }],
        }),
        entry(2, 30, {
          services: [{ serviceUuid, durationMin: 30 }],
        }),
      ],
      samples(3, 40),
    );

    expect(entries).toEqual([
      { id: 1, position: 1, status: 'esperando', durationMin: 40, manualOffsetMin: 0 },
      { id: 2, position: 2, status: 'esperando', durationMin: 40, manualOffsetMin: 0 },
    ]);
  });

  it('falls back to snapshot duration with fewer than three samples and clamps snapshot-only entries', () => {
    const entries = buildPredictionQueueEntries(
      [
        entry(3, 45, {
          status: 'llamado',
          manualOffsetMin: 5,
          services: [{ serviceUuid, durationMin: 30 }],
        }),
        entry(4, 2),
        entry(5, 99_999),
      ],
      samples(2, 90),
    );

    expect(entries).toEqual([
      {
        id: 3,
        position: 3,
        status: 'llamado',
        durationMin: 30,
        manualOffsetMin: 5,
      },
      { id: 4, position: 4, status: 'esperando', durationMin: 5, manualOffsetMin: 0 },
      { id: 5, position: 5, status: 'esperando', durationMin: 9600, manualOffsetMin: 0 },
    ]);
  });
});

function predictionEntry(
  position: number,
  durationMin: number,
  extra: Partial<QueueContextEntry> = {},
): PredictionQueueEntry {
  return buildPredictionQueueEntries([entry(position, durationMin, extra)], [])[0]!;
}

describe('queue busy range projection and wait estimate', () => {
  it('projects the active session and waiting queue around fixed appointment and break blocks', () => {
    // Monday 2026-12-14 10:10 in Bogotá (15:10 UTC)
    const clock = clockAt('2026-12-14T15:10:00.000Z');
    const input = {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: {
        startedAt: '2026-12-14T14:55:00.000Z', // 09:55 local
        estimatedDurationMin: 35, // ends at 10:30 local (15:30 UTC)
      },
      appointments: [
        {
          startsAt: '2026-12-14T15:45:00.000Z', // 10:45 local
          endsAt: '2026-12-14T16:15:00.000Z',
          status: 'programada' as const,
        },
      ],
      queueEntries: [predictionEntry(1, 30), predictionEntry(2, 45), predictionEntry(3, 40)],
    };

    expect(projectQueueBusyRanges(clock, input)).toEqual([
      { startsAt: '2026-12-14T15:10:00.000Z', endsAt: '2026-12-14T15:30:00.000Z' },
      { startsAt: '2026-12-14T16:15:00.000Z', endsAt: '2026-12-14T16:45:00.000Z' },
      { startsAt: '2026-12-14T16:45:00.000Z', endsAt: '2026-12-14T17:30:00.000Z' },
      { startsAt: '2026-12-14T19:00:00.000Z', endsAt: '2026-12-14T19:40:00.000Z' },
    ]);
    expect(estimateQueueWaitMin(clock, input)).toBe(270);
  });

  it('rounds wait up to the next whole minute and returns zero without occupancy', () => {
    const clock = clockAt('2026-12-14T15:00:30.000Z');
    expect(
      estimateQueueWaitMin(clock, {
        timeZone: BOGOTA,
        workingHours: fullWeek(),
        queueEntries: [predictionEntry(1, 30)],
      }),
    ).toBe(30);
    expect(
      estimateQueueWaitMin(clock, {
        timeZone: BOGOTA,
        workingHours: fullWeek(),
        queueEntries: [],
      }),
    ).toBe(0);
  });

  it('emits no busy ranges on a non-working day even with an active session', () => {
    const clock = clockAt('2026-12-13T15:00:00.000Z'); // Sunday in Bogotá
    const input = {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: {
        startedAt: '2026-12-13T14:30:00.000Z',
        estimatedDurationMin: 30,
      },
      queueEntries: [predictionEntry(1, 30)],
    };
    expect(projectQueueBusyRanges(clock, input)).toEqual([]);
    expect(estimateQueueWaitMin(clock, input)).toBe(0);
  });

  it('merges overlapping fixed blocks, respects time off and propagates manual offsets', () => {
    const clock = clockAt('2026-12-14T15:00:00.000Z');
    const input = {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      timeOff: [{ startsAt: '2026-12-14T15:00:00.000Z', endsAt: '2026-12-14T15:30:00.000Z' }],
      appointments: [
        {
          startsAt: '2026-12-14T15:20:00.000Z',
          endsAt: '2026-12-14T16:00:00.000Z',
          status: 'confirmada' as const,
        },
      ],
      queueEntries: [predictionEntry(1, 30, { manualOffsetMin: 10 }), predictionEntry(2, 30)],
    };

    expect(projectQueueBusyRanges(clock, input)).toEqual([
      { startsAt: '2026-12-14T16:10:00.000Z', endsAt: '2026-12-14T16:40:00.000Z' },
      { startsAt: '2026-12-14T16:40:00.000Z', endsAt: '2026-12-14T17:10:00.000Z' },
    ]);
    expect(estimateQueueWaitMin(clock, input)).toBe(130);
  });

  it('shares exact intervals with the public timeline engine (rounding only affects display)', () => {
    const clock = clockAt('2026-12-14T15:07:00.000Z');
    const input = {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      queueEntries: [predictionEntry(1, 30), predictionEntry(2, 30)],
    };
    expect(projectQueueBusyRanges(clock, input)).toEqual([
      { startsAt: '2026-12-14T15:07:00.000Z', endsAt: '2026-12-14T15:37:00.000Z' },
      { startsAt: '2026-12-14T15:37:00.000Z', endsAt: '2026-12-14T16:07:00.000Z' },
    ]);

    const timeline = predictQueueTimeline(clock, input);
    expect(timeline.entries.map((item) => item.estimatedStartAt)).toEqual([
      '2026-12-14T15:05:00.000Z',
      '2026-12-14T15:35:00.000Z',
    ]);
  });
});
