/**
 * Virtual queue prediction on the single daily timeline (SPEC §9).
 *
 * Pure and deterministic: time comes only from the injected `Clock`.
 */

import type { Clock } from '../ports/clock';
import type { OccupiedRange } from '../schedule/availability';
import { getZonedDateLabel, zonedDateTimeToUtcIso } from '../schedule/timezone';
import { isValidWorkingHoursWeek, type WorkingHoursDay } from '../schedule/working-hours';
import {
  MAX_ESTIMATED_DURATION_MIN,
  MIN_ESTIMATED_DURATION_MIN,
} from './duration-estimate';

const MS_PER_MINUTE = 60_000;
export const QUEUE_DISPLAY_ROUNDING_MIN = 5;
export const DEFAULT_LATE_TOLERANCE_MIN = 10;
export const MAX_MANUAL_OFFSET_MIN = 600;

export type PredictionAppointmentStatus =
  | 'programada'
  | 'confirmada'
  | 'en_curso'
  | 'completada'
  | 'cancelada'
  | 'no_asistio';

export type PredictionQueueStatus =
  | 'esperando'
  | 'llamado'
  | 'en_curso'
  | 'completado'
  | 'ausente'
  | 'cancelado';

export interface PredictionFixedAppointment {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: PredictionAppointmentStatus;
}

export interface PredictionRange {
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface PredictionActiveSession {
  readonly startedAt: string;
  /** Estimated duration of the turn being served (sum of its services). */
  readonly estimatedDurationMin: number;
  /** Historical mean of the services in the session, when known. */
  readonly historicalMeanMin?: number;
}

export interface PredictionQueueEntry {
  readonly id: number;
  readonly position: number;
  readonly status: PredictionQueueStatus;
  readonly durationMin: number;
  readonly manualOffsetMin: number;
}

export interface QueuePredictionInput {
  readonly timeZone: string;
  readonly workingHours: readonly WorkingHoursDay[];
  readonly timeOff?: readonly PredictionRange[];
  readonly appointments?: readonly PredictionFixedAppointment[];
  readonly activeSession?: PredictionActiveSession | null;
  readonly queueEntries: readonly PredictionQueueEntry[];
  readonly lateToleranceMin?: number;
}

export interface PredictedQueueEntry {
  readonly id: number;
  /** 1-based ordinal among active (`esperando`/`llamado`) entries. */
  readonly queuePosition: number;
  /** Estimated start rounded to the nearest 5 minutes (UTC ISO). */
  readonly estimatedStartAt: string;
  readonly estimatedEndAt: string;
  /** True when the turn would end after today's closing time. */
  readonly exceedsShift: boolean;
}

export interface QueuePrediction {
  readonly entries: readonly PredictedQueueEntry[];
  /** Instant from which the queue starts being served. */
  readonly cursorStartAt: string;
  /** False when the professional does not work today: no estimates are produced. */
  readonly workingToday: boolean;
}

interface Interval {
  start: number;
  end: number;
}

interface ComputedQueueEntry {
  readonly id: number;
  readonly queuePosition: number;
  readonly exactStartMs: number;
  readonly exactEndMs: number;
  readonly exceedsShift: boolean;
}

interface ComputedQueuePrediction {
  readonly nowMs: number;
  readonly workingToday: boolean;
  readonly cursorStartMs: number;
  readonly sessionEndMs: number;
  readonly hasActiveSession: boolean;
  readonly shiftEndMs: number;
  readonly fixedBlocks: readonly Interval[];
  readonly entries: readonly ComputedQueueEntry[];
}

function invalidPrediction(detail: string): never {
  throw new Error(`Predicción de cola inválida: ${detail}.`);
}

function assertDuration(value: number, label: string): void {
  if (
    !Number.isInteger(value) ||
    value < MIN_ESTIMATED_DURATION_MIN ||
    value > MAX_ESTIMATED_DURATION_MIN
  ) {
    invalidPrediction(`${label} debe ser un entero entre 5 y 9600 minutos`);
  }
}

function toInterval(range: PredictionRange, label: string): Interval {
  const start = Date.parse(range.startsAt);
  const end = Date.parse(range.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    invalidPrediction(`el rango de ${label} no es válido (${range.startsAt} → ${range.endsAt})`);
  }
  return { start, end };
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

function findEarliestContinuousSlot(
  cursorMs: number,
  durationMs: number,
  fixedBlocks: readonly Interval[],
): number {
  let candidate = cursorMs;
  let advanced = true;
  while (advanced) {
    advanced = false;
    for (const block of fixedBlocks) {
      if (block.end <= candidate) {
        continue;
      }
      if (block.start >= candidate + durationMs) {
        break;
      }
      candidate = block.end;
      advanced = true;
      break;
    }
  }
  return candidate;
}

function roundToDisplayStep(ms: number): number {
  const step = QUEUE_DISPLAY_ROUNDING_MIN * MS_PER_MINUTE;
  return Math.round(ms / step) * step;
}

function calendarDayOfWeek(dateLabel: string): number {
  const [year, month, day] = dateLabel.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).getUTCDay();
}

function zonedTimeToMs(dateLabel: string, time: string, timeZone: string): number {
  const iso = zonedDateTimeToUtcIso(dateLabel, time, timeZone);
  if (!iso) {
    invalidPrediction(`no se pudo resolver ${dateLabel} ${time} en ${timeZone}`);
  }
  return Date.parse(iso);
}

function computeQueuePrediction(clock: Clock, input: QueuePredictionInput): ComputedQueuePrediction {
  if (typeof input.timeZone !== 'string' || input.timeZone.trim() === '') {
    invalidPrediction('la zona horaria está vacía');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone });
  } catch {
    invalidPrediction(`la zona horaria "${input.timeZone}" no es válida`);
  }
  if (!isValidWorkingHoursWeek(input.workingHours)) {
    invalidPrediction('la semana debe contener siete horarios válidos');
  }

  const now = clock.now();
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    invalidPrediction('el reloj entregó un instante inválido');
  }
  const nowMs = now.getTime();

  const lateToleranceMin = input.lateToleranceMin ?? DEFAULT_LATE_TOLERANCE_MIN;
  if (!Number.isInteger(lateToleranceMin) || lateToleranceMin < 0 || lateToleranceMin > 240) {
    invalidPrediction('la tolerancia de retraso debe ser un entero entre 0 y 240 minutos');
  }

  const activeEntries = input.queueEntries
    .filter((entry) => entry.status === 'esperando' || entry.status === 'llamado')
    .slice()
    .sort((left, right) => left.position - right.position || left.id - right.id);

  for (const entry of activeEntries) {
    assertDuration(entry.durationMin, 'la duración de cada turno en cola');
    if (
      !Number.isInteger(entry.manualOffsetMin) ||
      Math.abs(entry.manualOffsetMin) > MAX_MANUAL_OFFSET_MIN
    ) {
      invalidPrediction(`el ajuste manual debe ser un entero entre -${MAX_MANUAL_OFFSET_MIN} y ${MAX_MANUAL_OFFSET_MIN}`);
    }
  }

  const hasActiveSession = Boolean(input.activeSession);
  let sessionEndMs = nowMs;
  if (input.activeSession) {
    const startedMs = Date.parse(input.activeSession.startedAt);
    assertDuration(input.activeSession.estimatedDurationMin, 'la duración de la sesión activa');
    if (input.activeSession.historicalMeanMin !== undefined) {
      assertDuration(input.activeSession.historicalMeanMin, 'la media histórica de la sesión');
    }
    if (!Number.isFinite(startedMs)) {
      invalidPrediction('la sesión activa tiene un inicio inválido');
    }
    const expectedMin = Math.max(
      input.activeSession.estimatedDurationMin,
      input.activeSession.historicalMeanMin ?? 0,
    );
    sessionEndMs = Math.max(nowMs, startedMs + expectedMin * MS_PER_MINUTE);
  }

  const todayLabel = getZonedDateLabel(now.toISOString(), input.timeZone);
  const todayHours = input.workingHours.find(
    (day) => day.dayOfWeek === calendarDayOfWeek(todayLabel),
  );
  if (!todayHours || !todayHours.isWorking) {
    return {
      nowMs,
      workingToday: false,
      cursorStartMs: nowMs,
      sessionEndMs,
      hasActiveSession,
      shiftEndMs: nowMs,
      fixedBlocks: [],
      entries: [],
    };
  }

  const shiftStartMs = zonedTimeToMs(todayLabel, todayHours.startTime, input.timeZone);
  const shiftEndMs = zonedTimeToMs(todayLabel, todayHours.endTime, input.timeZone);

  const rawFixed: Interval[] = (input.timeOff ?? []).map((range) => toInterval(range, 'time_off'));
  for (const appointment of input.appointments ?? []) {
    const interval = toInterval(appointment, 'cita');
    if (appointment.status !== 'programada' && appointment.status !== 'confirmada') {
      continue;
    }
    if (interval.start + lateToleranceMin * MS_PER_MINUTE < nowMs) {
      continue; // expired without being attended: shown as "Con retraso", not a fixed block
    }
    rawFixed.push(interval);
  }
  if (todayHours.breakStart !== null && todayHours.breakEnd !== null) {
    rawFixed.push({
      start: zonedTimeToMs(todayLabel, todayHours.breakStart, input.timeZone),
      end: zonedTimeToMs(todayLabel, todayHours.breakEnd, input.timeZone),
    });
  }
  const fixedBlocks = mergeIntervals(rawFixed);

  let cursorMs = Math.max(nowMs, shiftStartMs, sessionEndMs);
  const cursorStartMs = cursorMs;
  const entries: ComputedQueueEntry[] = [];

  activeEntries.forEach((entry, index) => {
    const durationMs = entry.durationMin * MS_PER_MINUTE;
    const offsetMs = entry.manualOffsetMin * MS_PER_MINUTE;
    const slotStartMs = findEarliestContinuousSlot(cursorMs, durationMs, fixedBlocks);
    const exactStartMs = Math.max(nowMs, slotStartMs + offsetMs);
    entries.push({
      id: entry.id,
      queuePosition: index + 1,
      exactStartMs,
      exactEndMs: exactStartMs + durationMs,
      exceedsShift: exactStartMs + durationMs > shiftEndMs,
    });
    cursorMs = Math.max(nowMs, slotStartMs + durationMs + offsetMs);
  });

  return {
    nowMs,
    workingToday: true,
    cursorStartMs,
    sessionEndMs,
    hasActiveSession,
    shiftEndMs,
    fixedBlocks,
    entries,
  };
}

function buildBusyRanges(computed: ComputedQueuePrediction): OccupiedRange[] {
  if (!computed.workingToday) {
    return [];
  }

  const ranges: OccupiedRange[] = [];
  if (computed.hasActiveSession && computed.sessionEndMs > computed.nowMs) {
    ranges.push({
      startsAt: new Date(computed.nowMs).toISOString(),
      endsAt: new Date(computed.sessionEndMs).toISOString(),
    });
  }
  for (const entry of computed.entries) {
    ranges.push({
      startsAt: new Date(entry.exactStartMs).toISOString(),
      endsAt: new Date(entry.exactEndMs).toISOString(),
    });
  }
  return ranges;
}

/**
 * Predicts start times for today's active queue entries.
 *
 * 1. `cursor = max(now, shift start)`; with an in-progress session,
 *    `cursor = max(now, startedAt + max(estimatedDuration, historicalMean))`.
 * 2. Fixed blocks: weekly break, `time_off` and `programada`/`confirmada`
 *    appointments that have not expired (`startsAt + lateTolerance >= now`).
 * 3. Active entries (`esperando`/`llamado`) are walked by `position` ascending; each takes
 *    the first free continuous interval `[t, t + D]` from the cursor.
 * 4. Estimate = `t + manual_offset_min` (never before `now`), rounded to 5 min; the cursor
 *    advances to `max(now, t + D + manual_offset_min)`, propagating the offset to the rest.
 */
export function predictQueueTimeline(clock: Clock, input: QueuePredictionInput): QueuePrediction {
  const computed = computeQueuePrediction(clock, input);
  return {
    workingToday: computed.workingToday,
    cursorStartAt: new Date(computed.cursorStartMs).toISOString(),
    entries: computed.entries.map((entry) => {
      const roundedStartMs = roundToDisplayStep(entry.exactStartMs);
      const durationMs = entry.exactEndMs - entry.exactStartMs;
      return {
        id: entry.id,
        queuePosition: entry.queuePosition,
        estimatedStartAt: new Date(roundedStartMs).toISOString(),
        estimatedEndAt: new Date(roundedStartMs + durationMs).toISOString(),
        exceedsShift: entry.exceedsShift,
      };
    }),
  };
}

/**
 * Exact interval projection (no display rounding) used by public availability
 * and today's booking conflict checks so both share the prediction algorithm.
 */
export function projectQueueBusyRanges(
  clock: Clock,
  input: QueuePredictionInput,
): OccupiedRange[] {
  return buildBusyRanges(computeQueuePrediction(clock, input));
}

/**
 * Estimated wait in whole minutes until the active session and every active
 * queue turn finish, using the exact projected intervals (ceil to the minute).
 */
export function estimateQueueWaitMin(clock: Clock, input: QueuePredictionInput): number {
  const computed = computeQueuePrediction(clock, input);
  const ranges = buildBusyRanges(computed);
  if (ranges.length === 0) {
    return 0;
  }
  let latestEndMs = computed.nowMs;
  for (const range of ranges) {
    const endMs = Date.parse(range.endsAt);
    if (endMs > latestEndMs) {
      latestEndMs = endMs;
    }
  }
  return Math.max(0, Math.ceil((latestEndMs - computed.nowMs) / MS_PER_MINUTE));
}


export interface FreedGapSuggestion {
  /** Queue entry id (as given in the input) that fits the free gap. */
  readonly entryId: number;
  readonly gapStartAt: string;
  readonly gapEndAt: string;
  readonly gapMin: number;
}

/**
 * Detects a free gap before the next fixed block (appointment, break or
 * `time_off`) and suggests calling the first waiting turn (lowest `position`)
 * only when its estimated duration fits it (SPEC §9, T-026). Returns `null`
 * when the professional is busy, someone was already called, the day is
 * closed, there is no waiting turn or it does not fit.
 */
export function suggestFreedGapEntry(
  clock: Clock,
  input: QueuePredictionInput,
): FreedGapSuggestion | null {
  const computed = computeQueuePrediction(clock, input);
  if (!computed.workingToday || computed.hasActiveSession) {
    return null;
  }
  if (input.queueEntries.some((entry) => entry.status === 'llamado')) {
    return null;
  }

  const cursorMs = computed.cursorStartMs;
  const nextBlock = computed.fixedBlocks.find((block) => block.end > cursorMs);
  if (!nextBlock || nextBlock.start <= cursorMs) {
    return null;
  }

  const gapEndMs = Math.min(nextBlock.start, computed.shiftEndMs);
  const gapMin = Math.floor((gapEndMs - cursorMs) / MS_PER_MINUTE);
  if (gapMin < MIN_ESTIMATED_DURATION_MIN) {
    return null;
  }

  const firstWaiting = input.queueEntries
    .filter((entry) => entry.status === 'esperando')
    .slice()
    .sort((left, right) => left.position - right.position || left.id - right.id)[0];
  if (!firstWaiting || firstWaiting.durationMin > gapMin) {
    return null;
  }

  return {
    entryId: firstWaiting.id,
    gapStartAt: new Date(cursorMs).toISOString(),
    gapEndAt: new Date(gapEndMs).toISOString(),
    gapMin,
  };
}

export interface LateAppointmentInput {
  readonly uuid: string;
  readonly startsAt: string;
  readonly status: PredictionAppointmentStatus;
}

export interface LateAppointment {
  readonly uuid: string;
  readonly startsAt: string;
  readonly minutesLate: number;
}

/**
 * Appointments not yet started whose start plus `late_tolerance_min` has
 * passed (same cut-off the prediction uses to stop treating them as fixed).
 */
export function detectLateAppointments(
  clock: Clock,
  appointments: readonly LateAppointmentInput[],
  lateToleranceMin: number = DEFAULT_LATE_TOLERANCE_MIN,
): LateAppointment[] {
  const nowMs = clock.now().getTime();
  return appointments
    .filter((item) => item.status === 'programada' || item.status === 'confirmada')
    .map((item) => ({ item, startMs: Date.parse(item.startsAt) }))
    .filter(({ startMs }) => Number.isFinite(startMs) && startMs + lateToleranceMin * MS_PER_MINUTE < nowMs)
    .sort((left, right) => left.startMs - right.startMs)
    .map(({ item, startMs }) => ({
      uuid: item.uuid,
      startsAt: item.startsAt,
      minutesLate: Math.floor((nowMs - startMs) / MS_PER_MINUTE),
    }));
}
