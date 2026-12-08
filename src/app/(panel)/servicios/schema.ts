import { z } from 'zod';

const integerCopStringSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{1,9}$/, 'invalid_price')
  .transform((raw) => Number.parseInt(raw, 10))
  .refine((val) => Number.isInteger(val) && val >= 0 && val <= 100_000_000, 'invalid_price');

const durationMinutesStringSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{1,3}$/, 'invalid_duration')
  .transform((raw) => Number.parseInt(raw, 10))
  .refine((val) => Number.isInteger(val) && val >= 5 && val <= 480, 'invalid_duration');

export const saveServiceSubmissionSchema = z.object({
  serviceUuid: z.string().uuid().nullable(),
  name: z.string().trim().min(2).max(80),
  priceCop: integerCopStringSchema,
  durationMin: durationMinutesStringSchema,
  photoPath: z.string().trim().min(1).max(240).nullable(),
  isActive: z.boolean(),
});

export type SaveServiceSubmission = z.infer<typeof saveServiceSubmissionSchema>;

export const toggleServiceActiveSchema = z.object({
  serviceUuid: z.string().uuid(),
  isActive: z.boolean(),
});

export const reorderServicesSchema = z
  .object({
    orderedServiceUuids: z.array(z.string().uuid()).min(1).max(100),
  })
  .refine(
    (data) => new Set(data.orderedServiceUuids).size === data.orderedServiceUuids.length,
    'duplicate_service_uuid',
  );
