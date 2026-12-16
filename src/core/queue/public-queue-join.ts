/**
 * Pure public queue join rules and RPC response mapping (SPEC §8.4, T-024).
 *
 * The public join never receives tokens for existing queue entries: a duplicate
 * active turn today is reported as `already_in_queue` without exposing secrets.
 */

export const PUBLIC_QUEUE_JOIN_IP_MAX_ATTEMPTS = 15;
export const PUBLIC_QUEUE_JOIN_PHONE_MAX_ATTEMPTS = 8;
export const PUBLIC_QUEUE_JOIN_GATEWAY_MAX_ATTEMPTS = 60;
export const PUBLIC_QUEUE_JOIN_RATE_WINDOW_SEC = 600;

export const PUBLIC_QUEUE_JOIN_ERROR_CODES = [
  'request_rejected',
  'invalid_input',
  'data_policy_required',
  'rate_limited',
  'business_not_found',
  'business_closed',
  'service_not_available',
  'already_in_queue',
  'unavailable',
  'upstream_error',
] as const;

export type PublicQueueJoinErrorCode = (typeof PUBLIC_QUEUE_JOIN_ERROR_CODES)[number];

export interface PublicQueueJoinConfirmation {
  readonly queueUuid: string;
  readonly accessToken: string;
  readonly position: number;
  readonly queueDate: string;
}

export type PublicQueueJoinResult =
  | ({ readonly ok: true } & PublicQueueJoinConfirmation)
  | {
      readonly ok: false;
      readonly code: PublicQueueJoinErrorCode;
      readonly retryAfterSec?: number;
    };

const ACCESS_TOKEN_HEX_PATTERN = /^[0-9a-f]{32,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isKnownErrorCode(value: unknown): value is PublicQueueJoinErrorCode {
  return (
    typeof value === 'string' &&
    (PUBLIC_QUEUE_JOIN_ERROR_CODES as readonly string[]).includes(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidCalendarDate(value: string): boolean {
  if (!CALENDAR_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Maps raw RPC output or Postgres errors into a sanitized `PublicQueueJoinResult`.
 * Duplicate active turns never include a token; only the newly created entry
 * returns `access_token`.
 */
export function mapPublicQueueJoinRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): PublicQueueJoinResult {
  if (rpcError) {
    if (rpcError.code === '23505') {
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
    const code: PublicQueueJoinErrorCode = isKnownErrorCode(payload.code)
      ? payload.code
      : 'upstream_error';
    const rawRetry = payload.retry_after_sec;
    if (
      code === 'rate_limited' &&
      typeof rawRetry === 'number' &&
      Number.isInteger(rawRetry) &&
      rawRetry > 0
    ) {
      return { ok: false, code, retryAfterSec: rawRetry };
    }
    return { ok: false, code };
  }

  const queueUuid = payload.queue_uuid;
  const accessToken = payload.access_token;
  const position = payload.position;
  const queueDate = payload.queue_date;

  if (
    typeof queueUuid !== 'string' ||
    !UUID_PATTERN.test(queueUuid) ||
    typeof accessToken !== 'string' ||
    !ACCESS_TOKEN_HEX_PATTERN.test(accessToken) ||
    typeof position !== 'number' ||
    !Number.isInteger(position) ||
    position <= 0 ||
    typeof queueDate !== 'string' ||
    !isValidCalendarDate(queueDate)
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    queueUuid,
    accessToken,
    position,
    queueDate,
  };
}

export function httpStatusForPublicQueueJoinError(code: PublicQueueJoinErrorCode): number {
  switch (code) {
    case 'request_rejected':
    case 'invalid_input':
    case 'data_policy_required':
      return 400;
    case 'business_not_found':
      return 404;
    case 'business_closed':
    case 'already_in_queue':
      return 409;
    case 'service_not_available':
      return 422;
    case 'rate_limited':
      return 429;
    case 'unavailable':
      return 503;
    case 'upstream_error':
      return 500;
  }
}
