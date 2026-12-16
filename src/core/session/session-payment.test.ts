import { describe, expect, it } from 'vitest';
import {
  computeTotalPaidCop,
  mapConfirmPaymentRpcResponse,
  QUICK_TIP_OPTIONS_COP,
  resolveDefaultPaymentMethodCode,
} from './session-payment';

const RECEIPT_UUID = '33333333-4444-4555-8666-777777777777';

describe('session payment pure rules (T-031)', () => {
  it('computes integer COP totals and resolves default payment method by sortOrder', () => {
    expect(QUICK_TIP_OPTIONS_COP).toEqual([0, 3000, 5000, 10000]);
    expect(computeTotalPaidCop(35000, 5000)).toBe(40000);
    expect(computeTotalPaidCop(35000, -100)).toBe(35000);

    expect(resolveDefaultPaymentMethodCode([])).toBeNull();
    expect(
      resolveDefaultPaymentMethodCode([
        { code: 'nequi', label: 'Nequi', sortOrder: 2 },
        { code: 'cash', label: 'Efectivo', sortOrder: 0 },
      ]),
    ).toBe('cash');
  });

  it('maps confirm_professional_payment RPC responses cleanly', () => {
    expect(
      mapConfirmPaymentRpcResponse({
        ok: true,
        receipt_uuid: RECEIPT_UUID,
        status: 'confirmado_recibido',
        payment_method_code: 'nequi',
        amount_cop: 40000,
        tip_cop: 5000,
        total_paid_cop: 45000,
        confirmed_at: '2026-12-16T18:00:00+00:00',
      }),
    ).toEqual({
      ok: true,
      receiptUuid: RECEIPT_UUID,
      status: 'confirmado_recibido',
      paymentMethodCode: 'nequi',
      amountCop: 40000,
      tipCop: 5000,
      totalPaidCop: 45000,
      confirmedAt: '2026-12-16T18:00:00.000Z',
    });

    expect(
      mapConfirmPaymentRpcResponse({ ok: false, code: 'payment_already_confirmed' }),
    ).toEqual({
      ok: false,
      code: 'payment_already_confirmed',
    });
    expect(mapConfirmPaymentRpcResponse(null, { code: '28000', message: 'auth' })).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(
      mapConfirmPaymentRpcResponse({ ok: true, receipt_uuid: 'bad' }),
    ).toEqual({ ok: false, code: 'upstream_error' });
  });
});
