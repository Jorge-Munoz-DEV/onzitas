import { z } from 'zod';
import {
  CLOCK_TIME_PATTERN,
  DEFAULT_PHONE_COUNTRY_PREFIX,
  isValidBusinessSlug,
  MAX_PROVISIONAL_QUEUE_DURATION_MIN,
  MAX_SERVICES_PER_BOOKING,
  normalizePhoneToE164,
} from '@/core';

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

const sqlClockTimeSchema = z
  .string()
  .transform((raw) => raw.slice(0, 5))
  .refine((value) => CLOCK_TIME_PATTERN.test(value), 'invalid_clock_time');

export const publicBookingContextRpcSchema = z.object({
  business_uuid: z.string().uuid(),
  slug: bookingSlugSchema,
  timezone: z.string().min(1),
  services: z.array(
    z.object({
      uuid: z.string().uuid(),
      name: z.string().min(1),
      price_cop: z.number().int().nonnegative(),
      duration_min: z.number().int().min(5).max(480),
      sort_order: z.number().int(),
    }),
  ),
  working_hours: z.array(
    z.object({
      day_of_week: z.number().int().min(0).max(6),
      is_working: z.boolean(),
      start_time: sqlClockTimeSchema,
      end_time: sqlClockTimeSchema,
      break_start: sqlClockTimeSchema.nullable(),
      break_end: sqlClockTimeSchema.nullable(),
    }),
  ),
  time_off: z.array(
    z.object({
      starts_at: z.string(),
      ends_at: z.string(),
    }),
  ),
  appointments: z.array(
    z.object({
      starts_at: z.string(),
      ends_at: z.string(),
    }),
  ),
  active_session: z
    .object({
      started_at: z.string(),
      planned_duration_min: z.number().int().min(5).max(MAX_PROVISIONAL_QUEUE_DURATION_MIN),
    })
    .nullable(),
  waiting_queue_durations_min: z.array(
    z.number().int().min(5).max(MAX_PROVISIONAL_QUEUE_DURATION_MIN),
  ),
});
