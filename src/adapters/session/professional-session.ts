import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  mapFinishSessionRpcResponse,
  mapStartSessionRpcResponse,
  type SessionFinishResult,
  type SessionSourceType,
  type SessionStartResult,
} from '@/core';
import {
  activeSessionCustomerRowSchema,
  activeSessionDetailRowSchema,
  activeSessionItemRowsSchema,
  finishSessionInputSchema,
  startSessionInputSchema,
} from './session-schema';

export interface ActiveSessionItemView {
  readonly index: number;
  readonly serviceName: string;
  readonly unitPriceCop: number;
  readonly plannedDurationMin: number;
  readonly quantity: number;
  readonly isExtra: boolean;
}

export interface ActiveProfessionalSessionView {
  readonly uuid: string;
  readonly startedAt: string;
  readonly targetDurationMin: number;
  readonly sourceType: SessionSourceType;
  readonly customerName: string;
  readonly items: readonly ActiveSessionItemView[];
  readonly subtotalCop: number;
}

export async function loadActiveProfessionalSession(
  supabase: SupabaseClient,
  tenant: { readonly businessId: number; readonly professionalId: number },
): Promise<ActiveProfessionalSessionView | null> {
  const sessionRes = await supabase
    .from('sessions')
    .select('id, uuid, customer_id, appointment_id, queue_entry_id, started_at, target_duration_min')
    .eq('business_id', tenant.businessId)
    .eq('professional_id', tenant.professionalId)
    .is('ended_at', null)
    .maybeSingle();

  const parsedSession = sessionRes.error
    ? null
    : activeSessionDetailRowSchema.safeParse(sessionRes.data);
  if (!parsedSession?.success) {
    throw new Error('No se pudo consultar la sesión en curso.');
  }
  const session = parsedSession.data;
  if (!session) {
    return null;
  }

  const [customerRes, itemsRes] = await Promise.all([
    supabase
      .from('customers')
      .select('full_name')
      .eq('business_id', tenant.businessId)
      .eq('id', session.customer_id)
      .single(),
    supabase
      .from('session_items')
      .select('id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra')
      .eq('session_id', session.id)
      .order('id', { ascending: true }),
  ]);

  const parsedCustomer = customerRes.error
    ? null
    : activeSessionCustomerRowSchema.safeParse(customerRes.data);
  const parsedItems = itemsRes.error
    ? null
    : activeSessionItemRowsSchema.safeParse(itemsRes.data);
  if (!parsedCustomer?.success || !parsedItems?.success) {
    throw new Error('No se pudo cargar el detalle de la sesión en curso.');
  }

  const items: ActiveSessionItemView[] = parsedItems.data.map((item, index) => ({
    index,
    serviceName: item.service_name_snapshot,
    unitPriceCop: item.unit_price_cop,
    plannedDurationMin: item.planned_duration_min,
    quantity: item.quantity,
    isExtra: item.is_extra,
  }));

  const subtotalCop = items.reduce((sum, item) => sum + item.unitPriceCop * item.quantity, 0);

  return {
    uuid: session.uuid,
    startedAt: session.started_at,
    targetDurationMin: session.target_duration_min,
    sourceType: session.appointment_id !== null ? 'appointment' : 'queue_entry',
    customerName: parsedCustomer.data.full_name,
    items,
    subtotalCop,
  };
}

export async function submitStartSession(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<SessionStartResult> {
  const parsed = startSessionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('start_professional_session', {
    p_source_type: parsed.data.sourceType,
    p_source_uuid: parsed.data.sourceUuid,
  });

  return mapStartSessionRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}

export async function submitFinishSession(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<SessionFinishResult> {
  const parsed = finishSessionInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('finish_professional_session', {
    p_session_uuid: parsed.data.sessionUuid,
  });

  return mapFinishSessionRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}
