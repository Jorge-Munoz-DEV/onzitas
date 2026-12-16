import { describe, expect, it } from 'vitest';
import {
  detectLateAppointments,
  suggestFreedGapEntry,
  type Clock,
  type PredictionQueueEntry,
  type WorkingHoursDay,
} from '@/core';

const BOGOTA = 'America/Bogota';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

function week(): WorkingHoursDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: true,
    startTime: '09:00',
    endTime: '18:00',
    breakStart: null,
    breakEnd: null,
  }));
}

function entry(id: number, durationMin: number, extra: Partial<PredictionQueueEntry> = {}): PredictionQueueEntry {
  return { id, position: id, status: 'esperando', durationMin, manualOffsetMin: 0, ...extra };
}

// Monday 2026-12-14 10:00 Bogotá = 15:00 UTC. Next appointment at 10:40 Bogotá.
const NOW = '2026-12-14T15:00:00.000Z';
const APPOINTMENT = {
  startsAt: '2026-12-14T15:40:00.000Z',
  endsAt: '2026-12-14T16:10:00.000Z',
  status: 'programada' as const,
};

describe('suggestFreedGapEntry', () => {
  it('suggests the first waiting turn when its duration fits before the next appointment', () => {
    const suggestion = suggestFreedGapEntry(clockAt(NOW), {
      timeZone: BOGOTA,
      workingHours: week(),
      appointments: [APPOINTMENT],
      queueEntries: [entry(1, 30), entry(2, 20)],
    });
    expect(suggestion).toEqual({
      entryId: 1,
      gapStartAt: '2026-12-14T15:00:00.000Z',
      gapEndAt: '2026-12-14T15:40:00.000Z',
      gapMin: 40,
    });
  });

  it('returns null when the first waiting turn does not fit even if a later one would', () => {
    const suggestion = suggestFreedGapEntry(clockAt(NOW), {
      timeZone: BOGOTA,
      workingHours: week(),
      appointments: [APPOINTMENT],
      queueEntries: [entry(1, 60), entry(2, 30), entry(3, 20)],
    });
    expect(suggestion).toBeNull();
  });

  it('returns null when nothing fits, someone is already called or the chair is busy', () => {
    const base = { timeZone: BOGOTA, workingHours: week(), appointments: [APPOINTMENT] };
    expect(suggestFreedGapEntry(clockAt(NOW), { ...base, queueEntries: [entry(1, 60)] })).toBeNull();
    expect(
      suggestFreedGapEntry(clockAt(NOW), {
        ...base,
        queueEntries: [entry(1, 20, { status: 'llamado' }), entry(2, 20)],
      }),
    ).toBeNull();
    expect(
      suggestFreedGapEntry(clockAt(NOW), {
        ...base,
        activeSession: { startedAt: '2026-12-14T14:50:00.000Z', estimatedDurationMin: 45 },
        queueEntries: [entry(1, 20)],
      }),
    ).toBeNull();
  });

  it('returns null without a following fixed block, on closed days and when the gap is under 5 min', () => {
    expect(
      suggestFreedGapEntry(clockAt(NOW), {
        timeZone: BOGOTA,
        workingHours: week(),
        queueEntries: [entry(1, 20)],
      }),
    ).toBeNull();
    expect(
      suggestFreedGapEntry(clockAt(NOW), {
        timeZone: BOGOTA,
        workingHours: week().map((day) => ({ ...day, isWorking: false })),
        appointments: [APPOINTMENT],
        queueEntries: [entry(1, 20)],
      }),
    ).toBeNull();
    expect(
      suggestFreedGapEntry(clockAt('2026-12-14T15:37:00.000Z'), {
        timeZone: BOGOTA,
        workingHours: week(),
        appointments: [APPOINTMENT],
        queueEntries: [entry(1, 5)],
      }),
    ).toBeNull();
  });

  it('frees the gap of a late appointment once its tolerance has passed', () => {
    const suggestion = suggestFreedGapEntry(clockAt('2026-12-14T15:55:00.000Z'), {
      timeZone: BOGOTA,
      workingHours: week(),
      appointments: [APPOINTMENT, { startsAt: '2026-12-14T17:00:00.000Z', endsAt: '2026-12-14T17:30:00.000Z', status: 'confirmada' }],
      queueEntries: [entry(1, 45)],
    });
    // The 10:40 appointment is 15 min late (tolerance 10) so the gap runs to 12:00.
    expect(suggestion?.entryId).toBe(1);
    expect(suggestion?.gapMin).toBe(65);
  });

  it('honors the business late tolerance when freeing a late appointment gap', () => {
    const base = {
      timeZone: BOGOTA,
      workingHours: week(),
      appointments: [
        {
          startsAt: '2026-12-14T15:00:00.000Z',
          endsAt: '2026-12-14T15:30:00.000Z',
          status: 'programada' as const,
        },
        {
          startsAt: '2026-12-14T17:00:00.000Z',
          endsAt: '2026-12-14T17:30:00.000Z',
          status: 'confirmada' as const,
        },
      ],
      queueEntries: [entry(1, 10)],
    };
    // At 15:20 the 15:00 appointment is 20 min late: with tolerance 10 it frees the gap,
    // with tolerance 30 it is still a pending fixed block.
    expect(suggestFreedGapEntry(clockAt('2026-12-14T15:20:00.000Z'), base)?.entryId).toBe(1);
    expect(
      suggestFreedGapEntry(clockAt('2026-12-14T15:20:00.000Z'), {
        ...base,
        lateToleranceMin: 30,
      }),
    ).toBeNull();
  });
});

describe('detectLateAppointments', () => {
  const appointments = [
    { uuid: 'a', startsAt: '2026-12-14T14:30:00.000Z', status: 'programada' as const },
    { uuid: 'b', startsAt: '2026-12-14T14:52:00.000Z', status: 'confirmada' as const },
    { uuid: 'c', startsAt: '2026-12-14T14:00:00.000Z', status: 'completada' as const },
    { uuid: 'd', startsAt: '2026-12-14T15:30:00.000Z', status: 'programada' as const },
  ];

  it('lists only unstarted appointments past start + tolerance, oldest first', () => {
    expect(detectLateAppointments(clockAt(NOW), appointments)).toEqual([
      { uuid: 'a', startsAt: '2026-12-14T14:30:00.000Z', minutesLate: 30 },
    ]);
    expect(detectLateAppointments(clockAt(NOW), appointments, 5).map((item) => item.uuid)).toEqual(['a', 'b']);
  });

  it('does not flag an appointment 20 min late when the tolerance is 30', () => {
    expect(
      detectLateAppointments(
        clockAt('2026-12-14T15:20:00.000Z'),
        [{ uuid: 'a', startsAt: '2026-12-14T15:00:00.000Z', status: 'programada' }],
        30,
      ),
    ).toEqual([]);
  });
});
