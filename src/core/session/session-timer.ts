import type { Clock } from '../ports/clock';

export const DEFAULT_SESSION_TARGET_MIN = 45;

export interface SessionTimerSnapshot {
  readonly elapsedSec: number;
  readonly targetDurationSec: number;
  readonly isOverTarget: boolean;
  readonly overTargetSec: number;
  readonly formattedElapsed: string;
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats an elapsed duration in seconds as `MM:SS`, switching to `H:MM:SS`
 * once an hour or more has elapsed. Negative inputs clamp to `00:00`.
 */
export function formatElapsedDuration(elapsedSec: number): string {
  const safeSec = Number.isFinite(elapsedSec) ? Math.max(0, Math.floor(elapsedSec)) : 0;
  const hours = Math.floor(safeSec / 3600);
  const minutes = Math.floor((safeSec % 3600) / 60);
  const seconds = safeSec % 60;

  if (hours > 0) {
    return `${hours}:${padTwo(minutes)}:${padTwo(seconds)}`;
  }

  return `${padTwo(minutes)}:${padTwo(seconds)}`;
}

/**
 * Computes elapsed time and over-target status strictly from the persisted
 * `startedAt` timestamp and injected `Clock`, so reloads preserve exact state.
 */
export function computeSessionTimer(
  clock: Clock,
  startedAtIso: string,
  targetDurationMin: number = DEFAULT_SESSION_TARGET_MIN,
): SessionTimerSnapshot {
  const startedAtMs = Date.parse(startedAtIso);
  if (!Number.isFinite(startedAtMs)) {
    throw new Error('La hora de inicio de la sesión no es válida.');
  }

  if (!Number.isInteger(targetDurationMin) || targetDurationMin <= 0) {
    throw new Error('La meta de duración de la sesión debe ser un entero positivo.');
  }

  const nowMs = clock.now().getTime();
  if (!Number.isFinite(nowMs)) {
    throw new Error('El reloj devolvió una fecha inválida.');
  }

  const elapsedSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const targetDurationSec = targetDurationMin * 60;
  const isOverTarget = elapsedSec > targetDurationSec;
  const overTargetSec = Math.max(0, elapsedSec - targetDurationSec);

  return {
    elapsedSec,
    targetDurationSec,
    isOverTarget,
    overTargetSec,
    formattedElapsed: formatElapsedDuration(elapsedSec),
  };
}
