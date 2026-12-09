import { describe, expect, it } from 'vitest';
import { deleteTimeOffSchema, timeOffSubmissionSchema } from './time-off-schema';

describe('time_off panel schema (T-016)', () => {
  it('accepts a same-day block and trims the optional reason', () => {
    const parsed = timeOffSubmissionSchema.safeParse({
      startDate: '2026-12-09',
      startTime: '10:00',
      endDate: '2026-12-09',
      endTime: '12:30',
      reason: '  Cita médica  ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.reason).toBe('Cita médica');
    }
  });

  it('rejects malformed dates, times, and an oversized reason', () => {
    expect(
      timeOffSubmissionSchema.safeParse({
        startDate: '09/12/2026',
        startTime: '10:00',
        endDate: '2026-12-09',
        endTime: '12:00',
        reason: '',
      }).success,
    ).toBe(false);

    expect(
      timeOffSubmissionSchema.safeParse({
        startDate: '2026-12-09',
        startTime: '25:00',
        endDate: '2026-12-09',
        endTime: '26:00',
        reason: '',
      }).success,
    ).toBe(false);

    expect(
      timeOffSubmissionSchema.safeParse({
        startDate: '2026-12-09',
        startTime: '10:00',
        endDate: '2026-12-09',
        endTime: '12:00',
        reason: 'x'.repeat(121),
      }).success,
    ).toBe(false);
  });

  it('requires a valid uuid to delete a block', () => {
    expect(
      deleteTimeOffSchema.safeParse({ uuid: '11111111-2222-4333-8444-555555555555' }).success,
    ).toBe(true);
    expect(deleteTimeOffSchema.safeParse({ uuid: '123' }).success).toBe(false);
  });
});
