import { z } from 'zod';
import { SESSION_SOURCE_TYPES } from '@/core';

export const startSessionInputSchema = z.object({
  sourceType: z.enum(SESSION_SOURCE_TYPES),
  sourceUuid: z.string().trim().uuid(),
});

export const finishSessionInputSchema = z.object({
  sessionUuid: z.string().trim().uuid(),
});

export const setSessionExtraInputSchema = z.object({
  sessionUuid: z.string().trim().uuid(),
  serviceUuid: z.string().trim().uuid(),
  included: z.boolean(),
});

export const activeSessionDetailRowSchema = z
  .object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    customer_id: z.number().int().positive(),
    appointment_id: z.number().int().positive().nullable(),
    queue_entry_id: z.number().int().positive().nullable(),
    started_at: z.string(),
    target_duration_min: z.number().int().positive(),
  })
  .nullable();

export const activeSessionCustomerRowSchema = z.object({
  full_name: z.string().min(1),
});

export const activeSessionItemRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    service_id: z.number().int().positive().nullable(),
    service_name_snapshot: z.string().min(1),
    unit_price_cop: z.number().int().nonnegative(),
    planned_duration_min: z.number().int().positive(),
    quantity: z.number().int().positive(),
    is_extra: z.boolean(),
  }),
);

export const activeSessionServiceRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    name: z.string().min(1),
    price_cop: z.number().int().nonnegative(),
    duration_min: z.number().int().positive(),
    is_active: z.boolean(),
    sort_order: z.number().int(),
  }),
);
