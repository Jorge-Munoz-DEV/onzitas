import { z } from 'zod';
import { isRegisteredVerticalKey } from '@/verticals';
import { CLOCK_TIME_PATTERN, isValidBusinessSlug, isValidWorkingHoursWeek } from '@/core';

const clockTimeSchema = z.string().regex(CLOCK_TIME_PATTERN);

export const onboardingScheduleDaySchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  isWorking: z.boolean(),
  startTime: clockTimeSchema,
  endTime: clockTimeSchema,
  breakStart: clockTimeSchema.nullable(),
  breakEnd: clockTimeSchema.nullable(),
});

export const onboardingScheduleSchema = z
  .array(onboardingScheduleDaySchema)
  .refine(isValidWorkingHoursWeek);

const integerFromForm = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int());

export const onboardingSubmissionSchema = z.object({
  businessName: z.string().trim().min(2).max(80),
  professionalName: z.string().trim().min(2).max(80),
  slug: z.string().refine(isValidBusinessSlug),
  vertical: z.string().refine(isRegisteredVerticalKey),
  schedule: onboardingScheduleSchema,
  serviceName: z.string().trim().min(2).max(80),
  servicePriceCop: integerFromForm.pipe(z.number().min(0).max(999_999_999)),
  serviceDurationMin: integerFromForm.pipe(z.number().min(5).max(480)),
});

export type OnboardingSubmission = z.infer<typeof onboardingSubmissionSchema>;

export type OnboardingActionState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'error';
      readonly code: 'invalid_data' | 'slug_unavailable' | 'already_completed' | 'try_again';
    };

export const INITIAL_ONBOARDING_ACTION_STATE: OnboardingActionState = { status: 'idle' };
