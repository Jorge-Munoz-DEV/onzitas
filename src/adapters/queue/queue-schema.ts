import { z } from 'zod';
import { CLOCK_TIME_PATTERN } from '@/core';

const timeFieldSchema = z
  .string()
  .transform((raw) => raw.slice(0, 5))
  .refine((value) => CLOCK_TIME_PATTERN.test(value), { message: 'Hora inválida' });

export const queueStatusSchema = z.enum([
  'esperando',
  'llamado',
  'en_curso',
  'completado',
  'ausente',
  'cancelado',
]);

export const queueContextEntrySchema = z.object({
  position: z.number().int().positive(),
  status: queueStatusSchema,
  manual_offset_min: z.number().int(),
  duration_min: z.number().int().min(1).max(9600),
  services: z.array(
    z.object({
      service_uuid: z.string().uuid(),
      duration_min: z.number().int().min(1).max(9600),
    }),
  ),
});

export const queueWorkingHoursRowSchema = z.object({
  day_of_week: z.number().int().min(0).max(6),
  is_working: z.boolean(),
  start_time: timeFieldSchema,
  end_time: timeFieldSchema,
  break_start: timeFieldSchema.nullable(),
  break_end: timeFieldSchema.nullable(),
});

export const queueTimeOffRowSchema = z.object({
  starts_at: z.string(),
  ends_at: z.string(),
});

export const predictionAppointmentStatusSchema = z.enum([
  'programada',
  'confirmada',
  'en_curso',
  'completada',
  'cancelada',
  'no_asistio',
]);

export const queueAppointmentRowSchema = z.object({
  starts_at: z.string(),
  ends_at: z.string(),
  status: predictionAppointmentStatusSchema,
});

const lateToleranceMinSchema = z.number().int().min(0).max(240);

export const queueBusinessToleranceSchema = z.object({
  late_tolerance_min: lateToleranceMinSchema,
});

const historicalMeanMinSchema = z.number().int().min(5).max(9600);

export const queueActiveSessionSchema = z
  .object({
    started_at: z.string(),
    estimated_duration_min: z.number().int().min(5).max(9600),
    historical_mean_min: historicalMeanMinSchema.nullable(),
  })
  .nullable();

export const queueHistorySampleSchema = z.object({
  service_uuid: z.string().uuid(),
  ended_at: z.string(),
  duration_sec: z.number().int().positive(),
});

export const queueDayContextRpcSchema = z.object({
  type: z.literal('queue'),
  entry: z.object({
    uuid: z.string().uuid(),
    status: queueStatusSchema,
    position: z.number().int().positive(),
    queue_date: z.string().min(10),
    manual_offset_min: z.number().int(),
    customer_name: z.string().min(1).max(120),
  }),
  business: z.object({
    name: z.string().min(1),
    slug: z.string().min(1),
    vertical: z.string().min(1),
    timezone: z.string().min(1),
    late_tolerance_min: lateToleranceMinSchema,
  }),
  queue_entries: z.array(queueContextEntrySchema),
  working_hours: z.array(queueWorkingHoursRowSchema),
  time_off: z.array(queueTimeOffRowSchema),
  appointments: z.array(queueAppointmentRowSchema),
  active_session: queueActiveSessionSchema,
  history: z.array(queueHistorySampleSchema),
});

export const queueServiceRowsSchema = z.array(
  z.object({
    queue_entry_id: z.number().int().positive(),
    service_id: z.number().int().positive(),
    service_name_snapshot: z.string().min(1),
    duration_min_snapshot: z.number().int().min(5).max(9600),
  }),
);

export const queueCustomerRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    full_name: z.string().min(1),
    phone_e164: z.string().min(8),
  }),
);

export const queueEntryRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    position: z.number().int().positive(),
    status: queueStatusSchema,
    manual_offset_min: z.number().int(),
    customer_id: z.number().int().positive(),
  }),
);

export const activeSessionRowSchema = z
  .object({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    customer_id: z.number().int().positive(),
    started_at: z.string(),
    target_duration_min: z.number().int().positive(),
  })
  .nullable();

export const sessionItemRowsSchema = z.array(
  z.object({
    session_id: z.number().int().positive(),
    service_id: z.number().int().positive().nullable(),
    planned_duration_min: z.number().int().positive(),
    quantity: z.number().int().positive(),
  }),
);

export const professionalServiceHistoryRowsSchema = z.array(
  z.object({
    service_id: z.number().int().positive(),
    ended_at: z.string(),
    duration_sec: z.number().int().nonnegative(),
  }),
);

export const queueWorkingHoursRowsSchema = z.array(queueWorkingHoursRowSchema);

export const queueTimeOffRowsSchema = z.array(queueTimeOffRowSchema);

export const queueAppointmentRowsSchema = z.array(queueAppointmentRowSchema);

/** Panel-only projection: adds the identifiers needed to resolve late appointments and next turn. */
export const panelQueueAppointmentRowsSchema = z.array(
  queueAppointmentRowSchema.extend({
    id: z.number().int().positive(),
    uuid: z.string().uuid(),
    customer_id: z.number().int().positive(),
  }),
);

export const appointmentServiceNameRowsSchema = z.array(
  z.object({
    appointment_id: z.number().int().positive(),
    service_name_snapshot: z.string().min(1),
  }),
);


