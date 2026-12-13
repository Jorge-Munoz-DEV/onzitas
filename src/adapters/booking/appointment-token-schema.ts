import { z } from 'zod';
import { ACCESS_TOKEN_PATTERN, APPOINTMENT_STATUSES } from '@/core';

export const appointmentTokenSchema = z.string().trim().regex(ACCESS_TOKEN_PATTERN, 'invalid_token');

const isoInstantSchema = z
  .string()
  .refine((value) => Number.isFinite(Date.parse(value)), 'invalid_instant');

const appointmentBusinessSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  vertical: z.string().min(1),
  timezone: z.string().min(1),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
});

export const tokenAppointmentRpcSchema = z.object({
  type: z.literal('appointment'),
  uuid: z.string().uuid(),
  status: z.enum(APPOINTMENT_STATUSES),
  starts_at: isoInstantSchema,
  ends_at: isoInstantSchema,
  total_price_cop: z.number().int().nonnegative(),
  total_duration_min: z.number().int().positive(),
  cancelled_at: isoInstantSchema.nullable(),
  cancellation_source: z.enum(['customer', 'professional']).nullable(),
  customer_name: z.string().min(1).max(80),
  business: appointmentBusinessSchema,
  professional: z.object({
    display_name: z.string().min(1),
  }),
  services: z.array(
    z.object({
      name: z.string().min(1),
      price_cop: z.number().int().nonnegative(),
      duration_min: z.number().int().positive(),
    }),
  ),
});

export const tokenQueueRpcSchema = z.object({
  type: z.literal('queue'),
  uuid: z.string().uuid(),
  status: z.string().min(1),
  position: z.number().int().positive(),
  queue_date: z.string().min(10),
  estimated_start_at: isoInstantSchema.nullable(),
  customer_name: z.string().min(1).max(80),
  business: z.object({
    name: z.string().min(1),
    slug: z.string().min(1),
    vertical: z.string().min(1),
    timezone: z.string().min(1),
  }),
});

export const tokenStatusRpcSchema = z.discriminatedUnion('type', [
  tokenAppointmentRpcSchema,
  tokenQueueRpcSchema,
]);

export const appointmentActionRpcSchema = z.object({
  ok: z.boolean(),
  status: z.enum(['confirmada', 'cancelada']).optional(),
  already_applied: z.boolean().optional(),
  code: z.string().optional(),
});
