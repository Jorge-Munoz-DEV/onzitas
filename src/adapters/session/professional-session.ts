import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildSessionExtraOptions,
  computeSessionSubtotalCop,
  mapFinishSessionRpcResponse,
  mapSetSessionExtraRpcResponse,
  mapStartSessionRpcResponse,
  type SessionCatalogService,
  type SessionExtraOption,
  type SessionFinishResult,
  type SessionLineItem,
  type SessionSourceType,
  type SessionStartResult,
  type SetSessionExtraResult,
} from '@/core';
import {
  activeSessionCustomerRowSchema,
  activeSessionDetailRowSchema,
  activeSessionItemRowsSchema,
  activeSessionServiceRowsSchema,
  finishSessionInputSchema,
  setSessionExtraInputSchema,
  startSessionInputSchema,
} from './session-schema';

export interface ActiveSessionItemView extends SessionLineItem {
  readonly index: number;
}

export interface ActiveProfessionalSessionView {
  readonly uuid: string;
  readonly startedAt: string;
  readonly targetDurationMin: number;
  readonly sourceType: SessionSourceType;
  readonly customerName: string;
  readonly items: readonly ActiveSessionItemView[];
  readonly extraOptions: readonly SessionExtraOption[];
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

  const [customerRes, itemsRes, servicesRes] = await Promise.all([
    supabase
      .from('customers')
      .select('full_name')
      .eq('business_id', tenant.businessId)
      .eq('id', session.customer_id)
      .single(),
    supabase
      .from('session_items')
      .select(
        'id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra',
      )
      .eq('session_id', session.id)
      .order('id', { ascending: true }),
    supabase
      .from('services')
      .select('id, uuid, name, price_cop, duration_min, is_active, sort_order')
      .eq('business_id', tenant.businessId)
      .eq('professional_id', tenant.professionalId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
  ]);

  const parsedCustomer = customerRes.error
    ? null
    : activeSessionCustomerRowSchema.safeParse(customerRes.data);
  const parsedItems = itemsRes.error
    ? null
    : activeSessionItemRowsSchema.safeParse(itemsRes.data);
  const parsedServices = servicesRes.error
    ? null
    : activeSessionServiceRowsSchema.safeParse(servicesRes.data);
  if (!parsedCustomer?.success || !parsedItems?.success || !parsedServices?.success) {
    throw new Error('No se pudo cargar el detalle de la sesión en curso.');
  }

  const serviceUuidById = new Map<number, string>();
  const catalogServices: SessionCatalogService[] = [];
  for (const row of parsedServices.data) {
    serviceUuidById.set(row.id, row.uuid);
    catalogServices.push({
      uuid: row.uuid,
      name: row.name,
      priceCop: row.price_cop,
      durationMin: row.duration_min,
      isActive: row.is_active,
      sortOrder: row.sort_order,
    });
  }

  const items: ActiveSessionItemView[] = parsedItems.data.map((item, index) => ({
    index,
    serviceUuid: item.service_id !== null ? (serviceUuidById.get(item.service_id) ?? null) : null,
    serviceName: item.service_name_snapshot,
    unitPriceCop: item.unit_price_cop,
    plannedDurationMin: item.planned_duration_min,
    quantity: item.quantity,
    isExtra: item.is_extra,
  }));

  const extraOptions = buildSessionExtraOptions(catalogServices, items);
  const subtotalCop = computeSessionSubtotalCop(items);

  return {
    uuid: session.uuid,
    startedAt: session.started_at,
    targetDurationMin: session.target_duration_min,
    sourceType: session.appointment_id !== null ? 'appointment' : 'queue_entry',
    customerName: parsedCustomer.data.full_name,
    items,
    extraOptions,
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

export async function submitSetSessionExtra(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<SetSessionExtraResult> {
  const parsed = setSessionExtraInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('set_professional_session_extra', {
    p_session_uuid: parsed.data.sessionUuid,
    p_service_uuid: parsed.data.serviceUuid,
    p_included: parsed.data.included,
  });

  return mapSetSessionExtraRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}
