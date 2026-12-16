/**
 * Pure public booking domain rules, phone normalization, honeypot detection,
 * slot eligibility against `generateAvailableSlots`, and error mapping (T-018).
 */

import type { Clock } from '../ports/clock';
import {
  generateAvailableSlots,
  type AvailabilityWindow,
  type OccupiedRange,
} from '../schedule/availability';
import {
  buildPredictionQueueEntries,
  type QueueContextEntry,
  type QueueContextHistorySample,
} from '../queue/queue-context';
import {
  projectQueueBusyRanges,
  type PredictionActiveSession,
  type PredictionAppointmentStatus,
} from '../queue/queue-prediction';
import type { WorkingHoursDay } from '../schedule/working-hours';

export const E164_PHONE_PATTERN = /^\+[1-9][0-9]{7,14}$/;
export const DEFAULT_PHONE_COUNTRY_PREFIX = '+57';
export const COLOMBIAN_LOCAL_MOBILE_PATTERN = /^3[0-9]{9}$/;
export const COLOMBIAN_LOCAL_PHONE_PATTERN = /^(?:3[0-9]{9}|60[1-8][0-9]{7})$/;
export const COLOMBIAN_E164_PHONE_PATTERN = /^\+57(?:3[0-9]{9}|60[1-8][0-9]{7})$/;

export const MAX_ACTIVE_FUTURE_APPOINTMENTS_PER_CUSTOMER = 3;
export const MAX_SERVICES_PER_BOOKING = 20;
export const BOOKING_MIN_LEAD_MINUTES = 30;
export const BOOKING_HORIZON_DAYS = 14;
export const BOOKING_SLOT_STEP_MIN = 5;

export const PUBLIC_BOOKING_IP_MAX_ATTEMPTS = 15;
export const PUBLIC_BOOKING_PHONE_MAX_ATTEMPTS = 8;
export const PUBLIC_BOOKING_GATEWAY_MAX_ATTEMPTS = 60;
export const PUBLIC_BOOKING_RATE_WINDOW_SEC = 600;

export const PUBLIC_BOOKING_ERROR_CODES = [
  'request_rejected',
  'invalid_input',
  'data_policy_required',
  'rate_limited',
  'business_not_found',
  'service_not_available',
  'slot_outside_window',
  'slot_unavailable',
  'slot_taken',
  'customer_appointment_limit',
  'unavailable',
  'upstream_error',
] as const;

export type PublicBookingErrorCode = (typeof PUBLIC_BOOKING_ERROR_CODES)[number];

export interface PublicBookingServiceOption {
  readonly uuid: string;
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
  readonly sortOrder: number;
}

export interface PublicBookingScheduleContext {
  readonly businessUuid: string;
  readonly slug: string;
  readonly timeZone: string;
  readonly services: readonly PublicBookingServiceOption[];
  readonly workingHours: readonly WorkingHoursDay[];
  readonly timeOff: readonly OccupiedRange[];
  readonly appointments: readonly (OccupiedRange & {
    readonly status: PredictionAppointmentStatus;
  })[];
  readonly activeSession: PredictionActiveSession | null;
  readonly queueEntries: readonly QueueContextEntry[];
  readonly history: readonly QueueContextHistorySample[];
  readonly lateToleranceMin?: number;
}

export interface PublicBookingConfirmation {
  readonly appointmentUuid: string;
  readonly accessToken: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly totalPriceCop: number;
  readonly totalDurationMin: number;
}

export type PublicBookingResult =
  | ({ readonly ok: true } & PublicBookingConfirmation)
  | {
      readonly ok: false;
      readonly code: PublicBookingErrorCode;
      readonly retryAfterSec?: number;
    };

export type PublicBookingAvailabilityResult =
  | {
      readonly ok: true;
      readonly businessUuid: string;
      readonly slug: string;
      readonly selectedServices: readonly PublicBookingServiceOption[];
      readonly totalPriceCop: number;
      readonly totalDurationMin: number;
      readonly availability: AvailabilityWindow;
    }
  | {
      readonly ok: false;
      readonly code: 'invalid_input' | 'business_not_found' | 'service_not_available' | 'unavailable' | 'upstream_error';
    };

const ALLOWED_PHONE_CHARS_PATTERN = /^[0-9+\s().-]+$/;
const ACCESS_TOKEN_HEX_PATTERN = /^[0-9a-f]{32,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidE164Phone(value: string): boolean {
  return E164_PHONE_PATTERN.test(value);
}

/**
 * Normalizes user-typed phone numbers to strict E.164 (`+573001234567`).
 * Accepts international numbers starting with `+` or 10-digit Colombian mobiles (`3XXXXXXXXX`)
 * using the default `+57` prefix (SPEC §8.3). Returns `null` when malformed.
 */
export function normalizePhoneToE164(
  rawPhone: string,
  defaultCountryPrefix: string = DEFAULT_PHONE_COUNTRY_PREFIX,
): string | null {
  if (typeof rawPhone !== 'string') {
    return null;
  }
  const trimmed = rawPhone.trim();
  if (trimmed.length === 0 || !ALLOWED_PHONE_CHARS_PATTERN.test(trimmed)) {
    return null;
  }

  const compact = trimmed.replace(/[\s().-]/g, '');
  if (compact.indexOf('+') > 0) {
    return null;
  }

  if (compact.startsWith('+')) {
    if (compact.startsWith(DEFAULT_PHONE_COUNTRY_PREFIX)) {
      return COLOMBIAN_E164_PHONE_PATTERN.test(compact) ? compact : null;
    }
    return isValidE164Phone(compact) ? compact : null;
  }

  if (defaultCountryPrefix === DEFAULT_PHONE_COUNTRY_PREFIX) {
    return COLOMBIAN_LOCAL_PHONE_PATTERN.test(compact)
      ? `${defaultCountryPrefix}${compact}`
      : null;
  }

  if (/^[1-9][0-9]{6,13}$/.test(compact) && /^\+[1-9][0-9]{0,3}$/.test(defaultCountryPrefix)) {
    const candidate = `${defaultCountryPrefix}${compact}`;
    return isValidE164Phone(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Any non-empty value in the hidden honeypot input triggers silent generic rejection.
 */
export function isHoneypotTriggered(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Pure schedule & availability calculator built directly on `generateAvailableSlots` (T-017)
 * and the shared queue prediction engine (`projectQueueBusyRanges`).
 */
export function computePublicBookingAvailability(
  clock: Clock,
  context: PublicBookingScheduleContext,
  selectedServiceUuids: readonly string[],
): PublicBookingAvailabilityResult {
  if (
    !Array.isArray(selectedServiceUuids) ||
    selectedServiceUuids.length === 0 ||
    selectedServiceUuids.length > MAX_SERVICES_PER_BOOKING
  ) {
    return { ok: false, code: 'invalid_input' };
  }

  const normalizedIds = selectedServiceUuids.map((id) => id.trim().toLowerCase());
  if (
    normalizedIds.some((id) => !UUID_PATTERN.test(id)) ||
    new Set(normalizedIds).size !== normalizedIds.length
  ) {
    return { ok: false, code: 'invalid_input' };
  }

  const servicesByUuid = new Map(
    context.services.map((service) => [service.uuid.toLowerCase(), service]),
  );
  const selectedServices: PublicBookingServiceOption[] = [];
  let totalPriceCop = 0;
  let totalDurationMin = 0;

  for (const uuid of normalizedIds) {
    const found = servicesByUuid.get(uuid);
    if (!found) {
      return { ok: false, code: 'service_not_available' };
    }
    selectedServices.push(found);
    totalPriceCop += found.priceCop;
    totalDurationMin += found.durationMin;
  }

  const queueBlocks = projectQueueBusyRanges(clock, {
    timeZone: context.timeZone,
    workingHours: context.workingHours,
    timeOff: context.timeOff,
    appointments: context.appointments,
    activeSession: context.activeSession,
    queueEntries: buildPredictionQueueEntries(context.queueEntries, context.history),
    ...(context.lateToleranceMin !== undefined
      ? { lateToleranceMin: context.lateToleranceMin }
      : {}),
  });

  const availability = generateAvailableSlots(
    clock,
    {
      timeZone: context.timeZone,
      services: selectedServices.map((service) => ({ durationMin: service.durationMin })),
      workingHours: context.workingHours,
      timeOff: context.timeOff,
      appointments: context.appointments.map((appointment) => ({
        startsAt: appointment.startsAt,
        endsAt: appointment.endsAt,
      })),
      queueBlocks,
    },
    {
      minLeadMinutes: BOOKING_MIN_LEAD_MINUTES,
      horizonDays: BOOKING_HORIZON_DAYS,
      slotStepMin: BOOKING_SLOT_STEP_MIN,
    },
  );

  return {
    ok: true,
    businessUuid: context.businessUuid,
    slug: context.slug,
    selectedServices,
    totalPriceCop,
    totalDurationMin,
    availability,
  };
}

/**
 * Checks whether a target UTC start instant matches an available slot in `AvailabilityWindow`.
 */
export function isSlotInAvailabilityWindow(
  window: AvailabilityWindow,
  startsAtIso: string,
): boolean {
  const targetMs = Date.parse(startsAtIso);
  if (!Number.isFinite(targetMs)) {
    return false;
  }
  return window.days.some((day) =>
    day.slots.some((slot) => Date.parse(slot.startsAt) === targetMs),
  );
}

function isKnownErrorCode(value: unknown): value is PublicBookingErrorCode {
  return (
    typeof value === 'string' &&
    (PUBLIC_BOOKING_ERROR_CODES as readonly string[]).includes(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Maps raw RPC output or Postgres errors (including SQLSTATE `23P01` exclusion violations)
 * into a sanitized domain `PublicBookingResult` that never leaks sequential IDs, SQL text, or PII.
 */
export function mapPublicBookingRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): PublicBookingResult {
  if (rpcError) {
    if (rpcError.code === '23P01') {
      return { ok: false, code: 'slot_taken' };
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
    const code: PublicBookingErrorCode = isKnownErrorCode(payload.code)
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

  const appointmentUuid = payload.appointment_uuid;
  const accessToken = payload.access_token;
  const startsAt = payload.starts_at;
  const endsAt = payload.ends_at;
  const totalPriceCop = payload.total_price_cop;
  const totalDurationMin = payload.total_duration_min;

  if (
    typeof appointmentUuid !== 'string' ||
    !UUID_PATTERN.test(appointmentUuid) ||
    typeof accessToken !== 'string' ||
    !ACCESS_TOKEN_HEX_PATTERN.test(accessToken) ||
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
    accessToken,
    startsAt: new Date(Date.parse(startsAt)).toISOString(),
    endsAt: new Date(Date.parse(endsAt)).toISOString(),
    totalPriceCop,
    totalDurationMin,
  };
}

export function httpStatusForPublicBookingError(code: PublicBookingErrorCode): number {
  switch (code) {
    case 'request_rejected':
    case 'invalid_input':
    case 'data_policy_required':
      return 400;
    case 'business_not_found':
      return 404;
    case 'slot_taken':
    case 'slot_unavailable':
    case 'customer_appointment_limit':
      return 409;
    case 'service_not_available':
    case 'slot_outside_window':
      return 422;
    case 'rate_limited':
      return 429;
    case 'unavailable':
      return 503;
    case 'upstream_error':
      return 500;
  }
}
