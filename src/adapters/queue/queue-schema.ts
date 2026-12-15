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
  }),
  queue_entries: z.array(
    z.object({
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
    }),
  ),
  working_hours: z.array(
    z.object({
      day_of_week: z.number().int().min(0).max(6),
      is_working: z.boolean(),
      start_time: timeFieldSchema,
      end_time: timeFieldSchema,
      break_start: timeFieldSchema.nullable(),
      break_end: timeFieldSchema.nullable(),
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
      status: z.enum([
        'programada',
        'confirmada',
        'en_curso',
        'completada',
        'cancelada',
        'no_asistio',
      ]),
    }),
  ),
  active_session: z
    .object({
      started_at: z.string(),
      estimated_duration_min: z.number().int().min(5).max(9600),
    })
    .nullable(),
  history: z.array(
    z.object({
      service_uuid: z.string().uuid(),
      ended_at: z.string(),
      duration_sec: z.number().int().positive(),
    }),
  ),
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

export const completedSessionRowsSchema = z.array(
  z.object({
    id: z.number().int().positive(),
    ended_at: z.string(),
    duration_sec: z.number().int().nonnegative(),
  }),
);

export const queueWorkingHoursRowsSchema = z.array(
  z.object({
    day_of_week: z.number().int().min(0).max(6),
    is_working: z.boolean(),
    start_time: timeFieldSchema,
    end_time: timeFieldSchema,
    break_start: timeFieldSchema.nullable(),
    break_end: timeFieldSchema.nullable(),
  }),
);

export const queueTimeOffRowsSchema = z.array(
  z.object({
    starts_at: z.string(),
    ends_at: z.string(),
  }),
);

export const queueAppointmentRowsSchema = z.array(
  z.object({
    starts_at: z.string(),
    ends_at: z.string(),
    status: z.enum([
      'programada',
      'confirmada',
      'en_curso',
      'completada',
      'cancelada',
      'no_asistio',
    ]),
  }),
);


