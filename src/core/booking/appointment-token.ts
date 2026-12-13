/**
 * Pure access rules for the private customer view `/t/{token}` (SPEC §5, §8.3, §8.4).
 *
 * The `access_token` is the only credential a customer without an account has,
 * so this module validates its format, decides whether a cancellation or an
 * attendance confirmation is still allowed, and maps RPC payloads into clean
 * domain results. The servable `Clock` is always injected.
 */

import type { Clock } from '../ports/clock';

export const ACCESS_TOKEN_PATTERN = /^[0-9a-f]{32,128}$/;
export const CANCELLATION_MIN_LEAD_MINUTES = 60;

export const APPOINTMENT_STATUSES = [
  'programada',
  'confirmada',
  'en_curso',
  'completada',
  'cancelada',
  'no_asistio',
] as const;

export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_ACTION_ERROR_CODES = [
  'invalid_input',
  'not_found',
  'not_cancellable',
  'cancellation_window_closed',
  'not_confirmable',
  'upstream_error',
] as const;

export type AppointmentActionErrorCode = (typeof APPOINTMENT_ACTION_ERROR_CODES)[number];

export type AppointmentActionResult =
  | {
      readonly ok: true;
      readonly status: 'confirmada' | 'cancelada';
      readonly alreadyApplied: boolean;
    }
  | { readonly ok: false; readonly code: AppointmentActionErrorCode };

export interface TokenAppointmentService {
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
}

export interface TokenAppointmentBusiness {
  readonly name: string;
  readonly slug: string;
  readonly vertical: string;
  readonly timezone: string;
  readonly address: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
}

export interface TokenAppointmentView {
  readonly type: 'appointment';
  readonly uuid: string;
  readonly status: AppointmentStatus;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly totalPriceCop: number;
  readonly totalDurationMin: number;
  readonly cancelledAt: string | null;
  readonly cancellationSource: 'customer' | 'professional' | null;
  readonly customerName: string;
  readonly business: TokenAppointmentBusiness;
  readonly professionalDisplayName: string;
  readonly services: readonly TokenAppointmentService[];
}

export interface TokenQueueView {
  readonly type: 'queue';
  readonly uuid: string;
  readonly status: string;
  readonly position: number;
  readonly queueDate: string;
  readonly estimatedStartAt: string | null;
  readonly customerName: string;
  readonly businessName: string;
  readonly businessSlug: string;
  readonly vertical: string;
  readonly timezone: string;
}

export type PublicTokenView = TokenAppointmentView | TokenQueueView;

export function isValidAccessToken(value: unknown): value is string {
  return typeof value === 'string' && ACCESS_TOKEN_PATTERN.test(value);
}

/**
 * Customers may cancel until 60 minutes before `starts_at` (SPEC §17),
 * matching the SQL guard `starts_at < now() + interval '60 minutes'`.
 */
export function canCustomerCancelAppointment(clock: Clock, startsAtIso: string): boolean {
  const startsAtMs = Date.parse(startsAtIso);
  if (!Number.isFinite(startsAtMs)) {
    return false;
  }
  return startsAtMs >= clock.now().getTime() + CANCELLATION_MIN_LEAD_MINUTES * 60_000;
}

/**
 * Attendance can be confirmed only while the appointment is still `programada`
 * and has not started. `confirmada` is handled as an idempotent success.
 */
export function canConfirmAppointmentAttendance(
  clock: Clock,
  status: AppointmentStatus,
  startsAtIso: string,
): boolean {
  if (status !== 'programada') {
    return false;
  }
  const startsAtMs = Date.parse(startsAtIso);
  return Number.isFinite(startsAtMs) && startsAtMs > clock.now().getTime();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isActionErrorCode(value: unknown): value is AppointmentActionErrorCode {
  return (
    typeof value === 'string' &&
    (APPOINTMENT_ACTION_ERROR_CODES as readonly string[]).includes(value)
  );
}

/**
 * Maps `confirm_appointment` / `cancel_appointment` RPC output into a sanitized
 * result. Postgres details never reach the client.
 */
export function mapAppointmentTokenActionResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): AppointmentActionResult {
  if (rpcError) {
    return { ok: false, code: rpcError.code === '22023' ? 'invalid_input' : 'upstream_error' };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    const code = isActionErrorCode(payload.code) ? payload.code : 'upstream_error';
    return { ok: false, code };
  }

  if (payload.status !== 'confirmada' && payload.status !== 'cancelada') {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    status: payload.status,
    alreadyApplied: payload.already_applied === true,
  };
}
