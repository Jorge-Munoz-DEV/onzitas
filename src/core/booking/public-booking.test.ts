import { describe, expect, it } from 'vitest';
import {
  computePublicBookingAvailability,
  httpStatusForPublicBookingError,
  isHoneypotTriggered,
  isSlotInAvailabilityWindow,
  mapPublicBookingRpcResponse,
  normalizePhoneToE164,
  type Clock,
  type PublicBookingScheduleContext,
} from '@/core';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

function sampleContext(): PublicBookingScheduleContext {
  return {
    businessUuid: '11111111-1111-4111-8111-111111111111',
    slug: 'estudio-central',
    timeZone: 'America/Bogota',
    services: [
      {
        uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: 'Servicio Base',
        priceCop: 25000,
        durationMin: 30,
        sortOrder: 0,
      },
      {
        uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        name: 'Servicio Plus',
        priceCop: 15000,
        durationMin: 15,
        sortOrder: 1,
      },
    ],
    workingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek,
      isWorking: dayOfWeek !== 0,
      startTime: '09:00',
      endTime: '12:00',
      breakStart: null,
      breakEnd: null,
    })),
    timeOff: [],
    appointments: [
      {
        startsAt: '2026-12-14T15:00:00.000Z', // 10:00 - 10:30 local
        endsAt: '2026-12-14T15:30:00.000Z',
        status: 'programada',
      },
    ],
    activeSession: null,
    queueEntries: [],
    history: [],
  };
}

describe('public booking pure domain rules (T-018)', () => {
  it('normalizes Colombian and international phones to strict E.164', () => {
    expect(normalizePhoneToE164('+57 300 123 4567')).toBe('+573001234567');
    expect(normalizePhoneToE164('300-123-4567')).toBe('+573001234567');
    expect(normalizePhoneToE164('(315) 987.6543')).toBe('+573159876543');
    expect(normalizePhoneToE164('+1 415 555 2671')).toBe('+14155552671');

    expect(normalizePhoneToE164('')).toBeNull();
    expect(normalizePhoneToE164('300123abc')).toBeNull();
    expect(normalizePhoneToE164('+0123456789')).toBeNull();
    expect(normalizePhoneToE164('57+3001234567')).toBeNull();
    expect(normalizePhoneToE164('12345')).toBeNull();
    expect(normalizePhoneToE164('300123456')).toBeNull(); // 9-digit typo
    expect(normalizePhoneToE164('30012345678')).toBeNull(); // 11-digit typo
    expect(normalizePhoneToE164('573001234567')).toBeNull(); // missing + would double +57
    expect(normalizePhoneToE164('+57 573001234567')).toBeNull(); // duplicated +57 prefix
    expect(normalizePhoneToE164('601 234 5678')).toBe('+576012345678'); // valid 10-digit Colombian fixed line
  });

  it('flags any non-empty honeypot value', () => {
    expect(isHoneypotTriggered(undefined)).toBe(false);
    expect(isHoneypotTriggered(null)).toBe(false);
    expect(isHoneypotTriggered('')).toBe(false);
    expect(isHoneypotTriggered(' ')).toBe(true);
    expect(isHoneypotTriggered('https://bot.invalid')).toBe(true);
  });

  it('computes multi-service availability and checks slot membership', () => {
    const clock = clockAt('2026-12-14T14:00:00.000Z'); // 09:00 local Monday
    const context = sampleContext();

    const result = computePublicBookingAvailability(clock, context, [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.totalPriceCop).toBe(40000);
    expect(result.totalDurationMin).toBe(45);
    // 09:30 local (14:30 UTC) would end at 10:15 local and collide with 10:00-10:30 appointment
    expect(isSlotInAvailabilityWindow(result.availability, '2026-12-14T14:30:00.000Z')).toBe(false);
    // 10:30 local (15:30 UTC) starts right after the existing appointment ends
    expect(isSlotInAvailabilityWindow(result.availability, '2026-12-14T15:30:00.000Z')).toBe(true);
  });

  it('rejects duplicate or unknown service UUIDs when computing availability', () => {
    const clock = clockAt('2026-12-14T14:00:00.000Z');
    const context = sampleContext();

    expect(
      computePublicBookingAvailability(clock, context, [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ]),
    ).toEqual({ ok: false, code: 'invalid_input' });

    expect(
      computePublicBookingAvailability(clock, context, [
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ]),
    ).toEqual({ ok: false, code: 'service_not_available' });
  });

  it('maps RPC payloads and SQLSTATE 23P01 cleanly without leaking database details', () => {
    expect(
      mapPublicBookingRpcResponse(null, {
        code: '23P01',
        message: 'conflicting key value violates exclusion constraint "appointments_excl"',
      }),
    ).toEqual({ ok: false, code: 'slot_taken' });

    expect(
      mapPublicBookingRpcResponse(null, {
        code: 'XX000',
        message: 'internal postgres detail with +573001234567',
      }),
    ).toEqual({ ok: false, code: 'upstream_error' });

    expect(
      mapPublicBookingRpcResponse({
        ok: false,
        code: 'rate_limited',
        retry_after_sec: 420,
      }),
    ).toEqual({ ok: false, code: 'rate_limited', retryAfterSec: 420 });

    expect(
      mapPublicBookingRpcResponse({
        ok: true,
        appointment_uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        access_token: '0123456789abcdef0123456789abcdef',
        starts_at: '2026-12-14T15:30:00+00:00',
        ends_at: '2026-12-14T16:00:00+00:00',
        total_price_cop: 25000,
        total_duration_min: 30,
      }),
    ).toEqual({
      ok: true,
      appointmentUuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      accessToken: '0123456789abcdef0123456789abcdef',
      startsAt: '2026-12-14T15:30:00.000Z',
      endsAt: '2026-12-14T16:00:00.000Z',
      totalPriceCop: 25000,
      totalDurationMin: 30,
    });

    expect(httpStatusForPublicBookingError('slot_taken')).toBe(409);
    expect(httpStatusForPublicBookingError('customer_appointment_limit')).toBe(409);
    expect(httpStatusForPublicBookingError('rate_limited')).toBe(429);
    expect(httpStatusForPublicBookingError('slot_outside_window')).toBe(422);
    expect(httpStatusForPublicBookingError('business_not_found')).toBe(404);
    expect(httpStatusForPublicBookingError('request_rejected')).toBe(400);
  });
});
