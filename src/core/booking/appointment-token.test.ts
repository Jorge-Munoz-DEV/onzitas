import { describe, expect, it } from 'vitest';
import type { Clock } from '../ports/clock';
import {
  canConfirmAppointmentAttendance,
  canCustomerCancelAppointment,
  isValidAccessToken,
  mapAppointmentTokenActionResponse,
} from './appointment-token';

const TOKEN = 'a'.repeat(32);

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

describe('isValidAccessToken', () => {
  it('accepts lowercase hex tokens between 32 and 128 characters', () => {
    expect(isValidAccessToken(TOKEN)).toBe(true);
    expect(isValidAccessToken('0123456789abcdef'.repeat(4))).toBe(true);
  });

  it('rejects short, uppercase, non-hex and non-string values', () => {
    expect(isValidAccessToken('a'.repeat(31))).toBe(false);
    expect(isValidAccessToken('A'.repeat(32))).toBe(false);
    expect(isValidAccessToken('g'.repeat(32))).toBe(false);
    expect(isValidAccessToken(null)).toBe(false);
    expect(isValidAccessToken(42)).toBe(false);
  });
});

describe('canCustomerCancelAppointment', () => {
  const clock = clockAt('2026-12-13T15:00:00.000Z');

  it('allows cancellation exactly 60 minutes before the start', () => {
    expect(canCustomerCancelAppointment(clock, '2026-12-13T16:00:00.000Z')).toBe(true);
  });

  it('rejects cancellation 59 minutes before the start', () => {
    expect(canCustomerCancelAppointment(clock, '2026-12-13T15:59:00.000Z')).toBe(false);
  });

  it('rejects malformed instants', () => {
    expect(canCustomerCancelAppointment(clock, 'not-a-date')).toBe(false);
  });
});

describe('canConfirmAppointmentAttendance', () => {
  const clock = clockAt('2026-12-13T15:00:00.000Z');
  const future = '2026-12-13T18:00:00.000Z';

  it('allows confirming a scheduled future appointment', () => {
    expect(canConfirmAppointmentAttendance(clock, 'programada', future)).toBe(true);
  });

  it('rejects terminal or in-progress statuses', () => {
    for (const status of ['confirmada', 'en_curso', 'completada', 'cancelada', 'no_asistio'] as const) {
      expect(canConfirmAppointmentAttendance(clock, status, future)).toBe(false);
    }
  });

  it('rejects appointments that already started', () => {
    expect(
      canConfirmAppointmentAttendance(clock, 'programada', '2026-12-13T14:59:00.000Z'),
    ).toBe(false);
  });
});

describe('mapAppointmentTokenActionResponse', () => {
  it('maps a successful confirmation with idempotency flag', () => {
    expect(
      mapAppointmentTokenActionResponse({
        ok: true,
        status: 'confirmada',
        already_applied: true,
      }),
    ).toEqual({ ok: true, status: 'confirmada', alreadyApplied: true });
  });

  it('maps a successful cancellation', () => {
    expect(
      mapAppointmentTokenActionResponse({
        ok: true,
        status: 'cancelada',
        already_applied: false,
      }),
    ).toEqual({ ok: true, status: 'cancelada', alreadyApplied: false });
  });

  it('maps domain rejection codes', () => {
    expect(
      mapAppointmentTokenActionResponse({ ok: false, code: 'cancellation_window_closed' }),
    ).toEqual({ ok: false, code: 'cancellation_window_closed' });
    expect(mapAppointmentTokenActionResponse({ ok: false, code: 'not_found' })).toEqual({
      ok: false,
      code: 'not_found',
    });
  });

  it('replaces unknown codes and payloads with upstream_error', () => {
    expect(mapAppointmentTokenActionResponse({ ok: false, code: 'sqlstate_leak' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapAppointmentTokenActionResponse(null)).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(
      mapAppointmentTokenActionResponse({ ok: true, status: 'en_curso' }),
    ).toEqual({ ok: false, code: 'upstream_error' });
  });

  it('maps Postgres and transport errors without leaking details', () => {
    expect(mapAppointmentTokenActionResponse(null, { code: '22023' })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(mapAppointmentTokenActionResponse(null, { code: 'XX000' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });
});
