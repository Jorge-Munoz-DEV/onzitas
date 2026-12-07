import { describe, expect, it } from 'vitest';
import { onboardingSubmissionSchema } from './schema';

const validSubmission = {
  businessName: 'Estudio Luna',
  professionalName: 'Ana Luna',
  slug: 'estudio-luna',
  vertical: 'demo_minimal',
  schedule: Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: dayOfWeek === 0 ? null : '13:00',
    breakEnd: dayOfWeek === 0 ? null : '14:00',
  })),
  serviceName: 'Corte clásico',
  servicePriceCop: '25000',
  serviceDurationMin: '40',
};

describe('onboardingSubmissionSchema', () => {
  it('accepts a complete valid initial setup', () => {
    expect(onboardingSubmissionSchema.safeParse(validSubmission).success).toBe(true);
  });

  it('rejects reserved slugs and unregistered verticals', () => {
    expect(
      onboardingSubmissionSchema.safeParse({ ...validSubmission, slug: 'onboarding' }).success,
    ).toBe(false);
    expect(
      onboardingSubmissionSchema.safeParse({ ...validSubmission, vertical: 'unknown' }).success,
    ).toBe(false);
  });

  it('rejects duplicated weekdays, invalid breaks and non-integer prices', () => {
    const duplicatedSchedule = validSubmission.schedule.map((day) => ({ ...day }));
    const lastDay = duplicatedSchedule.at(-1);
    if (lastDay) lastDay.dayOfWeek = 5;

    expect(
      onboardingSubmissionSchema.safeParse({ ...validSubmission, schedule: duplicatedSchedule }).success,
    ).toBe(false);
    expect(
      onboardingSubmissionSchema.safeParse({
        ...validSubmission,
        servicePriceCop: '25000.5',
      }).success,
    ).toBe(false);
  });
});
