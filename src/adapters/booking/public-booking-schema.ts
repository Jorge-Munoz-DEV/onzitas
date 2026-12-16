import { z } from 'zod';
import {
  DEFAULT_PHONE_COUNTRY_PREFIX,
  isValidBusinessSlug,
  MAX_SERVICES_PER_BOOKING,
  normalizePhoneToE164,
} from '@/core';
import {
  queueActiveSessionSchema,
  queueAppointmentRowSchema,
  queueBusinessToleranceSchema,
  queueContextEntrySchema,
  queueHistorySampleSchema,
  queueTimeOffRowSchema,
  queueWorkingHoursRowSchema,
} from '@/adapters/queue/queue-schema';

export const bookingSlugSchema = z
  .string()
  .trim()
  .refine(isValidBusinessSlug, 'invalid_slug');

export const bookingServiceUuidsSchema = z
  .array(z.string().trim().uuid())
  .min(1)
  .max(MAX_SERVICES_PER_BOOKING)
  .refine(
    (uuids) => new Set(uuids.map((id) => id.toLowerCase())).size === uuids.length,
    'duplicate_services',
  );

export const bookingStartsAtSchema = z
  .string()
  .trim()
  .datetime({ offset: true })
  .refine((value) => {
    const parsedMs = Date.parse(value);
    return Number.isFinite(parsedMs) && parsedMs % 60_000 === 0;
  }, 'invalid_starts_at');

export const publicBookingSubmissionSchema = z.object({
  serviceUuids: bookingServiceUuidsSchema,
  startsAt: bookingStartsAtSchema,
  customerName: z.string().trim().min(2).max(80),
  phone: z
    .string()
    .trim()
    .min(7)
    .max(24)
    .transform((raw, ctx) => {
      const normalized = normalizePhoneToE164(raw, DEFAULT_PHONE_COUNTRY_PREFIX);
      if (!normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'invalid_phone',
        });
        return z.NEVER;
      }
      return normalized;
    }),
  dataPolicyAccepted: z.boolean(),
  whatsappOptIn: z.boolean().optional().default(false),
  /** Hidden honeypot field; legitimate visitors leave it empty or omitted. */
  website: z.string().max(256).optional().default(''),
});

export type PublicBookingSubmissionInput = z.input<typeof publicBookingSubmissionSchema>;
export type ValidatedPublicBookingSubmission = z.output<typeof publicBookingSubmissionSchema>;

export const publicBookingContextRpcSchema = z.object({
  business_uuid: z.string().uuid(),
  slug: bookingSlugSchema,
  timezone: z.string().min(1),
  business: queueBusinessToleranceSchema,
  services: z.array(
    z.object({
      uuid: z.string().uuid(),
      name: z.string().min(1),
      price_cop: z.number().int().nonnegative(),
      duration_min: z.number().int().min(5).max(480),
      sort_order: z.number().int(),
    }),
  ),
  working_hours: z.array(queueWorkingHoursRowSchema),
  time_off: z.array(queueTimeOffRowSchema),
  appointments: z.array(queueAppointmentRowSchema),
  active_session: queueActiveSessionSchema,
  queue_entries: z.array(queueContextEntrySchema),
  history: z.array(queueHistorySampleSchema),
});
