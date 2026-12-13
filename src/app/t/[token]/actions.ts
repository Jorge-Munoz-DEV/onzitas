'use server';

import { revalidatePath } from 'next/cache';
import {
  cancelAppointmentByToken,
  confirmAppointmentAttendance,
} from '@/adapters/booking/appointment-token';
import { appointmentTokenSchema } from '@/adapters/booking/appointment-token-schema';
import type { AppointmentActionResult } from '@/core';
import type { AppointmentActionState } from './action-state';

/**
 * Server Actions for `/t/{token}`. The token is re-validated on the server and
 * the page path is revalidated so the server-rendered status badge stays truthful.
 */
export async function confirmAttendanceAction(token: string): Promise<AppointmentActionState> {
  const parsed = appointmentTokenSchema.safeParse(token);
  if (!parsed.success) {
    return { status: 'error', code: 'invalid_input' };
  }

  const result: AppointmentActionResult = await confirmAppointmentAttendance(parsed.data);
  if (!result.ok) {
    return { status: 'error', code: result.code };
  }

  revalidatePath(`/t/${parsed.data}`);
  return { status: 'success' };
}

export async function cancelAppointmentAction(token: string): Promise<AppointmentActionState> {
  const parsed = appointmentTokenSchema.safeParse(token);
  if (!parsed.success) {
    return { status: 'error', code: 'invalid_input' };
  }

  const result: AppointmentActionResult = await cancelAppointmentByToken(parsed.data);
  if (!result.ok) {
    return { status: 'error', code: result.code };
  }

  revalidatePath(`/t/${parsed.data}`);
  return { status: 'success' };
}
