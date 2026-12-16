import { describe, expect, it } from 'vitest';
import type { Clock } from '../ports/clock';
import {
  mapFinishSessionRpcResponse,
  mapStartSessionRpcResponse,
  selectNextTurnForToday,
} from './session-lifecycle';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

const UUID = '11111111-2222-4333-8444-555555555555';

describe('session lifecycle RPC mappers (T-028)', () => {
  it('maps start session success and error responses cleanly', () => {
    expect(
      mapStartSessionRpcResponse({
        ok: true,
        session_uuid: UUID,
        started_at: '2026-12-16T15:00:00+00:00',
        target_duration_min: 45,
      }),
    ).toEqual({
      ok: true,
      sessionUuid: UUID,
      startedAt: '2026-12-16T15:00:00.000Z',
      targetDurationMin: 45,
    });

    expect(mapStartSessionRpcResponse({ ok: false, code: 'session_already_active' })).toEqual({
      ok: false,
      code: 'session_already_active',
    });
    expect(mapStartSessionRpcResponse(null, { code: '23505', message: 'idx_sessions' })).toEqual({
      ok: false,
      code: 'session_already_active',
    });
    expect(mapStartSessionRpcResponse(null, { code: '28000', message: 'auth' })).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(
      mapStartSessionRpcResponse({
        ok: true,
        session_uuid: 'bad',
        started_at: '2026-12-16T15:00:00Z',
        target_duration_min: 45,
      }),
    ).toEqual({ ok: false, code: 'upstream_error' });
  });

  it('maps finish session success and error responses cleanly', () => {
    const receiptUuid = '22222222-3333-4444-8555-666666666666';
    expect(
      mapFinishSessionRpcResponse({
        ok: true,
        session_uuid: UUID,
        receipt_uuid: receiptUuid,
        subtotal_cop: 45000,
        ended_at: '2026-12-16T15:42:10+00:00',
        duration_sec: 2530,
        arrival_delay_sec: 120,
      }),
    ).toEqual({
      ok: true,
      sessionUuid: UUID,
      receiptUuid,
      subtotalCop: 45000,
      endedAt: '2026-12-16T15:42:10.000Z',
      durationSec: 2530,
      arrivalDelaySec: 120,
    });

    expect(
      mapFinishSessionRpcResponse({
        ok: true,
        session_uuid: UUID,
        receipt_uuid: receiptUuid,
        subtotal_cop: 0,
        ended_at: '2026-12-16T15:42:10Z',
        duration_sec: 300,
        arrival_delay_sec: null,
      }),
    ).toMatchObject({ ok: true, receiptUuid, subtotalCop: 0, arrivalDelaySec: null });

    expect(
      mapFinishSessionRpcResponse({
        ok: true,
        session_uuid: UUID,
        receipt_uuid: 'bad',
        subtotal_cop: 1000,
        ended_at: '2026-12-16T15:42:10Z',
        duration_sec: 300,
        arrival_delay_sec: null,
      }),
    ).toEqual({ ok: false, code: 'upstream_error' });

    expect(mapFinishSessionRpcResponse({ ok: false, code: 'session_already_ended' })).toEqual({
      ok: false,
      code: 'session_already_ended',
    });
    expect(mapFinishSessionRpcResponse(null, { code: 'XX000', message: 'boom' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });
});

describe('selectNextTurnForToday (T-028)', () => {
  const clock = clockAt('2026-12-16T15:00:00.000Z');

  it('prioritizes called queue turn over immediate appointment and waiting turns', () => {
    const selected = selectNextTurnForToday(clock, {
      appointments: [
        {
          uuid: 'aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaa1',
          startsAt: '2026-12-16T15:10:00.000Z',
          endsAt: '2026-12-16T15:40:00.000Z',
          status: 'confirmada',
          customerName: 'Cita Próxima',
          serviceNames: ['Corte'],
        },
      ],
      queueEntries: [
        {
          uuid: 'bbbbbbbb-0001-4bbb-8bbb-bbbbbbbbbbb1',
          position: 2,
          status: 'llamado',
          customerName: 'Llamado',
          serviceNames: ['Barba'],
          estimatedStartAt: null,
        },
      ],
    });

    expect(selected).toMatchObject({
      sourceType: 'queue_entry',
      customerName: 'Llamado',
      status: 'llamado',
    });
  });

  it('prioritizes immediate appointment (<= 30 min) over waiting queue turns, and waiting queue over later appointments', () => {
    const immediateAppt = selectNextTurnForToday(clock, {
      appointments: [
        {
          uuid: 'aaaaaaaa-0001-4aaa-8aaa-aaaaaaaaaaa1',
          startsAt: '2026-12-16T15:25:00.000Z',
          endsAt: '2026-12-16T15:55:00.000Z',
          status: 'programada',
          customerName: 'Cita 15:25',
          serviceNames: ['Corte'],
        },
      ],
      queueEntries: [
        {
          uuid: 'bbbbbbbb-0001-4bbb-8bbb-bbbbbbbbbbb1',
          position: 1,
          status: 'esperando',
          customerName: 'Fila 1',
          serviceNames: ['Corte'],
          estimatedStartAt: null,
        },
      ],
    });
    expect(immediateAppt).toMatchObject({ sourceType: 'appointment', customerName: 'Cita 15:25' });

    const waitingBeforeLaterAppt = selectNextTurnForToday(clock, {
      appointments: [
        {
          uuid: 'aaaaaaaa-0002-4aaa-8aaa-aaaaaaaaaaa2',
          startsAt: '2026-12-16T16:00:00.000Z',
          endsAt: '2026-12-16T16:30:00.000Z',
          status: 'confirmada',
          customerName: 'Cita 16:00',
          serviceNames: ['Corte'],
        },
      ],
      queueEntries: [
        {
          uuid: 'bbbbbbbb-0001-4bbb-8bbb-bbbbbbbbbbb1',
          position: 1,
          status: 'esperando',
          customerName: 'Fila 1',
          serviceNames: ['Corte'],
          estimatedStartAt: null,
        },
      ],
    });
    expect(waitingBeforeLaterAppt).toMatchObject({
      sourceType: 'queue_entry',
      customerName: 'Fila 1',
    });

    const laterApptOnly = selectNextTurnForToday(clock, {
      appointments: [
        {
          uuid: 'aaaaaaaa-0002-4aaa-8aaa-aaaaaaaaaaa2',
          startsAt: '2026-12-16T16:00:00.000Z',
          endsAt: '2026-12-16T16:30:00.000Z',
          status: 'confirmada',
          customerName: 'Cita 16:00',
          serviceNames: ['Corte'],
        },
      ],
      queueEntries: [],
    });
    expect(laterApptOnly).toMatchObject({ sourceType: 'appointment', customerName: 'Cita 16:00' });

    expect(selectNextTurnForToday(clock, { appointments: [], queueEntries: [] })).toBeNull();
  });
});
