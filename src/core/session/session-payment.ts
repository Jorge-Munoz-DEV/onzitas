export const QUICK_TIP_OPTIONS_COP = [0, 3000, 5000, 10000] as const;

export const RECEIPT_STATUSES = ['pendiente', 'confirmado_recibido'] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];

export const PAYMENT_CONFIRMATION_ERROR_CODES = [
  'invalid_input',
  'not_found',
  'payment_already_confirmed',
  'payment_method_unavailable',
  'unauthorized',
  'unavailable',
  'upstream_error',
] as const;

export type PaymentConfirmationErrorCode = (typeof PAYMENT_CONFIRMATION_ERROR_CODES)[number];

export interface PaymentMethodChoice {
  readonly code: string;
  readonly label: string;
  readonly sortOrder: number;
}

export type ConfirmPaymentResult =
  | {
      readonly ok: true;
      readonly receiptUuid: string;
      readonly status: 'confirmado_recibido';
      readonly paymentMethodCode: string;
      readonly amountCop: number;
      readonly tipCop: number;
      readonly totalPaidCop: number;
      readonly confirmedAt: string;
    }
  | { readonly ok: false; readonly code: PaymentConfirmationErrorCode };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownPaymentErrorCode(value: unknown): value is PaymentConfirmationErrorCode {
  return (
    typeof value === 'string' &&
    (PAYMENT_CONFIRMATION_ERROR_CODES as readonly string[]).includes(value)
  );
}

/**
 * Computes integer COP total (`amountCop + tipCop`), validating non-negative integers.
 */
export function computeTotalPaidCop(amountCop: number, tipCop: number): number {
  const safeAmount = Number.isInteger(amountCop) && amountCop >= 0 ? amountCop : 0;
  const safeTip = Number.isInteger(tipCop) && tipCop >= 0 ? tipCop : 0;
  return safeAmount + safeTip;
}

/**
 * Picks the default active payment method by lowest `sortOrder` so payment
 * confirmation can succeed without extra taps when the default method applies.
 */
export function resolveDefaultPaymentMethodCode(
  methods: readonly PaymentMethodChoice[],
): string | null {
  if (methods.length === 0) {
    return null;
  }
  const sorted = methods.slice().sort((left, right) => left.sortOrder - right.sortOrder);
  return sorted[0]?.code ?? null;
}

/**
 * Maps raw output from `confirm_professional_payment` without leaking SQL details.
 */
export function mapConfirmPaymentRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): ConfirmPaymentResult {
  if (rpcError) {
    if (rpcError.code === '28000' || rpcError.code === '42501') {
      return { ok: false, code: 'unauthorized' };
    }
    if (rpcError.code === '22023') {
      return { ok: false, code: 'invalid_input' };
    }
    return { ok: false, code: 'upstream_error' };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownPaymentErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  const receiptUuid = payload.receipt_uuid;
  const status = payload.status;
  const paymentMethodCode = payload.payment_method_code;
  const amountCop = payload.amount_cop;
  const tipCop = payload.tip_cop;
  const totalPaidCop = payload.total_paid_cop;
  const confirmedAt = payload.confirmed_at;

  if (
    typeof receiptUuid !== 'string' ||
    !UUID_PATTERN.test(receiptUuid) ||
    status !== 'confirmado_recibido' ||
    typeof paymentMethodCode !== 'string' ||
    paymentMethodCode.trim().length === 0 ||
    typeof amountCop !== 'number' ||
    !Number.isInteger(amountCop) ||
    amountCop < 0 ||
    typeof tipCop !== 'number' ||
    !Number.isInteger(tipCop) ||
    tipCop < 0 ||
    typeof totalPaidCop !== 'number' ||
    !Number.isInteger(totalPaidCop) ||
    totalPaidCop < 0 ||
    typeof confirmedAt !== 'string' ||
    !Number.isFinite(Date.parse(confirmedAt))
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    receiptUuid,
    status,
    paymentMethodCode,
    amountCop,
    tipCop,
    totalPaidCop,
    confirmedAt: new Date(Date.parse(confirmedAt)).toISOString(),
  };
}
