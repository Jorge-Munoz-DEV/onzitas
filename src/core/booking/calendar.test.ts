import { describe, expect, it } from 'vitest';
import { BRAND } from '@/config/brand';
import type { Clock } from '../ports/clock';
import { buildAppointmentCalendarIcs } from './calendar';

const FIXED_CLOCK: Clock = {
  now: () => new Date('2026-12-13T10:00:00.000Z'),
};

const INPUT = {
  uid: '11111111-2222-4333-8444-555555555555',
  startsAtIso: '2026-12-14T15:30:00.000Z',
  endsAtIso: '2026-12-14T16:15:00.000Z',
  summary: 'Estudio Norte · Corte, combo',
  description: 'Cita confirmada.\nGestiona tu turno en https://example.test/t/abc',
  location: 'Calle 85 # 15-20',
  producerName: BRAND.name,
  producerSlug: BRAND.slug,
};

describe('buildAppointmentCalendarIcs', () => {
  it('emits a single UTC VEVENT with CRLF line breaks', () => {
    const ics = buildAppointmentCalendarIcs(FIXED_CLOCK, INPUT);

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTAMP:20261213T100000Z');
    expect(ics).toContain('DTSTART:20261214T153000Z');
    expect(ics).toContain('DTEND:20261214T161500Z');
    expect(ics).toContain('SUMMARY:Estudio Norte · Corte\\, combo');
    expect(ics).toContain('DESCRIPTION:Cita confirmada.\\nGestiona tu turno');
    expect(ics).toContain('LOCATION:Calle 85 # 15-20');
    expect(ics).toContain(`UID:${INPUT.uid}@${BRAND.slug}`);
    expect(ics.split('BEGIN:VEVENT').length).toBe(2);
  });

  it('escapes backslashes and semicolons and omits empty locations', () => {
    const ics = buildAppointmentCalendarIcs(FIXED_CLOCK, {
      ...INPUT,
      summary: 'Ruta A\\B; sede, 2',
      description: 'Línea 1; con texto',
      location: null,
    });

    expect(ics).toContain('SUMMARY:Ruta A\\\\B\\; sede\\, 2');
    expect(ics).toContain('DESCRIPTION:Línea 1\\; con texto');
    expect(ics).not.toContain('LOCATION:');
  });

  it('throws on unparseable instants instead of downloading a broken file', () => {
    expect(() =>
      buildAppointmentCalendarIcs(FIXED_CLOCK, { ...INPUT, startsAtIso: 'nope' }),
    ).toThrow(/fechas no parseables/);
  });
});
