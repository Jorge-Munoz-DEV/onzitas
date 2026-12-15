import { describe, expect, it } from 'vitest';
import {
  agendaWorkingHoursRowsSchema,
  manualAppointmentSubmissionSchema,
  panelAppointmentStatusSubmissionSchema,
  rescheduleAppointmentSubmissionSchema,
} from './daily-agenda-schema';

describe('daily-agenda Zod schemas (T-020 / T-021)', () => {
  it('normalizes Postgres TIME strings (HH:MM:SS) into HH:MM', () => {
    const parsed = agendaWorkingHoursRowsSchema.safeParse([
      {
        day_of_week: 1,
        is_working: true,
        start_time: '09:00:00',
        end_time: '19:00:00',
        break_start: '12:00:00',
        break_end: '13:00:00',
      },
    ]);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data[0]).toEqual({
        day_of_week: 1,
        is_working: true,
        start_time: '09:00',
        end_time: '19:00',
        break_start: '12:00',
        break_end: '13:00',
      });
    }
  });

  it('validates manual appointment submissions and rejects duplicate service UUIDs', () => {
    const valid = manualAppointmentSubmissionSchema.safeParse({
      date: '2026-12-14',
      startTime: '10:30',
      serviceUuids: ['11111111-1111-4111-8111-111111111111'],
      customerName: '  Andrés Gómez  ',
      phone: '+57 310 555 4433',
    });
    expect(valid.success).toBe(true);

    const duplicated = manualAppointmentSubmissionSchema.safeParse({
      date: '2026-12-14',
      startTime: '10:30',
      serviceUuids: [
        '11111111-1111-4111-8111-111111111111',
        '11111111-1111-4111-8111-111111111111',
      ],
      customerName: 'Andrés Gómez',
      phone: '+573105554433',
    });
    expect(duplicated.success).toBe(false);

    const badDate = manualAppointmentSubmissionSchema.safeParse({
      date: '2026-02-31',
      startTime: '10:30',
      serviceUuids: ['11111111-1111-4111-8111-111111111111'],
      customerName: 'Andrés Gómez',
      phone: '+573105554433',
    });
    expect(badDate.success).toBe(false);
  });

  it('validates panel status transition and reschedule payloads strictly', () => {
    expect(
      panelAppointmentStatusSubmissionSchema.safeParse({
        appointmentUuid: '11111111-1111-4111-8111-111111111111',
        targetStatus: 'confirmada',
      }).success,
    ).toBe(true);

    // Rejects session-only or invalid statuses at the Zod boundary
    expect(
      panelAppointmentStatusSubmissionSchema.safeParse({
        appointmentUuid: '11111111-1111-4111-8111-111111111111',
        targetStatus: 'en_curso',
      }).success,
    ).toBe(false);

    expect(
      rescheduleAppointmentSubmissionSchema.safeParse({
        appointmentUuid: '11111111-1111-4111-8111-111111111111',
        date: '2026-12-15',
        startTime: '14:30',
      }).success,
    ).toBe(true);

    expect(
      rescheduleAppointmentSubmissionSchema.safeParse({
        appointmentUuid: 'not-a-uuid',
        date: '2026-12-15',
        startTime: '25:99',
      }).success,
    ).toBe(false);
  });
});
