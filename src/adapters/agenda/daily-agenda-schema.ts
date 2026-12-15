import { z } from 'zod';
import {
  APPOINTMENT_ORIGINS,
  APPOINTMENT_STATUSES,
  CLOCK_TIME_PATTERN,
  isValidCalendarDate,
  MAX_SERVICES_PER_BOOKING,
  PANEL_TARGET_APPOINTMENT_STATUSES,
} from '@/core';

const timeFieldSchema = z
  .string()
  .transform((raw) => raw.slice(0, 5))
  .refine((val) => CLOCK_TIME_PATTERN.test(val), {
    message: 'Formato de hora inválido',
  });

export const agendaWorkingHoursRowsSchema = z.array(
  z.object({
    day_of_week: z.number().int().min(0).max(6),
    is_working: z.boolean(),
    start_time: timeFieldSchema,
    end_time: timeFieldSchema,
    break_start: timeFieldSchema.nullable(),
    break_end: timeFieldSchema.nullable(),
  }),
);

export const agendaActiveServiceRowsSchema = z.array(
  z.object({
    uuid: z.string().uuid(),
    name: z.string().min(1).max(120),
    price_cop: z.number().int().nonnegative(),
    duration_min: z.number().int().min(5).max(480),
    sort_order: z.number().int(),
  }),
);

export const agendaAppointmentRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    customer_id: z.number().int().positive(),
    starts_at: z.string(),
    ends_at: z.string(),
    total_price_cop: z.number().int().nonnegative(),
    total_duration_min: z.number().int().positive(),
    status: z.enum(APPOINTMENT_STATUSES),
    origin: z.enum(APPOINTMENT_ORIGINS),
  }),
);

export const agendaCustomerRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    full_name: z.string().min(1),
    phone_e164: z.string().min(8),
  }),
);

export const agendaAppointmentServiceRowsSchema = z.array(
  z.object({
    appointment_id: z.number().int().positive(),
    service_name_snapshot: z.string().min(1),
    price_cop_snapshot: z.number().int().nonnegative(),
    duration_min_snapshot: z.number().int().positive(),
  }),
);

export const agendaTimeOffRowsSchema = z.array(
  z.object({
    uuid: z.string().uuid(),
    starts_at: z.string(),
    ends_at: z.string(),
    reason: z.string().nullable(),
  }),
);

export const manualAppointmentSubmissionSchema = z.object({
  date: z
    .string()
    .trim()
    .refine((value) => isValidCalendarDate(value), {
      message: 'Fecha inválida',
    }),
  startTime: z
    .string()
    .trim()
    .regex(CLOCK_TIME_PATTERN, 'Hora inválida'),
  serviceUuids: z
    .array(z.string().uuid())
    .min(1)
    .max(MAX_SERVICES_PER_BOOKING)
    .refine(
      (ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length,
      { message: 'Servicios duplicados' },
    ),
  customerName: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(7).max(32),
});

export type ManualAppointmentSubmission = z.infer<typeof manualAppointmentSubmissionSchema>;

export const panelAppointmentStatusSubmissionSchema = z.object({
  appointmentUuid: z.string().uuid(),
  targetStatus: z.enum(PANEL_TARGET_APPOINTMENT_STATUSES),
});

export type PanelAppointmentStatusSubmission = z.infer<
  typeof panelAppointmentStatusSubmissionSchema
>;

export const rescheduleAppointmentSubmissionSchema = z.object({
  appointmentUuid: z.string().uuid(),
  date: z
    .string()
    .trim()
    .refine((value) => isValidCalendarDate(value), {
      message: 'Fecha inválida',
    }),
  startTime: z
    .string()
    .trim()
    .regex(CLOCK_TIME_PATTERN, 'Hora inválida'),
});

export type RescheduleAppointmentSubmission = z.infer<
  typeof rescheduleAppointmentSubmissionSchema
>;
