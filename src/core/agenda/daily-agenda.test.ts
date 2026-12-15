import { describe, expect, it } from 'vitest';
import type { Clock } from '../ports/clock';
import type { WorkingHoursDay } from '../schedule/working-hours';
import {
  buildDailyAgendaTimeline,
  computeManualAppointmentEndLabel,
  getZonedDayUtcBounds,
  isValidCalendarDate,
  mapManualBookingRpcResponse,
  resolveSelectedAgendaDate,
  shiftCalendarDate,
  type AgendaAppointmentRecord,
} from './daily-agenda';

const BOGOTA_TZ = 'America/Bogota';

function fixedClock(isoInstant: string): Clock {
  return {
    now: () => new Date(isoInstant),
  };
}

function buildStandardWeek(): WorkingHoursDay[] {
  return [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: '12:00',
    breakEnd: '13:00',
  }));
}

function makeAppointment(overrides: Partial<AgendaAppointmentRecord>): AgendaAppointmentRecord {
  return {
    uuid: '11111111-1111-4111-8111-111111111111',
    customerName: 'Santiago Mejía',
    customerPhone: '+573001112233',
    startsAt: '2026-12-14T15:00:00.000Z', // 10:00 America/Bogota
    endsAt: '2026-12-14T15:40:00.000Z', // 10:40 America/Bogota
    totalPriceCop: 25000,
    totalDurationMin: 40,
    status: 'programada',
    origin: 'public_web',
    services: [{ name: 'Servicio clásico', priceCop: 25000, durationMin: 40 }],
    ...overrides,
  };
}

describe('daily-agenda pure domain (T-020)', () => {
  it('validates and shifts calendar dates and resolves fallback today date safely', () => {
    expect(isValidCalendarDate('2026-12-14')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidCalendarDate('14-12-2026')).toBe(false);

    expect(shiftCalendarDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftCalendarDate('2026-12-14', -1)).toBe('2026-12-13');
    expect(shiftCalendarDate('bad', 1)).toBeNull();

    expect(resolveSelectedAgendaDate('2026-12-20', '2026-12-13')).toBe('2026-12-20');
    expect(resolveSelectedAgendaDate('invalid', '2026-12-13')).toBe('2026-12-13');
    expect(resolveSelectedAgendaDate(null, '2026-12-13')).toBe('2026-12-13');
  });

  it('computes exact UTC bounds for a local day in America/Bogota across UTC midnight', () => {
    const bounds = getZonedDayUtcBounds('2026-12-14', BOGOTA_TZ);
    expect(bounds).toEqual({
      startsAt: '2026-12-14T05:00:00.000Z',
      endsAt: '2026-12-15T05:00:00.000Z',
    });
  });

  it('keeps late-evening America/Bogota appointments (next UTC day) on the right local day', () => {
    // 2026-12-14 20:30-21:15 in Bogotá is 2026-12-15T01:30Z..02:15Z in UTC.
    const clock = fixedClock('2026-12-14T13:00:00.000Z'); // 08:00 Bogotá
    const lateWeek = buildStandardWeek().map((day) =>
      day.dayOfWeek === 1 ? { ...day, endTime: '22:00' } : day,
    );
    const lateAppointment = makeAppointment({
      uuid: '22222222-2222-4222-8222-222222222222',
      customerName: 'Cliente Nocturno',
      startsAt: '2026-12-15T01:30:00.000Z',
      endsAt: '2026-12-15T02:15:00.000Z',
      totalDurationMin: 45,
      origin: 'manual',
    });

    const mondayTimeline = buildDailyAgendaTimeline(clock, {
      date: '2026-12-14',
      timeZone: BOGOTA_TZ,
      workingHours: lateWeek,
      appointments: [lateAppointment],
      timeOff: [],
      minServiceDurationMin: 40,
    });

    const appointmentBlocks = mondayTimeline.blocks.filter((b) => b.kind === 'appointment');
    expect(appointmentBlocks).toHaveLength(1);
    expect(appointmentBlocks[0]).toMatchObject({
      kind: 'appointment',
      startTimeLabel: '20:30',
      endTimeLabel: '21:15',
    });

    // Must NOT appear on Tuesday 2026-12-15 in Bogotá.
    const tuesdayTimeline = buildDailyAgendaTimeline(clock, {
      date: '2026-12-15',
      timeZone: BOGOTA_TZ,
      workingHours: lateWeek,
      appointments: [lateAppointment],
      timeOff: [],
      minServiceDurationMin: 40,
    });
    expect(tuesdayTimeline.blocks.filter((b) => b.kind === 'appointment')).toHaveLength(0);
  });

  it('merges web and manual appointments, break, time_off, and actionable free slots in chronological order', () => {
    const clock = fixedClock('2026-12-13T17:00:00.000Z'); // Sunday 12:00 Bogotá
    const timeline = buildDailyAgendaTimeline(clock, {
      date: '2026-12-14', // Monday 09:00-19:00, break 12:00-13:00
      timeZone: BOGOTA_TZ,
      workingHours: buildStandardWeek(),
      appointments: [
        makeAppointment({
          uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          customerName: 'Reserva Web',
          startsAt: '2026-12-14T15:00:00.000Z', // 10:00
          endsAt: '2026-12-14T15:40:00.000Z', // 10:40
          origin: 'public_web',
        }),
        makeAppointment({
          uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          customerName: 'Cita Manual',
          startsAt: '2026-12-14T18:00:00.000Z', // 13:00
          endsAt: '2026-12-14T18:55:00.000Z', // 13:55
          totalDurationMin: 55,
          origin: 'manual',
          status: 'confirmada',
        }),
      ],
      timeOff: [
        {
          uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          startsAt: '2026-12-14T22:00:00.000Z', // 17:00
          endsAt: '2026-12-15T00:00:00.000Z', // 19:00
          reason: 'Diligencia personal',
        },
      ],
      minServiceDurationMin: 40,
    });

    expect(timeline.isWorkingDay).toBe(true);
    expect(timeline.workingHoursLabel).toBe('09:00–19:00');
    expect(
      timeline.blocks.map((block) => `${block.kind}:${block.startTimeLabel}-${block.endTimeLabel}`),
    ).toEqual([
      'free_slot:09:00-10:00',
      'appointment:10:00-10:40',
      'free_slot:10:40-12:00',
      'break:12:00-13:00',
      'appointment:13:00-13:55',
      'free_slot:13:55-17:00',
      'time_off:17:00-19:00',
    ]);

    const secondFree = timeline.blocks[2];
    expect(secondFree?.kind).toBe('free_slot');
    if (secondFree?.kind === 'free_slot') {
      // Back-to-back 10:40 plus 11:00 both fit a 40-min service before 12:00; 11:30 (30 min left) does not.
      expect(secondFree.candidateStarts.map((item) => item.timeLabel)).toEqual(['10:40', '11:00']);
    }
  });

  it('trims elapsed morning free slots on today and aligns the next candidate to 5-minute grid', () => {
    // Monday 2026-12-14 at 10:07:20 Bogotá (15:07:20Z)
    const clock = fixedClock('2026-12-14T15:07:20.000Z');
    const timeline = buildDailyAgendaTimeline(clock, {
      date: '2026-12-14',
      timeZone: BOGOTA_TZ,
      workingHours: buildStandardWeek(),
      appointments: [
        makeAppointment({
          startsAt: '2026-12-14T14:00:00.000Z', // 09:00
          endsAt: '2026-12-14T14:40:00.000Z', // 09:40 (already in the past, still displayed!)
          status: 'completada',
        }),
      ],
      timeOff: [],
      minServiceDurationMin: 40,
    });

    expect(timeline.blocks[0]).toMatchObject({
      kind: 'appointment',
      startTimeLabel: '09:00',
      endTimeLabel: '09:40',
    });
    expect(timeline.blocks[1]).toMatchObject({
      kind: 'free_slot',
      startTimeLabel: '10:10',
      endTimeLabel: '12:00',
    });
    if (timeline.blocks[1]?.kind === 'free_slot') {
      expect(timeline.blocks[1].candidateStarts[0]?.timeLabel).toBe('10:10');
    }
  });

  it('releases cancelled and no-show appointments from blocking free slots while preserving inactiveAppointments', () => {
    const clock = fixedClock('2026-12-13T17:00:00.000Z');
    const timeline = buildDailyAgendaTimeline(clock, {
      date: '2026-12-14',
      timeZone: BOGOTA_TZ,
      workingHours: buildStandardWeek(),
      appointments: [
        makeAppointment({
          uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          customerName: 'Cancelada Web',
          startsAt: '2026-12-14T15:00:00.000Z', // 10:00
          endsAt: '2026-12-14T15:40:00.000Z', // 10:40
          status: 'cancelada',
        }),
        makeAppointment({
          uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          customerName: 'Ausente Ayer',
          startsAt: '2026-12-14T16:00:00.000Z', // 11:00
          endsAt: '2026-12-14T16:40:00.000Z', // 11:40
          status: 'no_asistio',
        }),
      ],
      timeOff: [],
      minServiceDurationMin: 40,
    });

    expect(timeline.inactiveAppointments.map((a) => a.customerName)).toEqual([
      'Cancelada Web',
      'Ausente Ayer',
    ]);
    // Whole morning 09:00-12:00 is free again, including 10:00 and 11:00.
    const morningFree = timeline.blocks[0];
    expect(morningFree?.kind).toBe('free_slot');
    if (morningFree?.kind === 'free_slot') {
      expect(morningFree.startTimeLabel).toBe('09:00');
      expect(morningFree.endTimeLabel).toBe('12:00');
      expect(morningFree.candidateStarts.map((item) => item.timeLabel)).toContain('10:00');
      expect(morningFree.candidateStarts.map((item) => item.timeLabel)).toContain('11:00');
    }
  });

  it('handles closed days and zero-active-services days predictably', () => {
    const clock = fixedClock('2026-12-13T12:00:00.000Z');
    const sundayClosed = buildDailyAgendaTimeline(clock, {
      date: '2026-12-20', // Sunday
      timeZone: BOGOTA_TZ,
      workingHours: buildStandardWeek(),
      appointments: [],
      timeOff: [],
      minServiceDurationMin: 40,
    });
    expect(sundayClosed.isWorkingDay).toBe(false);
    expect(sundayClosed.blocks).toEqual([]);

    const noServicesMonday = buildDailyAgendaTimeline(clock, {
      date: '2026-12-14',
      timeZone: BOGOTA_TZ,
      workingHours: buildStandardWeek(),
      appointments: [],
      timeOff: [],
      minServiceDurationMin: null,
    });
    const freeBlocks = noServicesMonday.blocks.filter((b) => b.kind === 'free_slot');
    expect(freeBlocks).toHaveLength(2);
    if (freeBlocks[0]?.kind === 'free_slot') {
      expect(freeBlocks[0].candidateStarts).toEqual([]);
    }

    // Past working day with configured lunch break but zero appointments/time_off yields empty blocks (not an orphan break).
    const pastEmptyMonday = buildDailyAgendaTimeline(
      fixedClock('2026-12-15T15:00:00.000Z'), // Tuesday 10:00 Bogotá
      {
        date: '2026-12-14', // Monday (already elapsed)
        timeZone: BOGOTA_TZ,
        workingHours: buildStandardWeek(),
        appointments: [],
        timeOff: [],
        minServiceDurationMin: 40,
      },
    );
    expect(pastEmptyMonday.isWorkingDay).toBe(true);
    expect(pastEmptyMonday.blocks).toEqual([]);
  });

  it('computes localized end time preview and maps manual booking RPC responses safely', () => {
    expect(computeManualAppointmentEndLabel('2026-12-14', '10:30', 55, BOGOTA_TZ)).toBe('11:25');
    expect(computeManualAppointmentEndLabel('2026-12-14', 'bad', 40, BOGOTA_TZ)).toBeNull();
    expect(computeManualAppointmentEndLabel('2026-12-14', '10:30', 0, BOGOTA_TZ)).toBeNull();

    expect(mapManualBookingRpcResponse(null, { code: '23P01', message: 'exclude' })).toEqual({
      ok: false,
      code: 'slot_taken',
    });
    expect(mapManualBookingRpcResponse(null, { code: '28000', message: 'auth' })).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(mapManualBookingRpcResponse({ ok: false, code: 'break_conflict' })).toEqual({
      ok: false,
      code: 'break_conflict',
    });
    expect(mapManualBookingRpcResponse({ ok: false, code: 'unknown_sql_detail' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(
      mapManualBookingRpcResponse({
        ok: true,
        appointment_uuid: '12345678-1234-4123-8123-1234567890ab',
        starts_at: '2026-12-14T15:00:00+00:00',
        ends_at: '2026-12-14T15:40:00+00:00',
        total_price_cop: 25000,
        total_duration_min: 40,
      }),
    ).toEqual({
      ok: true,
      appointmentUuid: '12345678-1234-4123-8123-1234567890ab',
      startsAt: '2026-12-14T15:00:00.000Z',
      endsAt: '2026-12-14T15:40:00.000Z',
      totalPriceCop: 25000,
      totalDurationMin: 40,
    });
  });
});
