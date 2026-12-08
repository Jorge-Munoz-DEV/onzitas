import { z } from 'zod';

const paymentCodeSchema = z.enum(['cash', 'nequi', 'daviplata', 'bancolombia', 'bre_b']);

const optionalCoordinate = (minimum: number, maximum: number) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || /^-?(?:\d+\.?\d*|\.\d+)$/.test(value))
    .transform((value) => (value === '' ? null : Number(value)))
    .pipe(z.number().finite().min(minimum).max(maximum).nullable());

const mediaPathSchema = z.string().trim().min(1).max(300).nullable();

export const profileSubmissionSchema = z.object({
  businessName: z.string().trim().min(2).max(80),
  professionalName: z.string().trim().min(2).max(80),
  bio: z.string().trim().max(500),
  address: z.string().trim().max(200),
  latitude: optionalCoordinate(-90, 90),
  longitude: optionalCoordinate(-180, 180),
  instagramHandle: z.string().trim().transform((value) => value.replace(/^@/, '')).pipe(z.string().max(30).regex(/^[A-Za-z0-9._]*$/)),
  tiktokHandle: z.string().trim().transform((value) => value.replace(/^@/, '')).pipe(z.string().max(24).regex(/^[A-Za-z0-9._]*$/)),
  avatarPath: mediaPathSchema,
  galleryPaths: z.array(z.string().trim().min(1).max(300)).max(8).refine((paths) => new Set(paths).size === paths.length),
  paymentMethods: z.array(z.object({ code: paymentCodeSchema, isActive: z.boolean() })).length(5)
    .refine((methods) => new Set(methods.map((method) => method.code)).size === 5),
});

export type ProfileSubmission = z.infer<typeof profileSubmissionSchema>;
export type ProfilePaymentMethod = z.infer<typeof profileSubmissionSchema>['paymentMethods'][number];
