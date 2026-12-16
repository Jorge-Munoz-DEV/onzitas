/**
 * Pure rules and RPC response mapping for the professional's queue controls
 * (SPEC §8.4 / §9, T-025 to T-027): in-person entry, offset +/-5 min, call or
 * mark absent, and late-appointment resolution.
 */

export const PROFESSIONAL_QUEUE_ERROR_CODES = [
  'invalid_input',
  'service_not_available',
  'already_in_queue',
  'not_found',
  'invalid_transition',
  'not_late',
  'slot_taken',
  'outside_working_hours',
  'break_conflict',
  'time_off_conflict',
  'unauthorized',
  'unavailable',
  'upstream_error',
] as const;

export type ProfessionalQueueErrorCode = (typeof PROFESSIONAL_QUEUE_ERROR_CODES)[number];

export const QUEUE_OFFSET_STEP_MIN = 5;

export const PROFESSIONAL_QUEUE_STATUS_TARGETS = ['llamado', 'ausente'] as const;
export type ProfessionalQueueStatusTarget = (typeof PROFESSIONAL_QUEUE_STATUS_TARGETS)[number];

export const LATE_APPOINTMENT_ACTIONS = ['wait', 'move_to_queue', 'no_show'] as const;
export type LateAppointmentAction = (typeof LATE_APPOINTMENT_ACTIONS)[number];

export interface ProfessionalQueueSuccess {
  readonly ok: true;
  readonly queueUuid: string | null;
  readonly position: number | null;
  readonly manualOffsetMin: number | null;
  readonly status: string | null;
}

export type ProfessionalQueueResult =
  | ProfessionalQueueSuccess
  | { readonly ok: false; readonly code: ProfessionalQueueErrorCode };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownCode(value: unknown): value is ProfessionalQueueErrorCode {
  return (
    typeof value === 'string' &&
    (PROFESSIONAL_QUEUE_ERROR_CODES as readonly string[]).includes(value)
  );
}

function optionalInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** Clamps a requested step to a non-zero multiple of 5 within +/-60 min, else `null`. */
export function normalizeQueueOffsetDelta(deltaMin: number): number | null {
  if (
    !Number.isInteger(deltaMin) ||
    deltaMin === 0 ||
    Math.abs(deltaMin) > 60 ||
    deltaMin % QUEUE_OFFSET_STEP_MIN !== 0
  ) {
    return null;
  }
  return deltaMin;
}

/**
 * Maps raw RPC output or Postgres errors into a sanitized `ProfessionalQueueResult`.
 * Authentication failures (`28000`, `42501`) never leak SQL detail.
 */
export function mapProfessionalQueueRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): ProfessionalQueueResult {
  if (rpcError) {
    if (rpcError.code === '28000' || rpcError.code === '42501') {
      return { ok: false, code: 'unauthorized' };
    }
    if (rpcError.code === '23505' || rpcError.code === '23P01') {
      return { ok: false, code: 'already_in_queue' };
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
    return { ok: false, code: isKnownCode(payload.code) ? payload.code : 'upstream_error' };
  }

  const rawUuid = payload.queue_uuid;
  const queueUuid = typeof rawUuid === 'string' && UUID_PATTERN.test(rawUuid) ? rawUuid : null;
  return {
    ok: true,
    queueUuid,
    position: optionalInteger(payload.position),
    manualOffsetMin: optionalInteger(payload.manual_offset_min),
    status: typeof payload.status === 'string' ? payload.status : null,
  };
}
