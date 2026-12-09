/**
 * Pure weekly schedule rules shared by onboarding, the panel editors and the
 * public landing. `dayOfWeek` follows the database convention: 0 = Sunday … 6 = Saturday.
 */

export const CLOCK_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Monday first, matching how the operation is described in the spec. */
export const WEEK_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const WEEK_DISPLAY_INDEX: Readonly<Record<number, number>> = Object.fromEntries(
  WEEK_DISPLAY_ORDER.map((dayOfWeek, index) => [dayOfWeek, index]),
);

export interface WorkingHoursDay {
  readonly dayOfWeek: number;
  readonly isWorking: boolean;
  readonly startTime: string;
  readonly endTime: string;
  readonly breakStart: string | null;
  readonly breakEnd: string | null;
}

export interface TimeOffRange {
  readonly startsAt: string;
  readonly endsAt: string;
}

export function isValidClockTime(value: string): boolean {
  return CLOCK_TIME_PATTERN.test(value);
}

export function isValidWorkingHoursDay(day: WorkingHoursDay): boolean {
  if (!Number.isInteger(day.dayOfWeek) || day.dayOfWeek < 0 || day.dayOfWeek > 6) {
    return false;
  }
  if (!isValidClockTime(day.startTime) || !isValidClockTime(day.endTime)) {
    return false;
  }

  if (day.endTime <= day.startTime) {
    return false;
  }

  if ((day.breakStart === null) !== (day.breakEnd === null)) {
    return false;
  }

  if (day.breakStart === null || day.breakEnd === null) {
    return true;
  }

  if (!isValidClockTime(day.breakStart) || !isValidClockTime(day.breakEnd)) {
    return false;
  }

  return (
    day.breakStart >= day.startTime &&
    day.breakEnd <= day.endTime &&
    day.breakEnd > day.breakStart
  );
}

export function isValidWorkingHoursWeek(days: readonly WorkingHoursDay[]): boolean {
  if (days.length !== 7) {
    return false;
  }
  if (new Set(days.map((day) => day.dayOfWeek)).size !== 7) {
    return false;
  }
  return days.every(isValidWorkingHoursDay);
}

export function weekDisplayIndex(dayOfWeek: number): number {
  return WEEK_DISPLAY_INDEX[dayOfWeek] ?? 7;
}

/** Returns a new array ordered Monday → Sunday without mutating the input. */
export function sortWorkingHoursForDisplay<T extends { readonly dayOfWeek: number }>(
  days: readonly T[],
): T[] {
  return [...days].sort(
    (left, right) => weekDisplayIndex(left.dayOfWeek) - weekDisplayIndex(right.dayOfWeek),
  );
}

export function isValidTimeOffRange(range: TimeOffRange): boolean {
  const startsAt = Date.parse(range.startsAt);
  const endsAt = Date.parse(range.endsAt);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) {
    return false;
  }
  return endsAt > startsAt;
}
