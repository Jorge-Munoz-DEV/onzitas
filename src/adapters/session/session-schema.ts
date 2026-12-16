import { z } from 'zod';
import { RECEIPT_STATUSES, SESSION_SOURCE_TYPES } from '@/core';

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

export const confirmPaymentInputSchema = z.object({
  receiptUuid: z.string().trim().uuid(),
  paymentMethodCode: z.string().trim().min(1).max(64),
  amountCop: z.number().int().min(0).max(100_000_000),
  tipCop: z.number().int().min(0).max(50_000_000).default(0),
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

export const receiptDetailRowSchema = z
  .object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    session_id: z.number().int().positive(),
    customer_id: z.number().int().positive(),
    subtotal_cop: z.number().int().nonnegative(),
    status: z.enum(RECEIPT_STATUSES),
  })
  .nullable();

export const receiptSessionRowSchema = z.object({
  duration_sec: z.number().int().nonnegative().nullable(),
});

export const receiptPaymentMethodRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    code: z.string().min(1),
    label: z.string().min(1),
    is_active: z.boolean(),
    sort_order: z.number().int(),
  }),
);

export const receiptPaymentRowSchema = z
  .object({
    payment_method_id: z.number().int().positive(),
    amount_cop: z.number().int().nonnegative(),
    tip_cop: z.number().int().nonnegative(),
    confirmed_at: z.string(),
  })
  .nullable();

export const pendingReceiptRowSchema = z
  .object({
    uuid: z.string().uuid(),
    customer_id: z.number().int().positive(),
    subtotal_cop: z.number().int().nonnegative(),
  })
  .nullable();
