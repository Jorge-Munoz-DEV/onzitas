import { describe, expect, it } from 'vitest';
import { workingHoursSubmissionSchema } from './schedule-schema';

function makeWeek() {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: '13:00',
    breakEnd: '14:00',
  }));
}

describe('schedule editor schema (T-016)', () => {
  it('accepts a complete week with break inside the shift', () => {
    expect(workingHoursSubmissionSchema.safeParse(makeWeek()).success).toBe(true);
  });

  it('rejects a break outside the shift and a closing time before opening', () => {
    const outsideBreak = makeWeek().map((day, index) =>
      index === 1 ? { ...day, breakStart: '08:00', breakEnd: '09:30' } : day,
    );
    expect(workingHoursSubmissionSchema.safeParse(outsideBreak).success).toBe(false);

    const inverted = makeWeek().map((day, index) =>
      index === 2 ? { ...day, startTime: '18:00', endTime: '10:00' } : day,
    );
    expect(workingHoursSubmissionSchema.safeParse(inverted).success).toBe(false);
  });

  it('rejects duplicate days and malformed clock values', () => {
    const duplicated = makeWeek().map((day, index) =>
      index === 6 ? { ...day, dayOfWeek: 5 } : day,
    );
    expect(workingHoursSubmissionSchema.safeParse(duplicated).success).toBe(false);

    const malformed = makeWeek().map((day, index) =>
      index === 3 ? { ...day, startTime: '9:00' } : day,
    );
    expect(workingHoursSubmissionSchema.safeParse(malformed).success).toBe(false);
  });

  it('allows closed days without a break', () => {
    const week = makeWeek().map((day, index) =>
      index === 0 ? { ...day, isWorking: false, breakStart: null, breakEnd: null } : day,
    );
    expect(workingHoursSubmissionSchema.safeParse(week).success).toBe(true);
  });
});
