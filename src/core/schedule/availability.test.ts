import { describe, expect, it } from 'vitest';
import type { Clock } from '../ports/clock';
import {
  generateAvailableSlots,
  type AvailabilityDay,
  type AvailabilityInput,
  type AvailabilityWindow,
} from './availability';
import { getZonedTimeLabel } from './timezone';
import type { WorkingHoursDay } from './working-hours';

const BOGOTA = 'America/Bogota';
const WEDNESDAY = '2026-12-09';
const SUNDAY = '2026-12-13';
const MONDAY = '2026-12-14';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

function week(
  overrides: Partial<Record<number, Partial<WorkingHoursDay>>> = {},
): WorkingHoursDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: null,
    breakEnd: null,
    ...(overrides[dayOfWeek] ?? {}),
  }));
}

function input(overrides: Partial<AvailabilityInput> = {}): AvailabilityInput {
  return {
    timeZone: BOGOTA,
    services: [{ durationMin: 30 }],
    workingHours: week(),
    ...overrides,
  };
}

function dayFor(window: AvailabilityWindow, date: string): AvailabilityDay {
  const day = window.days.find((candidate) => candidate.date === date);
  if (!day) {
    throw new Error(`El día ${date} no está en la ventana de disponibilidad.`);
  }
  return day;
}

/** Local wall-clock start labels ("HH:MM"), which make assertions readable. */
function startLabels(window: AvailabilityWindow, date: string): string[] {
  return dayFor(window, date).slots.map((slot) => getZonedTimeLabel(slot.startsAt, BOGOTA));
}

describe('available slot generator (T-017)', () => {
  it('starts at now + 30 minutes and stops when the service no longer fits', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T14:00:00.000Z'), // 09:00 in Bogotá
      input({ workingHours: week({ 3: { startTime: '09:00', endTime: '11:00' } }) }),
    );

    expect(window.totalDurationMin).toBe(30);
    expect(window.minLeadMinutes).toBe(30);
    expect(window.slotStepMin).toBe(5);
    expect(window.days).toHaveLength(15);
    expect(window.days[0]?.date).toBe(WEDNESDAY);

    const labels = startLabels(window, WEDNESDAY);
    expect(labels[0]).toBe('09:30');
    expect(labels.at(-1)).toBe('10:30');
    expect(labels).toHaveLength(13);
    expect(labels).not.toContain('09:25');

    const slots = dayFor(window, WEDNESDAY).slots;
    expect(slots[0]?.startsAt).toBe('2026-12-09T14:30:00.000Z');
    expect(slots.at(-1)?.endsAt).toBe('2026-12-09T16:00:00.000Z');
  });

  it('excludes the lunch break and accepts adjacent start/end boundaries', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'), // 08:00 in Bogotá
      input({
        workingHours: week({
          3: {
            startTime: '09:00',
            endTime: '12:00',
            breakStart: '10:00',
            breakEnd: '10:30',
          },
        }),
      }),
      { minLeadMinutes: 0 },
    );

    const labels = startLabels(window, WEDNESDAY);
    expect(labels).toContain('09:30'); // ends exactly when the break starts
    expect(labels).toContain('10:30'); // starts exactly when the break ends
    expect(labels).toContain('11:30'); // ends exactly at closing time
    expect(labels).not.toContain('09:35');
    expect(labels).not.toContain('10:00');
    expect(labels).not.toContain('10:25');
    expect(labels.filter((label) => label >= '10:00' && label < '10:30')).toEqual([]);
    expect(labels).toHaveLength(20);
  });

  it('keeps closed days empty and still returns the full horizon', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'),
      input({ workingHours: week() }),
    );

    expect(window.days).toHaveLength(15);
    expect(window.days.at(-1)?.date).toBe('2026-12-23');
    expect(dayFor(window, SUNDAY).slots).toEqual([]);
    expect(startLabels(window, MONDAY).length).toBeGreaterThan(0);

    const twoDayWindow = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'),
      input({ workingHours: week() }),
      { horizonDays: 2 },
    );
    expect(twoDayWindow.days.map((day) => day.date)).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
    ]);
  });

  it('moves the window across midnight and never lets a slot cross closing time', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T04:40:00.000Z'), // 23:40 on Tuesday, 8 Dec
      input({
        services: [{ durationMin: 60 }],
        workingHours: week({
          2: { startTime: '09:00', endTime: '19:00' },
          3: { startTime: '00:00', endTime: '02:00' },
        }),
      }),
      { minLeadMinutes: 30 },
    );

    expect(window.days[0]?.date).toBe('2026-12-08');
    expect(window.days[0]?.slots).toEqual([]);

    const nextDayLabels = startLabels(window, WEDNESDAY);
    expect(nextDayLabels[0]).toBe('00:10');
    expect(nextDayLabels.at(-1)).toBe('01:00');
    expect(nextDayLabels).toHaveLength(11);
    expect(dayFor(window, WEDNESDAY).slots[0]?.startsAt).toBe('2026-12-09T05:10:00.000Z');

    const closingCutoff = Date.parse('2026-12-09T07:00:00.000Z'); // 02:00 in Bogotá
    for (const slot of dayFor(window, WEDNESDAY).slots) {
      expect(Date.parse(slot.endsAt)).toBeLessThanOrEqual(closingCutoff);
    }

    const lateShift = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'),
      input({
        services: [{ durationMin: 60 }],
        workingHours: week({ 3: { startTime: '23:00', endTime: '23:59' } }),
      }),
      { minLeadMinutes: 0 },
    );
    expect(dayFor(lateShift, WEDNESDAY).slots).toEqual([]);
  });

  it('sums multiple selected services before matching slots', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'),
      input({
        services: [{ durationMin: 30 }, { durationMin: 15 }, { durationMin: 10 }],
        workingHours: week({ 3: { startTime: '09:00', endTime: '12:00' } }),
      }),
      { minLeadMinutes: 0 },
    );

    expect(window.totalDurationMin).toBe(55);
    const slots = dayFor(window, WEDNESDAY).slots;
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) {
      expect((Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / 60_000).toBe(55);
    }
    expect(startLabels(window, WEDNESDAY).at(-1)).toBe('11:05');
  });

  it('treats time off, appointments and the projected queue as occupied blocks', () => {
    const window = generateAvailableSlots(
      clockAt('2026-12-09T13:00:00.000Z'),
      input({
        workingHours: week({ 3: { startTime: '09:00', endTime: '13:00' } }),
        timeOff: [
          { startsAt: '2026-12-09T14:00:00.000Z', endsAt: '2026-12-09T14:30:00.000Z' },
        ],
        appointments: [
          { startsAt: '2026-12-09T15:00:00.000Z', endsAt: '2026-12-09T15:45:00.000Z' },
        ],
        queueBlocks: [
          { startsAt: '2026-12-09T16:30:00.000Z', endsAt: '2026-12-09T16:50:00.000Z' },
        ],
      }),
      { minLeadMinutes: 0 },
    );

    const labels = startLabels(window, WEDNESDAY);
    expect(labels[0]).toBe('09:30');
    expect(labels).not.toContain('09:35');
    expect(labels).not.toContain('10:00');
    expect(labels).not.toContain('10:40');
    expect(labels).toContain('10:45');
    expect(labels).toContain('10:55');
    expect(labels).toContain('11:00'); // ends exactly when the projected queue starts
    expect(labels).not.toContain('11:05');
    expect(labels).not.toContain('11:30');
    expect(labels).toContain('11:50'); // starts exactly when the projected queue ends
    expect(labels.at(-1)).toBe('12:30');
  });

  it('rejects invalid services, ranges, options and schedules', () => {
    const clock = clockAt('2026-12-09T13:00:00.000Z');

    expect(() => generateAvailableSlots(clock, input({ services: [] }))).toThrow(
      /al menos un servicio/,
    );
    expect(() =>
      generateAvailableSlots(clock, input({ services: [{ durationMin: 0 }] })),
    ).toThrow(/duración de cada servicio/);
    expect(() =>
      generateAvailableSlots(clock, input({ services: [{ durationMin: 30.5 }] })),
    ).toThrow(/duración de cada servicio/);
    expect(() =>
      generateAvailableSlots(
        clock,
        input({
          timeOff: [{ startsAt: 'not-a-date', endsAt: '2026-12-09T15:00:00.000Z' }],
        }),
      ),
    ).toThrow(/time_off/);
    expect(() =>
      generateAvailableSlots(
        clock,
        input({
          appointments: [
            { startsAt: '2026-12-09T15:00:00.000Z', endsAt: '2026-12-09T15:00:00.000Z' },
          ],
        }),
      ),
    ).toThrow(/cita/);
    expect(() => generateAvailableSlots(clock, input(), { minLeadMinutes: -1 })).toThrow(
      /anticipación mínima/,
    );
    expect(() => generateAvailableSlots(clock, input(), { horizonDays: 0 })).toThrow(
      /horizonte/,
    );
    expect(() => generateAvailableSlots(clock, input(), { slotStepMin: 0 })).toThrow(
      /paso de la rejilla/,
    );
    expect(() =>
      generateAvailableSlots(clock, input({ timeZone: 'Not/AZone' })),
    ).toThrow(/zona horaria/);
    expect(() =>
      generateAvailableSlots(
        clock,
        input({ workingHours: week({ 3: { startTime: '19:00', endTime: '09:00' } }) }),
      ),
    ).toThrow(/horario del día semanal 3/);
    expect(() =>
      generateAvailableSlots(clock, input({ workingHours: week().slice(1) })),
    ).toThrow(/siete horarios válidos/);
    expect(() =>
      generateAvailableSlots(
        clock,
        input({ workingHours: week({ 6: { dayOfWeek: 5 } }) }),
      ),
    ).toThrow(/siete horarios válidos/);
  });
});
