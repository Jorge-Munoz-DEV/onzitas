import { z } from 'zod';
import { CLOCK_TIME_PATTERN, isValidWorkingHoursWeek } from '@/core';

export const workingHoursSubmissionSchema = z
  .array(
    z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      isWorking: z.boolean(),
      startTime: z.string().regex(CLOCK_TIME_PATTERN),
      endTime: z.string().regex(CLOCK_TIME_PATTERN),
      breakStart: z.string().regex(CLOCK_TIME_PATTERN).nullable(),
      breakEnd: z.string().regex(CLOCK_TIME_PATTERN).nullable(),
    }),
  )
  .refine(isValidWorkingHoursWeek);

export type WorkingHoursSubmission = z.infer<typeof workingHoursSubmissionSchema>;
