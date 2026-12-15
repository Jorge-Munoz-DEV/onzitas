import { describe, expect, it } from 'vitest';
import { APPOINTMENT_STATUSES, type AppointmentStatus } from '../booking/appointment-token';
import type { Clock } from '../ports/clock';
import {
  ALLOWED_APPOINTMENT_TRANSITIONS,
  canMarkAppointmentNoShow,
  canPanelTransitionAppointmentStatus,
  canTransitionAppointmentStatus,
  getAgendaAppointmentActions,
  getAllowedNextAppointmentStatuses,
  isAppointmentStatus,
  isPanelTargetAppointmentStatus,
  isReschedulableAppointmentStatus,
  isTerminalAppointmentStatus,
  mapPanelAppointmentStatusRpcResponse,
  mapRescheduleAppointmentRpcResponse,
  TERMINAL_APPOINTMENT_STATUSES,
  validateAppointmentStatusTransition,
} from './appointment-status';

describe('appointment-status pure state machine (T-021)', () => {
  it('validates the exhaustive 6x6 transition matrix and rejects every invalid transition', () => {
    const expectedAllowedPairs = new Set<string>([
      'programada->confirmada',
      'programada->en_curso',
      'programada->cancelada',
      'programada->no_asistio',
      'confirmada->en_curso',
      'confirmada->cancelada',
      'confirmada->no_asistio',
      'en_curso->completada',
    ]);

    for (const from of APPOINTMENT_STATUSES) {
      for (const to of APPOINTMENT_STATUSES) {
        const key = `${from}->${to}`;
        const expected = expectedAllowedPairs.has(key);
        expect(canTransitionAppointmentStatus(from, to), key).toBe(expected);

        const validation = validateAppointmentStatusTransition(from, to);
        expect(validation.ok, key).toBe(expected);

        if (!validation.ok) {
          if (from === to) {
            expect(validation.reason).toBe('same_status');
          } else if (isTerminalAppointmentStatus(from)) {
            expect(validation.reason).toBe('terminal_status');
          } else {
            expect(validation.reason).toBe('invalid_transition');
          }
        }
      }
    }
  });

  it('exposes exact outgoing edges per state and marks terminal states immutable', () => {
    expect(getAllowedNextAppointmentStatuses('programada')).toEqual([
      'confirmada',
      'en_curso',
      'cancelada',
      'no_asistio',
    ]);
    expect(getAllowedNextAppointmentStatuses('confirmada')).toEqual([
      'en_curso',
      'cancelada',
      'no_asistio',
    ]);
    expect(getAllowedNextAppointmentStatuses('en_curso')).toEqual(['completada']);

    for (const terminal of TERMINAL_APPOINTMENT_STATUSES) {
      expect(isTerminalAppointmentStatus(terminal)).toBe(true);
      expect(ALLOWED_APPOINTMENT_TRANSITIONS[terminal]).toEqual([]);
      expect(getAllowedNextAppointmentStatuses(terminal)).toEqual([]);
    }

    expect(isTerminalAppointmentStatus('programada')).toBe(false);
    expect(isTerminalAppointmentStatus('confirmada')).toBe(false);
    expect(isTerminalAppointmentStatus('en_curso')).toBe(false);
  });

  it('restricts direct Agenda panel transitions and rescheduling to valid states', () => {
    // Panel can transition directly only to confirmada, cancelada, or no_asistio
    // (en_curso and completada require atomic session lifecycle operations).
    expect(canPanelTransitionAppointmentStatus('programada', 'confirmada')).toBe(true);
    expect(canPanelTransitionAppointmentStatus('programada', 'cancelada')).toBe(true);
    expect(canPanelTransitionAppointmentStatus('programada', 'no_asistio')).toBe(true);
    expect(canPanelTransitionAppointmentStatus('programada', 'en_curso')).toBe(false);
    expect(canPanelTransitionAppointmentStatus('programada', 'completada')).toBe(false);

    expect(canPanelTransitionAppointmentStatus('confirmada', 'confirmada')).toBe(false);
    expect(canPanelTransitionAppointmentStatus('confirmada', 'cancelada')).toBe(true);
    expect(canPanelTransitionAppointmentStatus('confirmada', 'no_asistio')).toBe(true);
    expect(canPanelTransitionAppointmentStatus('confirmada', 'en_curso')).toBe(false);

    for (const locked of ['en_curso', 'completada', 'cancelada', 'no_asistio'] as const) {
      for (const target of APPOINTMENT_STATUSES) {
        expect(canPanelTransitionAppointmentStatus(locked, target)).toBe(false);
      }
    }

    const expectedActions: Record<
      AppointmentStatus,
      ReturnType<typeof getAgendaAppointmentActions>
    > = {
      programada: {
        canConfirm: true,
        canReschedule: true,
        canCancel: true,
        canMarkNoShow: true,
      },
      confirmada: {
        canConfirm: false,
        canReschedule: true,
        canCancel: true,
        canMarkNoShow: true,
      },
      en_curso: {
        canConfirm: false,
        canReschedule: false,
        canCancel: false,
        canMarkNoShow: false,
      },
      completada: {
        canConfirm: false,
        canReschedule: false,
        canCancel: false,
        canMarkNoShow: false,
      },
      cancelada: {
        canConfirm: false,
        canReschedule: false,
        canCancel: false,
        canMarkNoShow: false,
      },
      no_asistio: {
        canConfirm: false,
        canReschedule: false,
        canCancel: false,
        canMarkNoShow: false,
      },
    };

    for (const status of APPOINTMENT_STATUSES) {
      expect(getAgendaAppointmentActions(status)).toEqual(expectedActions[status]);
      expect(isReschedulableAppointmentStatus(status)).toBe(
        status === 'programada' || status === 'confirmada',
      );
    }

    const fixedClock: Clock = { now: () => new Date('2026-12-14T15:00:00.000Z') };
    // Future appointment (16:00Z > 15:00Z) cannot be marked no_asistio yet
    expect(canMarkAppointmentNoShow(fixedClock, 'programada', '2026-12-14T16:00:00.000Z')).toBe(
      false,
    );
    expect(
      getAgendaAppointmentActions('programada', {
        clock: fixedClock,
        startsAt: '2026-12-14T16:00:00.000Z',
      }).canMarkNoShow,
    ).toBe(false);
    // Once startsAt <= clock.now() (15:00Z <= 15:00Z), no_asistio is enabled
    expect(canMarkAppointmentNoShow(fixedClock, 'confirmada', '2026-12-14T15:00:00.000Z')).toBe(
      true,
    );
    expect(
      getAgendaAppointmentActions('confirmada', {
        clock: fixedClock,
        startsAt: '2026-12-14T14:30:00.000Z',
      }).canMarkNoShow,
    ).toBe(true);
    expect(canMarkAppointmentNoShow(fixedClock, 'cancelada', '2026-12-14T14:30:00.000Z')).toBe(
      false,
    );
  });

  it('guards runtime status literals cleanly', () => {
    expect(isAppointmentStatus('programada')).toBe(true);
    expect(isAppointmentStatus('no_asistio')).toBe(true);
    expect(isAppointmentStatus('pendiente')).toBe(false);
    expect(isAppointmentStatus(null)).toBe(false);

    expect(isPanelTargetAppointmentStatus('confirmada')).toBe(true);
    expect(isPanelTargetAppointmentStatus('cancelada')).toBe(true);
    expect(isPanelTargetAppointmentStatus('no_asistio')).toBe(true);
    expect(isPanelTargetAppointmentStatus('en_curso')).toBe(false);
    expect(isPanelTargetAppointmentStatus('completada')).toBe(false);
  });

  it('maps status transition RPC responses and Postgres errors without leaking internals', () => {
    expect(
      mapPanelAppointmentStatusRpcResponse(null, { code: '23514', message: 'check failed' }),
    ).toEqual({
      ok: false,
      code: 'invalid_transition',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse(null, { code: '28000', message: 'auth' }),
    ).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse(null, { code: '42501', message: 'forbidden' }),
    ).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse({ ok: false, code: 'invalid_transition' }),
    ).toEqual({
      ok: false,
      code: 'invalid_transition',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse({ ok: false, code: 'no_show_before_start' }),
    ).toEqual({
      ok: false,
      code: 'no_show_before_start',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse({ ok: false, code: 'unexpected_internal_code' }),
    ).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse({
        ok: true,
        appointment_uuid: '12345678-1234-4123-8123-1234567890ab',
        previous_status: 'programada',
        status: 'en_curso',
      }),
    ).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(
      mapPanelAppointmentStatusRpcResponse({
        ok: true,
        appointment_uuid: '12345678-1234-4123-8123-1234567890ab',
        previous_status: 'programada',
        status: 'cancelada',
      }),
    ).toEqual({
      ok: true,
      appointmentUuid: '12345678-1234-4123-8123-1234567890ab',
      previousStatus: 'programada',
      status: 'cancelada',
    });
  });

  it('maps reschedule RPC responses and exclusion conflicts cleanly', () => {
    expect(
      mapRescheduleAppointmentRpcResponse(null, { code: '23P01', message: 'exclusion' }),
    ).toEqual({
      ok: false,
      code: 'slot_taken',
    });
    expect(
      mapRescheduleAppointmentRpcResponse(null, { code: '22023', message: 'invalid param' }),
    ).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(
      mapRescheduleAppointmentRpcResponse({ ok: false, code: 'time_off_conflict' }),
    ).toEqual({
      ok: false,
      code: 'time_off_conflict',
    });
    expect(
      mapRescheduleAppointmentRpcResponse({
        ok: true,
        appointment_uuid: '12345678-1234-4123-8123-1234567890ab',
        status: 'confirmada',
        starts_at: '2026-12-14T16:00:00+00:00',
        ends_at: '2026-12-14T16:40:00+00:00',
      }),
    ).toEqual({
      ok: true,
      appointmentUuid: '12345678-1234-4123-8123-1234567890ab',
      status: 'confirmada',
      startsAt: '2026-12-14T16:00:00.000Z',
      endsAt: '2026-12-14T16:40:00.000Z',
    });
    expect(
      mapRescheduleAppointmentRpcResponse({
        ok: true,
        appointment_uuid: '12345678-1234-4123-8123-1234567890ab',
        status: 'confirmada',
        starts_at: '2026-12-14T16:40:00+00:00',
        ends_at: '2026-12-14T16:00:00+00:00',
      }),
    ).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });
});
