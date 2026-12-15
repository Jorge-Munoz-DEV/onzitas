/**
 * Pure appointment status state machine and panel lifecycle rules (T-021).
 *
 * Defines the single source of truth for allowed `appointments.status`
 * transitions across the domain, which actions are available to the
 * professional from the `Agenda` panel, and pure RPC response mappers.
 * Zero framework, database, or React dependencies.
 */

import { APPOINTMENT_STATUSES, type AppointmentStatus } from '../booking/appointment-token';
import type { Clock } from '../ports/clock';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TERMINAL_APPOINTMENT_STATUSES = [
  'completada',
  'cancelada',
  'no_asistio',
] as const satisfies readonly AppointmentStatus[];

export type TerminalAppointmentStatus = (typeof TERMINAL_APPOINTMENT_STATUSES)[number];

export const RESCHEDULABLE_APPOINTMENT_STATUSES = [
  'programada',
  'confirmada',
] as const satisfies readonly AppointmentStatus[];

export type ReschedulableAppointmentStatus = (typeof RESCHEDULABLE_APPOINTMENT_STATUSES)[number];

/**
 * Target statuses that the professional can apply directly from the `Agenda`
 * panel (`en_curso` and `completada` belong exclusively to atomic `sessions`
 * lifecycle operations in Phase 4).
 */
export const PANEL_TARGET_APPOINTMENT_STATUSES = [
  'confirmada',
  'cancelada',
  'no_asistio',
] as const satisfies readonly AppointmentStatus[];

export type PanelTargetAppointmentStatus = (typeof PANEL_TARGET_APPOINTMENT_STATUSES)[number];

/**
 * Exhaustive transition graph for `appointments.status` (SPEC §7.7, §8.1, §10):
 * - `programada` -> `confirmada` | `en_curso` | `cancelada` | `no_asistio`
 * - `confirmada` -> `en_curso` | `cancelada` | `no_asistio`
 * - `en_curso`   -> `completada`
 * - `completada` | `cancelada` | `no_asistio` -> terminal (no outgoing edges)
 */
export const ALLOWED_APPOINTMENT_TRANSITIONS: Readonly<
  Record<AppointmentStatus, readonly AppointmentStatus[]>
> = {
  programada: ['confirmada', 'en_curso', 'cancelada', 'no_asistio'],
  confirmada: ['en_curso', 'cancelada', 'no_asistio'],
  en_curso: ['completada'],
  completada: [],
  cancelada: [],
  no_asistio: [],
};

export type AppointmentTransitionRejectionReason =
  | 'same_status'
  | 'terminal_status'
  | 'invalid_transition';

export type AppointmentTransitionValidation =
  | {
      readonly ok: true;
      readonly from: AppointmentStatus;
      readonly to: AppointmentStatus;
    }
  | {
      readonly ok: false;
      readonly reason: AppointmentTransitionRejectionReason;
      readonly from: AppointmentStatus;
      readonly to: AppointmentStatus;
    };

export interface AgendaAppointmentActions {
  readonly canConfirm: boolean;
  readonly canReschedule: boolean;
  readonly canCancel: boolean;
  readonly canMarkNoShow: boolean;
}

export const APPOINTMENT_MANAGEMENT_ERROR_CODES = [
  'invalid_input',
  'unauthorized',
  'not_found',
  'invalid_transition',
  'no_show_before_start',
  'slot_in_past',
  'outside_working_hours',
  'break_conflict',
  'time_off_conflict',
  'slot_taken',
  'unavailable',
  'upstream_error',
] as const;

export type AppointmentManagementErrorCode =
  (typeof APPOINTMENT_MANAGEMENT_ERROR_CODES)[number];

export type PanelAppointmentStatusResult =
  | {
      readonly ok: true;
      readonly appointmentUuid: string;
      readonly previousStatus: AppointmentStatus;
      readonly status: PanelTargetAppointmentStatus;
    }
  | {
      readonly ok: false;
      readonly code: AppointmentManagementErrorCode;
    };

export type RescheduleAppointmentResult =
  | {
      readonly ok: true;
      readonly appointmentUuid: string;
      readonly status: AppointmentStatus;
      readonly startsAt: string;
      readonly endsAt: string;
    }
  | {
      readonly ok: false;
      readonly code: AppointmentManagementErrorCode;
    };

export function isAppointmentStatus(value: unknown): value is AppointmentStatus {
  return (
    typeof value === 'string' && (APPOINTMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isPanelTargetAppointmentStatus(
  value: unknown,
): value is PanelTargetAppointmentStatus {
  return (
    typeof value === 'string' &&
    (PANEL_TARGET_APPOINTMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isTerminalAppointmentStatus(
  status: AppointmentStatus,
): status is TerminalAppointmentStatus {
  return (TERMINAL_APPOINTMENT_STATUSES as readonly string[]).includes(status);
}

export function isReschedulableAppointmentStatus(
  status: AppointmentStatus,
): status is ReschedulableAppointmentStatus {
  return (RESCHEDULABLE_APPOINTMENT_STATUSES as readonly string[]).includes(status);
}

export function getAllowedNextAppointmentStatuses(
  status: AppointmentStatus,
): readonly AppointmentStatus[] {
  return ALLOWED_APPOINTMENT_TRANSITIONS[status];
}

export function validateAppointmentStatusTransition(
  from: AppointmentStatus,
  to: AppointmentStatus,
): AppointmentTransitionValidation {
  if (from === to) {
    return { ok: false, reason: 'same_status', from, to };
  }
  if (isTerminalAppointmentStatus(from)) {
    return { ok: false, reason: 'terminal_status', from, to };
  }
  if (!ALLOWED_APPOINTMENT_TRANSITIONS[from].includes(to)) {
    return { ok: false, reason: 'invalid_transition', from, to };
  }
  return { ok: true, from, to };
}

export function canTransitionAppointmentStatus(
  from: AppointmentStatus,
  to: AppointmentStatus,
): boolean {
  return validateAppointmentStatusTransition(from, to).ok;
}

export function canPanelTransitionAppointmentStatus(
  from: AppointmentStatus,
  to: AppointmentStatus,
): to is PanelTargetAppointmentStatus {
  return isPanelTargetAppointmentStatus(to) && canTransitionAppointmentStatus(from, to);
}

/**
 * Marking an appointment as `no_asistio` requires both a valid state transition
 * (`programada` or `confirmada`) AND that `starts_at` has already arrived
 * (`startsAt <= clock.now()`), preventing premature no-show flags on future dates.
 */
export function canMarkAppointmentNoShow(
  clock: Clock,
  status: AppointmentStatus,
  startsAtIso: string,
): boolean {
  if (!canPanelTransitionAppointmentStatus(status, 'no_asistio')) {
    return false;
  }
  const startsAtMs = Date.parse(startsAtIso);
  return Number.isFinite(startsAtMs) && startsAtMs <= clock.now().getTime();
}

export function getAgendaAppointmentActions(
  status: AppointmentStatus,
  timing?: { readonly clock: Clock; readonly startsAt: string },
): AgendaAppointmentActions {
  return {
    canConfirm: canPanelTransitionAppointmentStatus(status, 'confirmada'),
    canReschedule: isReschedulableAppointmentStatus(status),
    canCancel: canPanelTransitionAppointmentStatus(status, 'cancelada'),
    canMarkNoShow: timing
      ? canMarkAppointmentNoShow(timing.clock, status, timing.startsAt)
      : canPanelTransitionAppointmentStatus(status, 'no_asistio'),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownManagementErrorCode(
  value: unknown,
): value is AppointmentManagementErrorCode {
  return (
    typeof value === 'string' &&
    (APPOINTMENT_MANAGEMENT_ERROR_CODES as readonly string[]).includes(value)
  );
}

function mapRpcErrorToManagementCode(
  rpcError: { readonly code?: string | null; readonly message?: string | null },
): AppointmentManagementErrorCode {
  if (rpcError.code === '23P01') {
    return 'slot_taken';
  }
  if (rpcError.code === '23514') {
    return 'invalid_transition';
  }
  if (rpcError.code === '22023') {
    return 'invalid_input';
  }
  if (rpcError.code === '28000' || rpcError.code === '42501') {
    return 'unauthorized';
  }
  return 'upstream_error';
}

/**
 * Maps `transition_professional_appointment_status` RPC payloads or Postgres
 * errors into a sanitized domain `PanelAppointmentStatusResult`.
 */
export function mapPanelAppointmentStatusRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): PanelAppointmentStatusResult {
  if (rpcError) {
    return { ok: false, code: mapRpcErrorToManagementCode(rpcError) };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownManagementErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  const appointmentUuid = payload.appointment_uuid;
  const previousStatus = payload.previous_status;
  const nextStatus = payload.status;

  if (
    typeof appointmentUuid !== 'string' ||
    !UUID_PATTERN.test(appointmentUuid) ||
    !isAppointmentStatus(previousStatus) ||
    !isPanelTargetAppointmentStatus(nextStatus)
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    appointmentUuid,
    previousStatus,
    status: nextStatus,
  };
}

/**
 * Maps `reschedule_professional_appointment` RPC payloads or Postgres errors
 * (including `23P01` exclusion violations) into `RescheduleAppointmentResult`.
 */
export function mapRescheduleAppointmentRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): RescheduleAppointmentResult {
  if (rpcError) {
    return { ok: false, code: mapRpcErrorToManagementCode(rpcError) };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownManagementErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  const appointmentUuid = payload.appointment_uuid;
  const status = payload.status;
  const startsAt = payload.starts_at;
  const endsAt = payload.ends_at;

  if (
    typeof appointmentUuid !== 'string' ||
    !UUID_PATTERN.test(appointmentUuid) ||
    !isAppointmentStatus(status) ||
    typeof startsAt !== 'string' ||
    !Number.isFinite(Date.parse(startsAt)) ||
    typeof endsAt !== 'string' ||
    !Number.isFinite(Date.parse(endsAt)) ||
    Date.parse(endsAt) <= Date.parse(startsAt)
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    appointmentUuid,
    status,
    startsAt: new Date(Date.parse(startsAt)).toISOString(),
    endsAt: new Date(Date.parse(endsAt)).toISOString(),
  };
}
