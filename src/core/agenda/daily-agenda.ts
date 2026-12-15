/**
 * Pure daily agenda timeline builder and manual appointment booking rules (T-020).
 *
 * Operates strictly in the business time zone (`America/Bogota` in v1) with an
 * injected `Clock`. Zero framework, database, or React dependencies.
 */

import type { AppointmentStatus } from '../booking/appointment-token';
import type { Clock } from '../ports/clock';
import { getZonedDateLabel, getZonedTimeLabel, zonedDateTimeToUtcIso } from '../schedule/timezone';
import { isValidWorkingHoursDay, type WorkingHoursDay } from '../schedule/working-hours';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 24 * 60;
const MANUAL_SLOT_GRID_MIN = 5;
const VISUAL_START_MARK_STEP_MIN = 30;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const APPOINTMENT_ORIGINS = ['public_web', 'manual'] as const;
export type AppointmentOrigin = (typeof APPOINTMENT_ORIGINS)[number];

export const MANUAL_BOOKING_ERROR_CODES = [
  'invalid_input',
  'unauthorized',
  'service_not_available',
  'slot_in_past',
  'outside_working_hours',
  'break_conflict',
  'time_off_conflict',
  'slot_taken',
  'unavailable',
  'upstream_error',
] as const;

export type ManualBookingErrorCode = (typeof MANUAL_BOOKING_ERROR_CODES)[number];

export interface ManualBookingConfirmation {
  readonly appointmentUuid: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly totalPriceCop: number;
  readonly totalDurationMin: number;
}

export type ManualBookingResult =
  | ({ readonly ok: true } & ManualBookingConfirmation)
  | {
      readonly ok: false;
      readonly code: ManualBookingErrorCode;
    };

export interface AgendaAppointmentServiceSnapshot {
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
}

export interface AgendaAppointmentRecord {
  readonly uuid: string;
  readonly customerName: string;
  readonly customerPhone: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly totalPriceCop: number;
  readonly totalDurationMin: number;
  readonly status: AppointmentStatus;
  readonly origin: AppointmentOrigin;
  readonly services: readonly AgendaAppointmentServiceSnapshot[];
}

export interface AgendaTimeOffRecord {
  readonly uuid: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reason: string | null;
}

export interface AgendaActiveServiceOption {
  readonly uuid: string;
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
  readonly sortOrder: number;
}

export interface FreeSlotStartOption {
  readonly startsAt: string;
  readonly timeLabel: string;
  readonly maxDurationMin: number;
}

export type DailyAgendaBlock =
  | {
      readonly kind: 'appointment';
      readonly startsAt: string;
      readonly endsAt: string;
      readonly startTimeLabel: string;
      readonly endTimeLabel: string;
      readonly appointment: AgendaAppointmentRecord;
    }
  | {
      readonly kind: 'break';
      readonly startsAt: string;
      readonly endsAt: string;
      readonly startTimeLabel: string;
      readonly endTimeLabel: string;
    }
  | {
      readonly kind: 'time_off';
      readonly startsAt: string;
      readonly endsAt: string;
      readonly startTimeLabel: string;
      readonly endTimeLabel: string;
      readonly timeOff: AgendaTimeOffRecord;
    }
  | {
      readonly kind: 'free_slot';
      readonly startsAt: string;
      readonly endsAt: string;
      readonly startTimeLabel: string;
      readonly endTimeLabel: string;
      readonly durationMin: number;
      readonly candidateStarts: readonly FreeSlotStartOption[];
    };

export interface DailyAgendaInput {
  readonly date: string;
  readonly timeZone: string;
  readonly workingHours: readonly WorkingHoursDay[];
  readonly appointments: readonly AgendaAppointmentRecord[];
  readonly timeOff: readonly AgendaTimeOffRecord[];
  /** Shortest active service duration, or `null` when the business has no active services. */
  readonly minServiceDurationMin: number | null;
}

export interface DailyAgendaTimeline {
  readonly date: string;
  readonly timeZone: string;
  readonly isWorkingDay: boolean;
  readonly workingHoursLabel: string | null;
  readonly blocks: readonly DailyAgendaBlock[];
  /** Cancelled and no-show appointments kept visible without blocking free slots. */
  readonly inactiveAppointments: readonly AgendaAppointmentRecord[];
}

interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

interface Interval {
  start: number;
  end: number;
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

function addDays(date: CalendarDate, deltaDays: number): CalendarDate {
  const probe = new Date(Date.UTC(date.year, date.month - 1, date.day + deltaDays));
  return {
    year: probe.getUTCFullYear(),
    month: probe.getUTCMonth() + 1,
    day: probe.getUTCDate(),
  };
}

function calendarDayOfWeek(date: CalendarDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

export function isValidCalendarDate(value: string): boolean {
  return parseCalendarDate(value) !== null;
}

export function shiftCalendarDate(value: string, deltaDays: number): string | null {
  const parsed = parseCalendarDate(value);
  if (!parsed || !Number.isInteger(deltaDays)) {
    return null;
  }
  return formatCalendarDate(addDays(parsed, deltaDays));
}

export function resolveSelectedAgendaDate(
  requestedDate: string | null | undefined,
  fallbackTodayDate: string,
): string {
  if (typeof requestedDate === 'string' && isValidCalendarDate(requestedDate.trim())) {
    return requestedDate.trim();
  }
  return fallbackTodayDate;
}

/**
 * Computes the half-open UTC window `[startsAt, endsAt)` corresponding to
 * `[00:00, next 00:00)` on `date` in `timeZone`.
 */
export function getZonedDayUtcBounds(
  date: string,
  timeZone: string,
): { readonly startsAt: string; readonly endsAt: string } | null {
  const nextDate = shiftCalendarDate(date, 1);
  if (!nextDate) {
    return null;
  }
  try {
    const startsAt = zonedDateTimeToUtcIso(date, '00:00', timeZone);
    const endsAt = zonedDateTimeToUtcIso(nextDate, '00:00', timeZone);
    if (!startsAt || !endsAt || Date.parse(endsAt) <= Date.parse(startsAt)) {
      return null;
    }
    return { startsAt, endsAt };
  } catch {
    return null;
  }
}

function clockTimeFromMinutes(totalMinutes: number): string {
  return `${padTwo(Math.floor(totalMinutes / 60))}:${padTwo(totalMinutes % 60)}`;
}

function localMinutesOfDay(instantMs: number, timeZone: string): number {
  const label = getZonedTimeLabel(new Date(instantMs).toISOString(), timeZone);
  const hours = Number(label.slice(0, 2));
  const minutes = Number(label.slice(3, 5));
  return hours * 60 + minutes;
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

function subtractIntervals(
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

function isReleasedAppointmentStatus(status: AppointmentStatus): boolean {
  return status === 'cancelada' || status === 'no_asistio';
}

function alignInstantUpToGridMs(
  date: string,
  instantMs: number,
  gridMin: number,
  timeZone: string,
): number | null {
  const dateAtInstant = getZonedDateLabel(new Date(instantMs).toISOString(), timeZone);
  if (dateAtInstant < date) {
    const midnightIso = zonedDateTimeToUtcIso(date, '00:00', timeZone);
    return midnightIso ? Date.parse(midnightIso) : null;
  }
  if (dateAtInstant > date) {
    return null;
  }

  const truncatedMinMs = Math.ceil(instantMs / MS_PER_MINUTE) * MS_PER_MINUTE;
  if (getZonedDateLabel(new Date(truncatedMinMs).toISOString(), timeZone) !== date) {
    return null;
  }
  const rawMin = localMinutesOfDay(truncatedMinMs, timeZone);
  const alignedMin = Math.ceil(rawMin / gridMin) * gridMin;
  if (alignedMin >= MINUTES_PER_DAY) {
    return null;
  }
  const iso = zonedDateTimeToUtcIso(date, clockTimeFromMinutes(alignedMin), timeZone);
  return iso ? Date.parse(iso) : null;
}

function buildCandidateStartsForFreeWindow(
  date: string,
  alignedStartMs: number,
  freeEndMs: number,
  minServiceDurationMin: number | null,
  timeZone: string,
): FreeSlotStartOption[] {
  if (
    minServiceDurationMin === null ||
    !Number.isInteger(minServiceDurationMin) ||
    minServiceDurationMin < MANUAL_SLOT_GRID_MIN
  ) {
    return [];
  }

  const minDurationMs = minServiceDurationMin * MS_PER_MINUTE;
  if (alignedStartMs + minDurationMs > freeEndMs) {
    return [];
  }

  const candidatesMs: number[] = [alignedStartMs];
  const startMinute = localMinutesOfDay(alignedStartMs, timeZone);
  let nextMarkMin =
    (Math.floor(startMinute / VISUAL_START_MARK_STEP_MIN) + 1) * VISUAL_START_MARK_STEP_MIN;

  while (nextMarkMin < MINUTES_PER_DAY) {
    const markIso = zonedDateTimeToUtcIso(date, clockTimeFromMinutes(nextMarkMin), timeZone);
    if (!markIso) {
      break;
    }
    const markMs = Date.parse(markIso);
    if (markMs + minDurationMs > freeEndMs) {
      break;
    }
    if (markMs > alignedStartMs) {
      candidatesMs.push(markMs);
    }
    nextMarkMin += VISUAL_START_MARK_STEP_MIN;
  }

  return candidatesMs.map((candidateMs) => {
    const startsAt = new Date(candidateMs).toISOString();
    return {
      startsAt,
      timeLabel: getZonedTimeLabel(startsAt, timeZone),
      maxDurationMin: Math.floor((freeEndMs - candidateMs) / MS_PER_MINUTE),
    };
  });
}

function blockSortRank(kind: DailyAgendaBlock['kind']): number {
  switch (kind) {
    case 'appointment':
      return 0;
    case 'break':
      return 1;
    case 'time_off':
      return 2;
    case 'free_slot':
      return 3;
  }
}

/**
 * Builds the chronological daily agenda blocks for `input.date` in `input.timeZone`.
 *
 * - Active and completed appointments occupy their exact intervals.
 * - Cancelled and no-show appointments are separated into `inactiveAppointments`
 *   so their freed intervals become actionable `free_slot` blocks again.
 * - Past free windows before `clock.now()` are trimmed so the professional only
 *   sees actionable upcoming huecos libres.
 */
export function buildDailyAgendaTimeline(
  clock: Clock,
  input: DailyAgendaInput,
): DailyAgendaTimeline {
  const calendarDate = parseCalendarDate(input.date);
  const bounds = getZonedDayUtcBounds(input.date, input.timeZone);
  if (!calendarDate || !bounds) {
    throw new Error(`Fecha o zona horaria inválida para la agenda: ${input.date} (${input.timeZone}).`);
  }

  const now = clock.now();
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error('El reloj entregó un instante inválido.');
  }
  const nowMs = now.getTime();
  const dayStartMs = Date.parse(bounds.startsAt);
  const dayEndMs = Date.parse(bounds.endsAt);

  const dayOfWeek = calendarDayOfWeek(calendarDate);
  const rawDayHours = input.workingHours.find((item) => item.dayOfWeek === dayOfWeek);
  const dayHours = rawDayHours && isValidWorkingHoursDay(rawDayHours) ? rawDayHours : null;
  const isWorkingDay = Boolean(dayHours?.isWorking);
  const workingHoursLabel =
    dayHours && dayHours.isWorking ? `${dayHours.startTime}–${dayHours.endTime}` : null;

  const timelineAppointments: AgendaAppointmentRecord[] = [];
  const inactiveAppointments: AgendaAppointmentRecord[] = [];

  for (const appointment of input.appointments) {
    const startMs = Date.parse(appointment.startsAt);
    const endMs = Date.parse(appointment.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }
    if (endMs <= dayStartMs || startMs >= dayEndMs) {
      continue;
    }
    if (isReleasedAppointmentStatus(appointment.status)) {
      inactiveAppointments.push(appointment);
    } else {
      timelineAppointments.push(appointment);
    }
  }

  timelineAppointments.sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  inactiveAppointments.sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));

  const blocks: DailyAgendaBlock[] = [];
  const busyIntervals: Interval[] = [];

  for (const appointment of timelineAppointments) {
    const startMs = Date.parse(appointment.startsAt);
    const endMs = Date.parse(appointment.endsAt);
    busyIntervals.push({ start: startMs, end: endMs });
    const clampedStartIso = new Date(Math.max(startMs, dayStartMs)).toISOString();
    const clampedEndIso = new Date(Math.min(endMs, dayEndMs)).toISOString();
    blocks.push({
      kind: 'appointment',
      startsAt: appointment.startsAt,
      endsAt: appointment.endsAt,
      startTimeLabel: getZonedTimeLabel(clampedStartIso, input.timeZone),
      endTimeLabel: getZonedTimeLabel(clampedEndIso, input.timeZone),
      appointment,
    });
  }

  for (const item of input.timeOff) {
    const startMs = Date.parse(item.startsAt);
    const endMs = Date.parse(item.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      continue;
    }
    if (endMs <= dayStartMs || startMs >= dayEndMs) {
      continue;
    }
    busyIntervals.push({ start: startMs, end: endMs });
    const clampedStartIso = new Date(Math.max(startMs, dayStartMs)).toISOString();
    const clampedEndIso = new Date(Math.min(endMs, dayEndMs)).toISOString();
    blocks.push({
      kind: 'time_off',
      startsAt: clampedStartIso,
      endsAt: clampedEndIso,
      startTimeLabel: getZonedTimeLabel(clampedStartIso, input.timeZone),
      endTimeLabel: getZonedTimeLabel(clampedEndIso, input.timeZone),
      timeOff: item,
    });
  }

  if (dayHours && dayHours.isWorking) {
    const shiftStartIso = zonedDateTimeToUtcIso(input.date, dayHours.startTime, input.timeZone);
    const shiftEndIso = zonedDateTimeToUtcIso(input.date, dayHours.endTime, input.timeZone);
    const shiftHasRemainingTime = Boolean(shiftEndIso && Date.parse(shiftEndIso) > nowMs);

    if (
      dayHours.breakStart !== null &&
      dayHours.breakEnd !== null &&
      (shiftHasRemainingTime || blocks.length > 0)
    ) {
      const breakStartIso = zonedDateTimeToUtcIso(input.date, dayHours.breakStart, input.timeZone);
      const breakEndIso = zonedDateTimeToUtcIso(input.date, dayHours.breakEnd, input.timeZone);
      if (breakStartIso && breakEndIso) {
        const breakStartMs = Date.parse(breakStartIso);
        const breakEndMs = Date.parse(breakEndIso);
        busyIntervals.push({ start: breakStartMs, end: breakEndMs });
        blocks.push({
          kind: 'break',
          startsAt: breakStartIso,
          endsAt: breakEndIso,
          startTimeLabel: dayHours.breakStart,
          endTimeLabel: dayHours.breakEnd,
        });
      }
    }

    if (shiftStartIso && shiftEndIso) {
      const shiftStartMs = Date.parse(shiftStartIso);
      const shiftEndMs = Date.parse(shiftEndIso);
      if (shiftEndMs > shiftStartMs && shiftEndMs > nowMs) {
        const freeWindows = subtractIntervals(
          mergeIntervals(busyIntervals),
          shiftStartMs,
          shiftEndMs,
        );

        for (const window of freeWindows) {
          const effectiveRawStartMs = Math.max(window.start, nowMs);
          if (window.end <= effectiveRawStartMs) {
            continue;
          }
          const alignedStartMs = alignInstantUpToGridMs(
            input.date,
            effectiveRawStartMs,
            MANUAL_SLOT_GRID_MIN,
            input.timeZone,
          );
          if (alignedStartMs === null || alignedStartMs >= window.end) {
            continue;
          }

          const durationMin = Math.floor((window.end - alignedStartMs) / MS_PER_MINUTE);
          const candidateStarts = buildCandidateStartsForFreeWindow(
            input.date,
            alignedStartMs,
            window.end,
            input.minServiceDurationMin,
            input.timeZone,
          );

          if (input.minServiceDurationMin !== null && candidateStarts.length === 0) {
            continue;
          }

          const startsAt = new Date(alignedStartMs).toISOString();
          const endsAt = new Date(window.end).toISOString();
          blocks.push({
            kind: 'free_slot',
            startsAt,
            endsAt,
            startTimeLabel: getZonedTimeLabel(startsAt, input.timeZone),
            endTimeLabel: getZonedTimeLabel(endsAt, input.timeZone),
            durationMin,
            candidateStarts,
          });
        }
      }
    }
  }

  blocks.sort((left, right) => {
    const diff = Date.parse(left.startsAt) - Date.parse(right.startsAt);
    if (diff !== 0) {
      return diff;
    }
    return blockSortRank(left.kind) - blockSortRank(right.kind);
  });

  return {
    date: input.date,
    timeZone: input.timeZone,
    isWorkingDay,
    workingHoursLabel,
    blocks,
    inactiveAppointments,
  };
}

function isKnownManualErrorCode(value: unknown): value is ManualBookingErrorCode {
  return (
    typeof value === 'string' &&
    (MANUAL_BOOKING_ERROR_CODES as readonly string[]).includes(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Pure preview helper for manual booking forms: computes the localized `HH:mm`
 * end time in `timeZone` from a local `date`, `startTime`, and summed duration.
 */
export function computeManualAppointmentEndLabel(
  date: string,
  startTime: string,
  totalDurationMin: number,
  timeZone: string,
): string | null {
  if (!Number.isInteger(totalDurationMin) || totalDurationMin <= 0) {
    return null;
  }
  const startIso = zonedDateTimeToUtcIso(date, startTime, timeZone);
  if (!startIso) {
    return null;
  }
  const endMs = Date.parse(startIso) + totalDurationMin * MS_PER_MINUTE;
  return getZonedTimeLabel(new Date(endMs).toISOString(), timeZone);
}

/**
 * Maps raw `create_manual_appointment` RPC payloads or Postgres errors (including
 * SQLSTATE `23P01` exclusion conflicts) into a safe domain `ManualBookingResult`.
 */
export function mapManualBookingRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): ManualBookingResult {
  if (rpcError) {
    if (rpcError.code === '23P01') {
      return { ok: false, code: 'slot_taken' };
    }
    if (rpcError.code === '22023') {
      return { ok: false, code: 'invalid_input' };
    }
    if (rpcError.code === '28000' || rpcError.code === '42501') {
      return { ok: false, code: 'unauthorized' };
    }
    return { ok: false, code: 'upstream_error' };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownManualErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  const appointmentUuid = payload.appointment_uuid;
  const startsAt = payload.starts_at;
  const endsAt = payload.ends_at;
  const totalPriceCop = payload.total_price_cop;
  const totalDurationMin = payload.total_duration_min;

  if (
    typeof appointmentUuid !== 'string' ||
    !UUID_PATTERN.test(appointmentUuid) ||
    typeof startsAt !== 'string' ||
    !Number.isFinite(Date.parse(startsAt)) ||
    typeof endsAt !== 'string' ||
    !Number.isFinite(Date.parse(endsAt)) ||
    typeof totalPriceCop !== 'number' ||
    !Number.isInteger(totalPriceCop) ||
    totalPriceCop < 0 ||
    typeof totalDurationMin !== 'number' ||
    !Number.isInteger(totalDurationMin) ||
    totalDurationMin <= 0
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    appointmentUuid,
    startsAt: new Date(Date.parse(startsAt)).toISOString(),
    endsAt: new Date(Date.parse(endsAt)).toISOString(),
    totalPriceCop,
    totalDurationMin,
  };
}
