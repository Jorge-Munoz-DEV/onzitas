import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildSessionExtraOptions,
  computeSessionSubtotalCop,
  computeTotalPaidCop,
  mapConfirmPaymentRpcResponse,
  mapFinishSessionRpcResponse,
  mapSetSessionExtraRpcResponse,
  mapStartSessionRpcResponse,
  type ConfirmPaymentResult,
  type PaymentMethodChoice,
  type ReceiptStatus,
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
  confirmPaymentInputSchema,
  finishSessionInputSchema,
  pendingReceiptRowSchema,
  receiptDetailRowSchema,
  receiptPaymentMethodRowsSchema,
  receiptPaymentRowSchema,
  receiptSessionRowSchema,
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

export interface ProfessionalReceiptPaymentView {
  readonly paymentMethodCode: string;
  readonly paymentMethodLabel: string;
  readonly amountCop: number;
  readonly tipCop: number;
  readonly totalPaidCop: number;
  readonly confirmedAt: string;
}

export interface ProfessionalReceiptView {
  readonly uuid: string;
  readonly status: ReceiptStatus;
  readonly subtotalCop: number;
  readonly durationSec: number | null;
  readonly customerName: string;
  readonly items: readonly {
    readonly index: number;
    readonly serviceName: string;
    readonly unitPriceCop: number;
    readonly plannedDurationMin: number;
    readonly quantity: number;
    readonly isExtra: boolean;
  }[];
  readonly paymentMethods: readonly PaymentMethodChoice[];
  readonly payment: ProfessionalReceiptPaymentView | null;
}

export interface PendingReceiptBannerView {
  readonly uuid: string;
  readonly customerName: string;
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

export async function loadProfessionalReceipt(
  supabase: SupabaseClient,
  tenant: { readonly businessId: number; readonly professionalId: number },
  receiptUuid: string,
): Promise<ProfessionalReceiptView | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receiptUuid)) {
    return null;
  }

  const receiptRes = await supabase
    .from('receipts')
    .select('id, uuid, session_id, customer_id, subtotal_cop, status')
    .eq('uuid', receiptUuid)
    .eq('business_id', tenant.businessId)
    .eq('professional_id', tenant.professionalId)
    .maybeSingle();

  const parsedReceipt = receiptRes.error
    ? null
    : receiptDetailRowSchema.safeParse(receiptRes.data);
  if (!parsedReceipt?.success) {
    throw new Error('No se pudo consultar el recibo.');
  }
  const receipt = parsedReceipt.data;
  if (!receipt) {
    return null;
  }

  const [sessionRes, customerRes, itemsRes, methodsRes, paymentRes] = await Promise.all([
    supabase
      .from('sessions')
      .select('duration_sec')
      .eq('id', receipt.session_id)
      .eq('business_id', tenant.businessId)
      .single(),
    supabase
      .from('customers')
      .select('full_name')
      .eq('business_id', tenant.businessId)
      .eq('id', receipt.customer_id)
      .single(),
    supabase
      .from('session_items')
      .select(
        'id, service_id, service_name_snapshot, unit_price_cop, planned_duration_min, quantity, is_extra',
      )
      .eq('session_id', receipt.session_id)
      .order('id', { ascending: true }),
    supabase
      .from('payment_methods')
      .select('id, code, label, is_active, sort_order')
      .eq('business_id', tenant.businessId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('payments')
      .select('payment_method_id, amount_cop, tip_cop, confirmed_at')
      .eq('receipt_id', receipt.id)
      .eq('business_id', tenant.businessId)
      .maybeSingle(),
  ]);

  const parsedSession = sessionRes.error ? null : receiptSessionRowSchema.safeParse(sessionRes.data);
  const parsedCustomer = customerRes.error
    ? null
    : activeSessionCustomerRowSchema.safeParse(customerRes.data);
  const parsedItems = itemsRes.error ? null : activeSessionItemRowsSchema.safeParse(itemsRes.data);
  const parsedMethods = methodsRes.error
    ? null
    : receiptPaymentMethodRowsSchema.safeParse(methodsRes.data);
  const parsedPayment = paymentRes.error
    ? null
    : receiptPaymentRowSchema.safeParse(paymentRes.data);

  if (
    !parsedSession?.success ||
    !parsedCustomer?.success ||
    !parsedItems?.success ||
    !parsedMethods?.success ||
    !parsedPayment?.success
  ) {
    throw new Error('No se pudo cargar el detalle del recibo.');
  }

  const methodById = new Map<number, { readonly code: string; readonly label: string }>();
  const activePaymentMethods: PaymentMethodChoice[] = [];
  for (const method of parsedMethods.data) {
    methodById.set(method.id, { code: method.code, label: method.label });
    if (method.is_active) {
      activePaymentMethods.push({
        code: method.code,
        label: method.label,
        sortOrder: method.sort_order,
      });
    }
  }

  let paymentView: ProfessionalReceiptPaymentView | null = null;
  if (parsedPayment.data) {
    const methodInfo = methodById.get(parsedPayment.data.payment_method_id);
    paymentView = {
      paymentMethodCode: methodInfo?.code ?? '',
      paymentMethodLabel: methodInfo?.label ?? '',
      amountCop: parsedPayment.data.amount_cop,
      tipCop: parsedPayment.data.tip_cop,
      totalPaidCop: computeTotalPaidCop(parsedPayment.data.amount_cop, parsedPayment.data.tip_cop),
      confirmedAt: parsedPayment.data.confirmed_at,
    };
  }

  return {
    uuid: receipt.uuid,
    status: receipt.status,
    subtotalCop: receipt.subtotal_cop,
    durationSec: parsedSession.data.duration_sec,
    customerName: parsedCustomer.data.full_name,
    items: parsedItems.data.map((item, index) => ({
      index,
      serviceName: item.service_name_snapshot,
      unitPriceCop: item.unit_price_cop,
      plannedDurationMin: item.planned_duration_min,
      quantity: item.quantity,
      isExtra: item.is_extra,
    })),
    paymentMethods: activePaymentMethods,
    payment: paymentView,
  };
}

export async function loadLatestPendingReceiptBanner(
  supabase: SupabaseClient,
  tenant: { readonly businessId: number; readonly professionalId: number },
): Promise<PendingReceiptBannerView | null> {
  const receiptRes = await supabase
    .from('receipts')
    .select('uuid, customer_id, subtotal_cop')
    .eq('business_id', tenant.businessId)
    .eq('professional_id', tenant.professionalId)
    .eq('status', 'pendiente')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  const parsedReceipt = receiptRes.error
    ? null
    : pendingReceiptRowSchema.safeParse(receiptRes.data);
  if (!parsedReceipt?.success) {
    throw new Error('No se pudo consultar los recibos pendientes.');
  }
  const receipt = parsedReceipt.data;
  if (!receipt) {
    return null;
  }

  const customerRes = await supabase
    .from('customers')
    .select('full_name')
    .eq('business_id', tenant.businessId)
    .eq('id', receipt.customer_id)
    .single();

  const parsedCustomer = customerRes.error
    ? null
    : activeSessionCustomerRowSchema.safeParse(customerRes.data);
  if (!parsedCustomer?.success) {
    throw new Error('No se pudo cargar el cliente del recibo pendiente.');
  }

  return {
    uuid: receipt.uuid,
    customerName: parsedCustomer.data.full_name,
    subtotalCop: receipt.subtotal_cop,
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

export async function submitConfirmPayment(
  supabase: SupabaseClient,
  rawInput: unknown,
): Promise<ConfirmPaymentResult> {
  const parsed = confirmPaymentInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, code: 'invalid_input' };
  }

  const { data, error } = await supabase.rpc('confirm_professional_payment', {
    p_receipt_uuid: parsed.data.receiptUuid,
    p_payment_method_code: parsed.data.paymentMethodCode,
    p_amount_cop: parsed.data.amountCop,
    p_tip_cop: parsed.data.tipCop,
  });

  return mapConfirmPaymentRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}
