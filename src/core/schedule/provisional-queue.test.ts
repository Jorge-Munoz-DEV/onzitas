import { describe, expect, it } from 'vitest';
import {
  generateAvailableSlots,
  getZonedTimeLabel,
  projectProvisionalQueueBlocks,
  type Clock,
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

describe('provisional queue projection (DT-018-QUEUE-PROJECTION)', () => {
  it('projects active session and waiting queue entries skipping fixed appointments and breaks', () => {
    // Monday 2026-12-14 10:10 in Bogotá (15:10 UTC)
    const clock = clockAt('2026-12-14T15:10:00.000Z');
    const blocks = projectProvisionalQueueBlocks(clock, {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: {
        startedAt: '2026-12-14T14:55:00.000Z', // 09:55 local
        plannedDurationMin: 35, // ends at 10:30 local (15:30 UTC)
      },
      appointments: [
        // Fixed appointment 10:45 - 11:15 local (15:45 - 16:15 UTC)
        {
          startsAt: '2026-12-14T15:45:00.000Z',
          endsAt: '2026-12-14T16:15:00.000Z',
        },
      ],
      // First queue customer needs 30 min (won't fit in 10:30-10:45, jumps to 11:15-11:45)
      // Second queue customer needs 45 min (fits in 11:45-12:30 before 13:00 break)
      // Third queue customer needs 40 min (won't fit in 12:30-13:00, jumps after break to 14:00-14:40)
      waitingQueueDurationsMin: [30, 45, 40],
    });

    expect(blocks).toEqual([
      {
        startsAt: '2026-12-14T15:10:00.000Z',
        endsAt: '2026-12-14T15:30:00.000Z',
      },
      {
        startsAt: '2026-12-14T16:15:00.000Z',
        endsAt: '2026-12-14T16:45:00.000Z',
      },
      {
        startsAt: '2026-12-14T16:45:00.000Z',
        endsAt: '2026-12-14T17:30:00.000Z',
      },
      {
        startsAt: '2026-12-14T19:00:00.000Z',
        endsAt: '2026-12-14T19:40:00.000Z',
      },
    ]);
  });

  it('integrates with generateAvailableSlots to block today queue intervals while keeping adjacent slots', () => {
    // Monday 2026-12-14 09:00 in Bogotá (14:00 UTC)
    const clock = clockAt('2026-12-14T14:00:00.000Z');
    const workingHours = fullWeek({
      1: {
        startTime: '09:00',
        endTime: '12:00',
        breakStart: null,
        breakEnd: null,
      },
    });
    const queueBlocks = projectProvisionalQueueBlocks(clock, {
      timeZone: BOGOTA,
      workingHours,
      waitingQueueDurationsMin: [30, 30], // occupies 09:00 - 10:00 local
    });

    const window = generateAvailableSlots(clock, {
      timeZone: BOGOTA,
      services: [{ durationMin: 30 }],
      workingHours,
      queueBlocks,
    });

    const todaySlots =
      window.days
        .find((day) => day.date === '2026-12-14')
        ?.slots.map((slot) => getZonedTimeLabel(slot.startsAt, BOGOTA)) ?? [];

    expect(todaySlots[0]).toBe('10:00');
    expect(todaySlots).not.toContain('09:30');
    expect(todaySlots).not.toContain('09:55');
  });

  it('accepts multi-service summed session and queue durations exceeding 480 minutes without throwing', () => {
    const clock = clockAt('2026-12-14T14:00:00.000Z'); // 09:00 Bogotá
    const blocks = projectProvisionalQueueBlocks(clock, {
      timeZone: BOGOTA,
      workingHours: fullWeek(),
      activeSession: {
        startedAt: '2026-12-14T13:30:00.000Z',
        plannedDurationMin: 540, // multi-item combo > 480 min
      },
      waitingQueueDurationsMin: [510],
    });
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    expect(blocks[0]).toEqual({
      startsAt: '2026-12-14T14:00:00.000Z',
      endsAt: '2026-12-14T22:30:00.000Z',
    });
  });
});
