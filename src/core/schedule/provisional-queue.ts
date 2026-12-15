/**
 * Provisional queue occupancy projector for today's availability (DT-018-QUEUE-PROJECTION).
 *
 * Until T-022 introduces the full queue prediction engine (20-session single-service
 * moving average and `manual_offset_min` propagation), public booking for today must
 * still avoid colliding with an active session and customers already waiting in today's
 * queue (SPEC §8.3 and §9). Kept isolated in a single pure module so T-022 can replace
 * it without touching callers.
 */

import type { Clock } from '../ports/clock';
import type { OccupiedRange } from './availability';
import { getZonedDateLabel, zonedDateTimeToUtcIso } from './timezone';
import { isValidWorkingHoursWeek, type WorkingHoursDay } from './working-hours';

const MS_PER_MINUTE = 60_000;
const MIN_QUEUE_DURATION_MIN = 5;
export const MAX_PROVISIONAL_QUEUE_DURATION_MIN = 20 * 480;

export interface ProvisionalActiveSession {
  readonly startedAt: string;
  readonly plannedDurationMin: number;
}

export interface ProvisionalQueueInput {
  readonly timeZone: string;
  readonly workingHours: readonly WorkingHoursDay[];
  readonly timeOff?: readonly OccupiedRange[];
  readonly appointments?: readonly OccupiedRange[];
  readonly activeSession?: ProvisionalActiveSession | null;
  /** Today's active queue entries (`esperando`, `llamado`) ordered by `position` ascending. */
  readonly waitingQueueDurationsMin?: readonly number[];
}

interface Interval {
  start: number;
  end: number;
}

function invalidQueueInput(detail: string): never {
  throw new Error(`Proyección provisional de cola inválida: ${detail}.`);
}

function assertValidTimeZone(timeZone: string): void {
  if (typeof timeZone !== 'string' || timeZone.trim() === '') {
    invalidQueueInput('la zona horaria está vacía');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    invalidQueueInput(`la zona horaria "${timeZone}" no es válida`);
  }
}

function toIntervals(ranges: readonly OccupiedRange[], label: string): Interval[] {
  return ranges.map((range) => {
    const start = Date.parse(range.startsAt);
    const end = Date.parse(range.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      invalidQueueInput(`el rango de ${label} no es válido (${range.startsAt} → ${range.endsAt})`);
    }
    return { start, end };
  });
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

function calendarDayOfWeek(dateLabel: string): number {
  const [year, month, day] = dateLabel.split('-').map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)).getUTCDay();
}

function zonedTimeToMs(dateLabel: string, time: string, timeZone: string): number {
  const iso = zonedDateTimeToUtcIso(dateLabel, time, timeZone);
  if (!iso) {
    invalidQueueInput(`no se pudo resolver ${dateLabel} ${time} en ${timeZone}`);
  }
  return Date.parse(iso);
}

function findEarliestContinuousSlot(
  cursorMs: number,
  durationMs: number,
  fixedBlocks: readonly Interval[],
): number {
  let candidateStart = cursorMs;
  let advanced = true;
  while (advanced) {
    advanced = false;
    for (const block of fixedBlocks) {
      if (block.end <= candidateStart) {
        continue;
      }
      if (block.start >= candidateStart + durationMs) {
        break;
      }
      candidateStart = block.end;
      advanced = true;
      break;
    }
  }
  return candidateStart;
}

/**
 * Projects today's in-progress session and waiting queue entries into half-open
 * `[startsAt, endsAt)` occupied blocks that `generateAvailableSlots` excludes.
 */
export function projectProvisionalQueueBlocks(
  clock: Clock,
  input: ProvisionalQueueInput,
): OccupiedRange[] {
  assertValidTimeZone(input.timeZone);
  if (!isValidWorkingHoursWeek(input.workingHours)) {
    invalidQueueInput('la semana debe contener siete horarios válidos');
  }

  const now = clock.now();
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    invalidQueueInput('el reloj entregó un instante inválido');
  }
  const nowMs = now.getTime();
  const blocks: OccupiedRange[] = [];

  let sessionEndMs = nowMs;
  if (input.activeSession) {
    const startedMs = Date.parse(input.activeSession.startedAt);
    const plannedMin = input.activeSession.plannedDurationMin;
    if (
      !Number.isFinite(startedMs) ||
      !Number.isInteger(plannedMin) ||
      plannedMin < MIN_QUEUE_DURATION_MIN ||
      plannedMin > MAX_PROVISIONAL_QUEUE_DURATION_MIN
    ) {
      invalidQueueInput('la sesión activa tiene datos inválidos');
    }
    sessionEndMs = Math.max(nowMs, startedMs + plannedMin * MS_PER_MINUTE);
    if (sessionEndMs > nowMs) {
      blocks.push({
        startsAt: new Date(nowMs).toISOString(),
        endsAt: new Date(sessionEndMs).toISOString(),
      });
    }
  }

  const waitingDurations = input.waitingQueueDurationsMin ?? [];
  for (const durationMin of waitingDurations) {
    if (
      !Number.isInteger(durationMin) ||
      durationMin < MIN_QUEUE_DURATION_MIN ||
      durationMin > MAX_PROVISIONAL_QUEUE_DURATION_MIN
    ) {
      invalidQueueInput('cada duración en cola debe ser un entero entre 5 y 9600 minutos');
    }
  }

  if (waitingDurations.length === 0) {
    return blocks;
  }

  const todayLabel = getZonedDateLabel(now.toISOString(), input.timeZone);
  const todayDow = calendarDayOfWeek(todayLabel);
  const todayHours = input.workingHours.find((day) => day.dayOfWeek === todayDow);
  if (!todayHours || !todayHours.isWorking) {
    return blocks;
  }

  const shiftStartMs = zonedTimeToMs(todayLabel, todayHours.startTime, input.timeZone);
  const shiftEndMs = zonedTimeToMs(todayLabel, todayHours.endTime, input.timeZone);
  if (shiftEndMs <= nowMs) {
    return blocks;
  }

  const rawFixed: Interval[] = [
    ...toIntervals(input.timeOff ?? [], 'time_off'),
    ...toIntervals(input.appointments ?? [], 'cita'),
  ];
  if (todayHours.breakStart !== null && todayHours.breakEnd !== null) {
    rawFixed.push({
      start: zonedTimeToMs(todayLabel, todayHours.breakStart, input.timeZone),
      end: zonedTimeToMs(todayLabel, todayHours.breakEnd, input.timeZone),
    });
  }
  const fixedBlocks = mergeIntervals(rawFixed);

  let cursorMs = Math.max(nowMs, sessionEndMs, shiftStartMs);
  for (const durationMin of waitingDurations) {
    if (cursorMs >= shiftEndMs) {
      break;
    }
    const durationMs = durationMin * MS_PER_MINUTE;
    const startMs = findEarliestContinuousSlot(cursorMs, durationMs, fixedBlocks);
    if (startMs >= shiftEndMs) {
      break;
    }
    const endMs = startMs + durationMs;
    blocks.push({
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
    });
    cursorMs = endMs;
  }

  return blocks;
}
