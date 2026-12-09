/**
 * Pure appointment availability generator (SPEC §8.3 and §9).
 *
 * Every occupancy source —lunch break, `time_off`, fixed appointments and the
 * projected queue— is handled as a half-open `[start, end)` range, so a slot can
 * end exactly where another block begins. The current instant always comes from
 * the injected `Clock` and wall-clock times are resolved in the business time
 * zone (America/Bogota in v1).
 */

import type { Clock } from '../ports/clock';
import { getZonedDateLabel, getZonedTimeLabel, zonedDateTimeToUtcIso } from './timezone';
import {
  isValidWorkingHoursDay,
  type WorkingHoursDay,
} from './working-hours';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 24 * 60;
const MIN_SERVICE_DURATION_MIN = 5;
const MAX_SERVICE_DURATION_MIN = 480;
const MAX_HORIZON_DAYS = 30;
const MAX_SLOT_STEP_MIN = 60;
const MAX_MIN_LEAD_MINUTES = MINUTES_PER_DAY;

const DEFAULT_MIN_LEAD_MINUTES = 30;
const DEFAULT_HORIZON_DAYS = 14;
const DEFAULT_SLOT_STEP_MIN = 5;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Half-open time range expressed with UTC ISO instants. */
export interface OccupiedRange {
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface AvailabilityService {
  readonly durationMin: number;
}

export interface AvailabilityInput {
  readonly timeZone: string;
  /** Selected services; their durations are summed before matching slots. */
  readonly services: readonly AvailabilityService[];
  readonly workingHours: readonly WorkingHoursDay[];
  readonly timeOff?: readonly OccupiedRange[];
  /** Active appointments (`programada`, `confirmada`, `en_curso`). */
  readonly appointments?: readonly OccupiedRange[];
  /**
   * Occupied ranges produced by the projected queue of the day (SPEC §9).
   * The queue engine (T-022) is the single source that projects these blocks.
   */
  readonly queueBlocks?: readonly OccupiedRange[];
}

export interface AvailabilityOptions {
  /** Minimum advance notice for a new booking. Defaults to 30 minutes. */
  readonly minLeadMinutes?: number;
  /** Whole extra days after today included in the window. Defaults to 14. */
  readonly horizonDays?: number;
  /** Candidate start grid in minutes, anchored to local midnight. Defaults to 5. */
  readonly slotStepMin?: number;
}

export interface AvailableSlot {
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface AvailabilityDay {
  /** Local calendar date (`YYYY-MM-DD`) in the business time zone. */
  readonly date: string;
  readonly slots: readonly AvailableSlot[];
}

export interface AvailabilityWindow {
  readonly generatedAt: string;
  readonly timeZone: string;
  readonly totalDurationMin: number;
  readonly minLeadMinutes: number;
  readonly slotStepMin: number;
  /** Today followed by `horizonDays` local dates; closed days keep an empty list. */
  readonly days: readonly AvailabilityDay[];
}

interface Interval {
  start: number;
  end: number;
}

interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface ResolvedOptions {
  readonly minLeadMinutes: number;
  readonly horizonDays: number;
  readonly slotStepMin: number;
}

function invalidInput(detail: string): never {
  throw new Error(`Disponibilidad inválida: ${detail}.`);
}

function padTwo(value: number): string {
  return value.toString().padStart(2, '0');
}

function parseCalendarDate(value: string): CalendarDate | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatCalendarDate(date: CalendarDate): string {
  return `${date.year.toString().padStart(4, '0')}-${padTwo(date.month)}-${padTwo(date.day)}`;
}

function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  const probe = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: probe.getUTCFullYear(),
    month: probe.getUTCMonth() + 1,
    day: probe.getUTCDate(),
  };
}

/** Calendar weekdays do not depend on the time zone. */
function calendarDayOfWeek(date: CalendarDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function assertValidTimeZone(timeZone: string): void {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') {
    invalidInput('la zona horaria está vacía');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    invalidInput(`la zona horaria "${timeZone}" no es válida`);
  }
}

function resolveOptions(options: AvailabilityOptions): ResolvedOptions {
  const minLeadMinutes = options.minLeadMinutes ?? DEFAULT_MIN_LEAD_MINUTES;
  const horizonDays = options.horizonDays ?? DEFAULT_HORIZON_DAYS;
  const slotStepMin = options.slotStepMin ?? DEFAULT_SLOT_STEP_MIN;

  if (!Number.isInteger(minLeadMinutes) || minLeadMinutes < 0 || minLeadMinutes > MAX_MIN_LEAD_MINUTES) {
    invalidInput('la anticipación mínima debe ser un entero entre 0 y 1440 minutos');
  }
  if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > MAX_HORIZON_DAYS) {
    invalidInput(`el horizonte debe ser un entero entre 1 y ${MAX_HORIZON_DAYS} días`);
  }
  if (!Number.isInteger(slotStepMin) || slotStepMin < 1 || slotStepMin > MAX_SLOT_STEP_MIN) {
    invalidInput(`el paso de la rejilla debe ser un entero entre 1 y ${MAX_SLOT_STEP_MIN} minutos`);
  }

  return { minLeadMinutes, horizonDays, slotStepMin };
}

function sumServiceDurations(services: readonly AvailabilityService[]): number {
  if (!Array.isArray(services) || services.length === 0) {
    invalidInput('debes elegir al menos un servicio');
  }
  let total = 0;
  for (const service of services) {
    const duration = service.durationMin;
    if (
      !Number.isInteger(duration) ||
      duration < MIN_SERVICE_DURATION_MIN ||
      duration > MAX_SERVICE_DURATION_MIN
    ) {
      invalidInput(
        `la duración de cada servicio debe ser un entero entre ${MIN_SERVICE_DURATION_MIN} y ${MAX_SERVICE_DURATION_MIN} minutos`,
      );
    }
    total += duration;
  }
  return total;
}

function toIntervals(ranges: readonly OccupiedRange[], label: string): Interval[] {
  return ranges.map((range) => {
    const start = Date.parse(range.startsAt);
    const end = Date.parse(range.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      invalidInput(`el rango de ${label} no es válido (${range.startsAt} → ${range.endsAt})`);
    }
    return { start, end };
  });
}

function zonedTimeToMs(date: CalendarDate, time: string, timeZone: string): number {
  const iso = zonedDateTimeToUtcIso(formatCalendarDate(date), time, timeZone);
  if (!iso) {
    invalidInput(`no se pudo resolver ${formatCalendarDate(date)} ${time} en ${timeZone}`);
  }
  return Date.parse(iso);
}

function localMinutesOfDay(instantMs: number, timeZone: string): number {
  const label = getZonedTimeLabel(new Date(instantMs).toISOString(), timeZone);
  const hours = Number(label.slice(0, 2));
  const minutes = Number(label.slice(3, 5));
  return hours * 60 + minutes;
}

function clockTimeFromMinutes(minutes: number): string {
  return `${padTwo(Math.floor(minutes / 60))}:${padTwo(minutes % 60)}`;
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((left, right) => left.start - right.start);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function freeIntervals(
  blocked: readonly Interval[],
  rangeStart: number,
  rangeEnd: number,
): Interval[] {
  const free: Interval[] = [];
  let cursor = rangeStart;
  for (const block of blocked) {
    if (block.end <= rangeStart || block.start >= rangeEnd) {
      continue;
    }
    const start = Math.max(block.start, rangeStart);
    const end = Math.min(block.end, rangeEnd);
    if (start > cursor) {
      free.push({ start: cursor, end: start });
    }
    if (end > cursor) {
      cursor = end;
    }
  }
  if (cursor < rangeEnd) {
    free.push({ start: cursor, end: rangeEnd });
  }
  return free;
}

function buildSlotsForFreeInterval(
  date: CalendarDate,
  free: Interval,
  durationMs: number,
  slotStepMin: number,
  timeZone: string,
): AvailableSlot[] {
  const slots: AvailableSlot[] = [];
  if (free.end - free.start < durationMs) {
    return slots;
  }

  const latestStart = free.end - durationMs;
  let minute =
    Math.ceil(localMinutesOfDay(free.start, timeZone) / slotStepMin) * slotStepMin;

  while (minute < MINUTES_PER_DAY) {
    const start = zonedTimeToMs(date, clockTimeFromMinutes(minute), timeZone);
    if (start > latestStart) {
      break;
    }
    if (start >= free.start) {
      slots.push({
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + durationMs).toISOString(),
      });
    }
    minute += slotStepMin;
  }

  return slots;
}

/**
 * Computes every bookable start for the selected services inside the
 * `[now + minLeadMinutes, today + horizonDays]` window.
 *
 * The result always includes one entry per local date in the window, even when
 * the business is closed or fully booked, so the booking calendar can render
 * disabled days without guessing.
 */
export function generateAvailableSlots(
  clock: Clock,
  input: AvailabilityInput,
  options: AvailabilityOptions = {},
): AvailabilityWindow {
  assertValidTimeZone(input.timeZone);
  if (
    !Array.isArray(input.workingHours) ||
    input.workingHours.length !== 7 ||
    new Set(input.workingHours.map((day) => day.dayOfWeek)).size !== 7
  ) {
    invalidInput('la semana debe contener siete horarios válidos, uno por día');
  }
  const invalidDay = input.workingHours.find((day) => !isValidWorkingHoursDay(day));
  if (invalidDay) {
    invalidInput(`el horario del día semanal ${invalidDay.dayOfWeek} no es válido`);
  }
  const totalDurationMin = sumServiceDurations(input.services);
  const { minLeadMinutes, horizonDays, slotStepMin } = resolveOptions(options);
  const durationMs = totalDurationMin * MS_PER_MINUTE;

  const now = clock.now();
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    invalidInput('el reloj entregó un instante inválido');
  }
  const nowMs = now.getTime();
  const localNowDate = parseCalendarDate(getZonedDateLabel(now.toISOString(), input.timeZone));
  if (!localNowDate) {
    invalidInput('no se pudo resolver la fecha local actual');
  }

  const horizonEndDate = addCalendarDays(localNowDate, horizonDays + 1);
  const horizonEndMs = zonedTimeToMs(horizonEndDate, '00:00', input.timeZone);

  const businessBlocks: Interval[] = [
    ...toIntervals(input.timeOff ?? [], 'time_off'),
    ...toIntervals(input.appointments ?? [], 'cita'),
    ...toIntervals(input.queueBlocks ?? [], 'cola'),
  ];

  const days: AvailabilityDay[] = [];
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const date = addCalendarDays(localNowDate, offset);
    const dateLabel = formatCalendarDate(date);
    const hours = input.workingHours.find(
      (day) => day.dayOfWeek === calendarDayOfWeek(date),
    );

    if (!hours || !hours.isWorking) {
      days.push({ date: dateLabel, slots: [] });
      continue;
    }
    if (!isValidWorkingHoursDay(hours)) {
      invalidInput(`el horario de ${dateLabel} no es válido`);
    }

    const dayStartMs = Math.max(
      zonedTimeToMs(date, hours.startTime, input.timeZone),
      nowMs + minLeadMinutes * MS_PER_MINUTE,
    );
    const dayEndMs = Math.min(
      zonedTimeToMs(date, hours.endTime, input.timeZone),
      horizonEndMs,
    );

    if (dayEndMs <= dayStartMs) {
      days.push({ date: dateLabel, slots: [] });
      continue;
    }

    const blocked: Interval[] = [...businessBlocks];
    if (hours.breakStart !== null && hours.breakEnd !== null) {
      blocked.push({
        start: zonedTimeToMs(date, hours.breakStart, input.timeZone),
        end: zonedTimeToMs(date, hours.breakEnd, input.timeZone),
      });
    }

    const slots = freeIntervals(mergeIntervals(blocked), dayStartMs, dayEndMs).flatMap(
      (free) => buildSlotsForFreeInterval(date, free, durationMs, slotStepMin, input.timeZone),
    );

    days.push({ date: dateLabel, slots });
  }

  return {
    generatedAt: now.toISOString(),
    timeZone: input.timeZone,
    totalDurationMin,
    minLeadMinutes,
    slotStepMin,
    days,
  };
}
