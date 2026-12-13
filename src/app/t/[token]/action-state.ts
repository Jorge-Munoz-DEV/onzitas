import type { AppointmentActionErrorCode } from '@/core';

export interface AppointmentActionState {
  readonly status: 'idle' | 'success' | 'error';
  readonly code?: AppointmentActionErrorCode;
}

export const INITIAL_APPOINTMENT_ACTION_STATE: AppointmentActionState = { status: 'idle' };
