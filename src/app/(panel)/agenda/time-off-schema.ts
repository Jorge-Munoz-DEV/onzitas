import { z } from 'zod';
import { CLOCK_TIME_PATTERN } from '@/core';

const calendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const timeOffSubmissionSchema = z.object({
  startDate: calendarDateSchema,
  startTime: z.string().regex(CLOCK_TIME_PATTERN),
  endDate: calendarDateSchema,
  endTime: z.string().regex(CLOCK_TIME_PATTERN),
  reason: z.string().trim().max(120),
});

export const deleteTimeOffSchema = z.object({
  uuid: z.string().uuid(),
});

export type TimeOffSubmission = z.infer<typeof timeOffSubmissionSchema>;
