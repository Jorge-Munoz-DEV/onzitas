import { describe, expect, it } from 'vitest';
import {
  isValidTimeOffRange,
  isValidWorkingHoursDay,
  isValidWorkingHoursWeek,
  sortWorkingHoursForDisplay,
  WEEK_DISPLAY_ORDER,
  type WorkingHoursDay,
} from './working-hours';

function makeWeek(overrides: Partial<WorkingHoursDay> = {}): WorkingHoursDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: '13:00',
    breakEnd: '14:00',
    ...overrides,
  }));
}

describe('working hours rules (T-016)', () => {
  it('accepts a full week with one closed day and a break inside the shift', () => {
    expect(isValidWorkingHoursWeek(makeWeek())).toBe(true);
  });

  it('rejects closing at or before opening', () => {
    expect(
      isValidWorkingHoursDay({ ...makeWeek()[1]!, startTime: '19:00', endTime: '09:00', breakStart: null, breakEnd: null }),
    ).toBe(false);
    expect(
      isValidWorkingHoursDay({ ...makeWeek()[1]!, startTime: '09:00', endTime: '09:00', breakStart: null, breakEnd: null }),
    ).toBe(false);
  });

  it('rejects a break outside the shift or inverted', () => {
    const monday = makeWeek()[1]!;
    expect(
      isValidWorkingHoursDay({ ...monday, breakStart: '08:00', breakEnd: '13:00' }),
    ).toBe(false);
    expect(
      isValidWorkingHoursDay({ ...monday, breakStart: '13:00', breakEnd: '20:00' }),
    ).toBe(false);
    expect(
      isValidWorkingHoursDay({ ...monday, breakStart: '14:00', breakEnd: '13:00' }),
    ).toBe(false);
  });

  it('requires both break boundaries or neither', () => {
    const monday = makeWeek()[1]!;
    expect(isValidWorkingHoursDay({ ...monday, breakStart: '13:00', breakEnd: null })).toBe(false);
    expect(isValidWorkingHoursDay({ ...monday, breakStart: null, breakEnd: '14:00' })).toBe(false);
  });

  it('keeps break-free and closed days valid, but rejects malformed clock times', () => {
    const monday = makeWeek()[1]!;
    expect(isValidWorkingHoursDay({ ...monday, breakStart: null, breakEnd: null })).toBe(true);
    expect(
      isValidWorkingHoursDay({ ...monday, isWorking: false, startTime: '9:00', endTime: '19:00' }),
    ).toBe(false);
  });

  it('mirrors the database checks on closed days too', () => {
    const sunday = makeWeek()[0]!;
    expect(isValidWorkingHoursDay({ ...sunday, breakStart: '18:30', breakEnd: '19:30' })).toBe(false);
    expect(isValidWorkingHoursDay({ ...sunday, startTime: '19:00', endTime: '10:00' })).toBe(false);
    expect(isValidWorkingHoursDay({ ...sunday, breakStart: '13:00', breakEnd: null })).toBe(false);
  });

  it('rejects duplicate, missing or out-of-range days in the week', () => {
    const duplicated = makeWeek().map((day, index) => (index === 6 ? { ...day, dayOfWeek: 5 } : day));
    expect(isValidWorkingHoursWeek(duplicated)).toBe(false);
    expect(isValidWorkingHoursWeek(makeWeek().slice(0, 6))).toBe(false);
    expect(isValidWorkingHoursWeek(makeWeek().map((day) => ({ ...day, dayOfWeek: day.dayOfWeek + 7 })))).toBe(false);
  });

  it('orders Monday → Sunday for display without mutating the input', () => {
    const week = [...makeWeek()].reverse();
    const ordered = sortWorkingHoursForDisplay(week);
    expect(ordered.map((day) => day.dayOfWeek)).toEqual([...WEEK_DISPLAY_ORDER]);
    expect(week.map((day) => day.dayOfWeek)).toEqual([6, 5, 4, 3, 2, 1, 0]);
  });

  it('requires a time_off range with end strictly after start', () => {
    expect(
      isValidTimeOffRange({
        startsAt: '2026-12-09T15:00:00.000Z',
        endsAt: '2026-12-09T17:00:00.000Z',
      }),
    ).toBe(true);
    expect(
      isValidTimeOffRange({
        startsAt: '2026-12-09T17:00:00.000Z',
        endsAt: '2026-12-09T17:00:00.000Z',
      }),
    ).toBe(false);
    expect(isValidTimeOffRange({ startsAt: 'not-a-date', endsAt: '2026-12-09T17:00:00.000Z' })).toBe(false);
  });
});
