import type { SupabaseClient } from '@supabase/supabase-js';
import { mapProfessionalQueueRpcResponse, type ProfessionalQueueResult } from '@/core';
import {
  lateAppointmentSchema,
  manualQueueEntrySchema,
  queueOffsetSchema,
  queueStatusSchema,
} from './professional-queue-controls-schema';

type RpcOutcome = {
  readonly data: unknown;
  readonly error: { readonly code?: string | null; readonly message?: string | null } | null;
};

function toResult(outcome: RpcOutcome): ProfessionalQueueResult {
  return mapProfessionalQueueRpcResponse(
    outcome.data,
    outcome.error ? { code: outcome.error.code ?? null, message: outcome.error.message } : null,
  );
}

/** T-025: in-person queue entry. Duplicate active phones the same day return `already_in_queue`. */
export async function submitManualQueueEntry(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<ProfessionalQueueResult> {
  const parsed = manualQueueEntrySchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }
  return toResult(
    await supabase.rpc('create_manual_queue_entry', {
      p_service_uuid: parsed.data.serviceUuid,
      p_customer_name: parsed.data.customerName,
      p_phone_e164: parsed.data.phone,
    }),
  );
}

/** T-027: shifts a waiting/called turn by a bounded number of minutes. */
export async function submitQueueOffset(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<ProfessionalQueueResult> {
  const parsed = queueOffsetSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }
  return toResult(
    await supabase.rpc('adjust_queue_entry_offset', {
      p_queue_uuid: parsed.data.queueUuid,
      p_delta_min: parsed.data.deltaMin,
    }),
  );
}

/** T-026: calls a waiting turn or marks it absent. */
export async function submitQueueStatus(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<ProfessionalQueueResult> {
  const parsed = queueStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }
  return toResult(
    await supabase.rpc('set_queue_entry_status', {
      p_queue_uuid: parsed.data.queueUuid,
      p_target_status: parsed.data.targetStatus,
    }),
  );
}

/** T-026: wait / move to queue / no-show for an appointment past its tolerance. */
export async function submitLateAppointmentResolution(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<ProfessionalQueueResult> {
  const parsed = lateAppointmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }
  return toResult(
    await supabase.rpc('resolve_late_appointment', {
      p_appointment_uuid: parsed.data.appointmentUuid,
      p_action: parsed.data.action,
    }),
  );
}
