import { z } from 'zod';
import {
  DEFAULT_PHONE_COUNTRY_PREFIX,
  LATE_APPOINTMENT_ACTIONS,
  normalizePhoneToE164,
  PROFESSIONAL_QUEUE_STATUS_TARGETS,
  QUEUE_OFFSET_STEP_MIN,
} from '@/core';

export const manualQueueEntrySchema = z.object({
  serviceUuid: z.string().trim().uuid(),
  customerName: z.string().trim().min(2).max(80),
  phone: z
    .string()
    .trim()
    .min(7)
    .max(24)
    .transform((raw, ctx) => {
      const normalized = normalizePhoneToE164(raw, DEFAULT_PHONE_COUNTRY_PREFIX);
      if (!normalized) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'invalid_phone' });
        return z.NEVER;
      }
      return normalized;
    }),
});

export const queueOffsetSchema = z.object({
  queueUuid: z.string().uuid(),
  deltaMin: z
    .number()
    .int()
    .refine((value) => value !== 0 && Math.abs(value) <= 60 && value % QUEUE_OFFSET_STEP_MIN === 0),
});

export const queueStatusSchema = z.object({
  queueUuid: z.string().uuid(),
  targetStatus: z.enum(PROFESSIONAL_QUEUE_STATUS_TARGETS),
});

export const lateAppointmentSchema = z.object({
  appointmentUuid: z.string().uuid(),
  action: z.enum(LATE_APPOINTMENT_ACTIONS),
});
