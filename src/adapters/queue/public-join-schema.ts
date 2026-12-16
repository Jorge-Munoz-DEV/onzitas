import { z } from 'zod';
import {
  DEFAULT_PHONE_COUNTRY_PREFIX,
  isValidBusinessSlug,
  normalizePhoneToE164,
} from '@/core';

export const queueJoinSlugSchema = z
  .string()
  .trim()
  .refine(isValidBusinessSlug, 'invalid_slug');

export const publicQueueJoinSubmissionSchema = z.object({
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
  origin: z.enum(['public_web', 'qr']).optional().default('public_web'),
  /** Hidden honeypot field; legitimate visitors leave it empty or omitted. */
  website: z.string().max(256).optional().default(''),
});

export type PublicQueueJoinSubmissionInput = z.input<typeof publicQueueJoinSubmissionSchema>;
export type ValidatedPublicQueueJoinSubmission = z.output<typeof publicQueueJoinSubmissionSchema>;
