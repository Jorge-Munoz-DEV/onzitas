import type { Clock } from '../ports/clock';

export const SESSION_SOURCE_TYPES = ['appointment', 'queue_entry'] as const;
export type SessionSourceType = (typeof SESSION_SOURCE_TYPES)[number];

export const SESSION_ERROR_CODES = [
  'invalid_input',
  'not_found',
  'session_already_active',
  'invalid_source_status',
  'session_already_ended',
  'unauthorized',
  'unavailable',
  'upstream_error',
] as const;

export type SessionErrorCode = (typeof SESSION_ERROR_CODES)[number];

export const DEFAULT_IMMEDIATE_APPOINTMENT_WINDOW_MIN = 30;

export type SessionStartResult =
  | {
      readonly ok: true;
      readonly sessionUuid: string;
      readonly startedAt: string;
      readonly targetDurationMin: number;
    }
  | { readonly ok: false; readonly code: SessionErrorCode };

export type SessionFinishResult =
  | {
      readonly ok: true;
      readonly sessionUuid: string;
      readonly receiptUuid: string;
      readonly subtotalCop: number;
      readonly endedAt: string;
      readonly durationSec: number;
      readonly arrivalDelaySec: number | null;
    }
  | { readonly ok: false; readonly code: SessionErrorCode };

export interface NextTurnAppointmentInput {
  readonly uuid: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly status: 'programada' | 'confirmada';
  readonly customerName: string;
  readonly serviceNames: readonly string[];
}

export interface NextTurnQueueInput {
  readonly uuid: string;
  readonly position: number;
  readonly status: 'esperando' | 'llamado';
  readonly customerName: string;
  readonly serviceNames: readonly string[];
  readonly estimatedStartAt: string | null;
}

export interface NextTurnSelectionInput {
  readonly appointments: readonly NextTurnAppointmentInput[];
  readonly queueEntries: readonly NextTurnQueueInput[];
  readonly immediateWindowMin?: number;
}

export type NextTurnCandidate =
  | {
      readonly sourceType: 'queue_entry';
      readonly uuid: string;
      readonly customerName: string;
      readonly serviceNames: readonly string[];
      readonly position: number;
      readonly status: 'esperando' | 'llamado';
      readonly estimatedStartAt: string | null;
    }
  | {
      readonly sourceType: 'appointment';
      readonly uuid: string;
      readonly customerName: string;
      readonly serviceNames: readonly string[];
      readonly startsAt: string;
      readonly endsAt: string;
      readonly status: 'programada' | 'confirmada';
    };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownSessionErrorCode(value: unknown): value is SessionErrorCode {
  return (
    typeof value === 'string' &&
    (SESSION_ERROR_CODES as readonly string[]).includes(value)
  );
}

function mapRpcFailure(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): { readonly ok: false; readonly code: SessionErrorCode } | null {
  if (rpcError) {
    if (rpcError.code === '28000' || rpcError.code === '42501') {
      return { ok: false, code: 'unauthorized' };
    }
    if (rpcError.code === '23505') {
      return { ok: false, code: 'session_already_active' };
    }
    if (rpcError.code === '22023') {
      return { ok: false, code: 'invalid_input' };
    }
    return { ok: false, code: 'upstream_error' };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownSessionErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  return null;
}

/**
 * Maps raw output from `start_professional_session` without leaking SQL details.
 */
export function mapStartSessionRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): SessionStartResult {
  const failure = mapRpcFailure(payload, rpcError);
  if (failure) {
    return failure;
  }

  const record = payload as Record<string, unknown>;
  const sessionUuid = record.session_uuid;
  const startedAt = record.started_at;
  const targetDurationMin = record.target_duration_min;

  if (
    typeof sessionUuid !== 'string' ||
    !UUID_PATTERN.test(sessionUuid) ||
    typeof startedAt !== 'string' ||
    !Number.isFinite(Date.parse(startedAt)) ||
    typeof targetDurationMin !== 'number' ||
    !Number.isInteger(targetDurationMin) ||
    targetDurationMin <= 0
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    sessionUuid,
    startedAt: new Date(Date.parse(startedAt)).toISOString(),
    targetDurationMin,
  };
}

/**
 * Maps raw output from `finish_professional_session` without leaking SQL details.
 */
export function mapFinishSessionRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): SessionFinishResult {
  const failure = mapRpcFailure(payload, rpcError);
  if (failure) {
    return failure;
  }

  const record = payload as Record<string, unknown>;
  const sessionUuid = record.session_uuid;
  const receiptUuid = record.receipt_uuid;
  const subtotalCop = record.subtotal_cop;
  const endedAt = record.ended_at;
  const durationSec = record.duration_sec;
  const arrivalDelaySec = record.arrival_delay_sec;

  if (
    typeof sessionUuid !== 'string' ||
    !UUID_PATTERN.test(sessionUuid) ||
    typeof receiptUuid !== 'string' ||
    !UUID_PATTERN.test(receiptUuid) ||
    typeof subtotalCop !== 'number' ||
    !Number.isInteger(subtotalCop) ||
    subtotalCop < 0 ||
    typeof endedAt !== 'string' ||
    !Number.isFinite(Date.parse(endedAt)) ||
    typeof durationSec !== 'number' ||
    !Number.isInteger(durationSec) ||
    durationSec < 0 ||
    (arrivalDelaySec !== null &&
      arrivalDelaySec !== undefined &&
      (typeof arrivalDelaySec !== 'number' || !Number.isInteger(arrivalDelaySec)))
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    sessionUuid,
    receiptUuid,
    subtotalCop,
    endedAt: new Date(Date.parse(endedAt)).toISOString(),
    durationSec,
    arrivalDelaySec: typeof arrivalDelaySec === 'number' ? arrivalDelaySec : null,
  };
}

/**
 * Picks the immediate next turn to display on `Hoy` (`SPEC` §8.1):
 * 1) called queue turn, 2) upcoming appointment within the immediate window,
 * 3) waiting queue turn, 4) later appointment today.
 */
export function selectNextTurnForToday(
  clock: Clock,
  input: NextTurnSelectionInput,
): NextTurnCandidate | null {
  const nowMs = clock.now().getTime();
  if (!Number.isFinite(nowMs)) {
    throw new Error('El reloj devolvió una fecha inválida.');
  }

  const windowMin = input.immediateWindowMin ?? DEFAULT_IMMEDIATE_APPOINTMENT_WINDOW_MIN;
  const immediateCutoffMs = nowMs + Math.max(0, windowMin) * 60_000;

  const sortedQueue = input.queueEntries
    .slice()
    .sort((left, right) => left.position - right.position);

  const calledTurn = sortedQueue.find((entry) => entry.status === 'llamado');
  if (calledTurn) {
    return {
      sourceType: 'queue_entry',
      uuid: calledTurn.uuid,
      customerName: calledTurn.customerName,
      serviceNames: calledTurn.serviceNames,
      position: calledTurn.position,
      status: calledTurn.status,
      estimatedStartAt: calledTurn.estimatedStartAt,
    };
  }

  const sortedAppointments = input.appointments
    .filter((appointment) => Number.isFinite(Date.parse(appointment.startsAt)))
    .slice()
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));

  const immediateAppointment = sortedAppointments.find(
    (appointment) => Date.parse(appointment.startsAt) <= immediateCutoffMs,
  );
  if (immediateAppointment) {
    return {
      sourceType: 'appointment',
      uuid: immediateAppointment.uuid,
      customerName: immediateAppointment.customerName,
      serviceNames: immediateAppointment.serviceNames,
      startsAt: immediateAppointment.startsAt,
      endsAt: immediateAppointment.endsAt,
      status: immediateAppointment.status,
    };
  }

  const waitingTurn = sortedQueue.find((entry) => entry.status === 'esperando');
  if (waitingTurn) {
    return {
      sourceType: 'queue_entry',
      uuid: waitingTurn.uuid,
      customerName: waitingTurn.customerName,
      serviceNames: waitingTurn.serviceNames,
      position: waitingTurn.position,
      status: waitingTurn.status,
      estimatedStartAt: waitingTurn.estimatedStartAt,
    };
  }

  const nextAppointment = sortedAppointments[0];
  if (nextAppointment) {
    return {
      sourceType: 'appointment',
      uuid: nextAppointment.uuid,
      customerName: nextAppointment.customerName,
      serviceNames: nextAppointment.serviceNames,
      startsAt: nextAppointment.startsAt,
      endsAt: nextAppointment.endsAt,
      status: nextAppointment.status,
    };
  }

  return null;
}
