/**
 * Time-zone helpers for the panel. Dates are stored in UTC and operated in the
 * business timezone (`America/Bogota` in v1), so the UI converts in both directions.
 */

import { isValidClockTime } from './working-hours';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hours: number;
  readonly minutes: number;
}

function parseDatePart(value: string): DateParts | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, hours: 0, minutes: 0 };
}

function parseDateAndTime(date: string, time: string): DateParts | null {
  const dateParts = parseDatePart(date);
  if (!dateParts || !isValidClockTime(time)) {
    return null;
  }
  return {
    ...dateParts,
    hours: Number(time.slice(0, 2)),
    minutes: Number(time.slice(3, 5)),
  };
}

function getTimeZoneOffsetMs(instant: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const values: Record<string, string> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  }
  const asUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * Converts a wall-clock date/time in `timeZone` to a UTC ISO string.
 * Returns null for malformed dates or invalid times.
 */
export function zonedDateTimeToUtcIso(
  date: string,
  time: string,
  timeZone: string,
): string | null {
  const parts = parseDateAndTime(date, time);
  if (!parts) {
    return null;
  }

  const naiveUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hours, parts.minutes);
  const firstOffset = getTimeZoneOffsetMs(new Date(naiveUtc), timeZone);
  let instant = naiveUtc - firstOffset;
  const secondOffset = getTimeZoneOffsetMs(new Date(instant), timeZone);
  if (secondOffset !== firstOffset) {
    instant = naiveUtc - secondOffset;
  }
  return new Date(instant).toISOString();
}

export function getZonedDateLabel(isoInstant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(isoInstant));
}

export function getZonedTimeLabel(isoInstant: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(isoInstant));
}

/** Human label for a block, e.g. "sáb, 13 dic · 10:00–12:00". */
export function formatZonedDateTimeRange(
  startsAtIso: string,
  endsAtIso: string,
  timeZone: string,
): string {
  const dateFormatter = new Intl.DateTimeFormat('es-CO', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const startDate = dateFormatter.format(new Date(startsAtIso));
  const endDate = dateFormatter.format(new Date(endsAtIso));
  const startTime = getZonedTimeLabel(startsAtIso, timeZone);
  const endTime = getZonedTimeLabel(endsAtIso, timeZone);

  if (getZonedDateLabel(startsAtIso, timeZone) === getZonedDateLabel(endsAtIso, timeZone)) {
    return `${startDate} · ${startTime}–${endTime}`;
  }
  return `${startDate} ${startTime} – ${endDate} ${endTime}`;
}
