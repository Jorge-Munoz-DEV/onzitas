import { describe, expect, it } from 'vitest';
import {
  formatZonedDateTimeRange,
  getZonedDateLabel,
  getZonedTimeLabel,
  zonedDateTimeToUtcIso,
} from './timezone';

const BOGOTA = 'America/Bogota';

describe('business timezone helpers (T-016)', () => {
  it('converts Bogotá wall-clock time to UTC with the fixed -05:00 offset', () => {
    expect(zonedDateTimeToUtcIso('2026-12-09', '09:00', BOGOTA)).toBe(
      '2026-12-09T14:00:00.000Z',
    );
    expect(zonedDateTimeToUtcIso('2026-12-09', '00:00', BOGOTA)).toBe(
      '2026-12-09T05:00:00.000Z',
    );
    expect(zonedDateTimeToUtcIso('2026-12-09', '23:59', BOGOTA)).toBe(
      '2026-12-10T04:59:00.000Z',
    );
  });

  it('returns null for impossible dates or times', () => {
    expect(zonedDateTimeToUtcIso('2026-02-30', '09:00', BOGOTA)).toBeNull();
    expect(zonedDateTimeToUtcIso('2026-12-09', '24:00', BOGOTA)).toBeNull();
    expect(zonedDateTimeToUtcIso('09/12/2026', '09:00', BOGOTA)).toBeNull();
  });

  it('formats labels back in the business timezone', () => {
    expect(getZonedDateLabel('2026-12-09T14:00:00.000Z', BOGOTA)).toBe('2026-12-09');
    expect(getZonedTimeLabel('2026-12-09T14:00:00.000Z', BOGOTA)).toBe('09:00');
    expect(
      formatZonedDateTimeRange(
        '2026-12-09T14:00:00.000Z',
        '2026-12-09T16:00:00.000Z',
        BOGOTA,
      ),
    ).toContain('09:00–11:00');
  });

  it('keeps both dates when a block crosses midnight', () => {
    const label = formatZonedDateTimeRange(
      '2026-12-10T03:00:00.000Z',
      '2026-12-10T06:00:00.000Z',
      BOGOTA,
    );
    expect(label).toContain('22:00');
    expect(label).toContain('01:00');
    expect(label).not.toContain('· 22:00–01:00');
  });
});
