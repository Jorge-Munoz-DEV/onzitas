import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  loadActiveProfessionalSession,
  loadLatestPendingReceiptBanner,
  loadProfessionalReceipt,
  submitConfirmPayment,
  submitFinishSession,
  submitSetSessionExtra,
  submitStartSession,
} from './professional-session';

const UUID = '11111111-2222-4333-8444-555555555555';
const SVC_1_UUID = 'aaaaaaaa-2222-4333-8444-555555555501';
const SVC_2_UUID = 'aaaaaaaa-2222-4333-8444-555555555502';
const RECEIPT_UUID = '33333333-2222-4333-8444-555555555555';

describe('professional session adapters (T-028 / T-029 / T-031)', () => {
  it('validates inputs before calling start/finish/extra/payment RPCs', async () => {
    const rpc = vi.fn();
    const client = { rpc } as unknown as SupabaseClient;

    await expect(
      submitStartSession(client, { sourceType: 'invalid', sourceUuid: UUID }),
    ).resolves.toEqual({ ok: false, code: 'invalid_input' });
    await expect(submitFinishSession(client, { sessionUuid: 'bad' })).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    await expect(
      submitSetSessionExtra(client, {
        sessionUuid: UUID,
        serviceUuid: 'bad',
        included: true,
      }),
    ).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    await expect(
      submitConfirmPayment(client, {
        receiptUuid: RECEIPT_UUID,
        paymentMethodCode: '',
        amountCop: -1,
        tipCop: 0,
      }),
    ).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('calls session and payment RPCs with expected args', async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          ok: true,
          session_uuid: UUID,
          started_at: '2026-12-16T15:00:00Z',
          target_duration_min: 45,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          session_uuid: UUID,
          service_uuid: SVC_2_UUID,
          included: true,
          subtotal_cop: 43000,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          session_uuid: UUID,
          receipt_uuid: RECEIPT_UUID,
          subtotal_cop: 43000,
          ended_at: '2026-12-16T15:30:00Z',
          duration_sec: 1800,
          arrival_delay_sec: null,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          receipt_uuid: RECEIPT_UUID,
          status: 'confirmado_recibido',
          payment_method_code: 'nequi',
          amount_cop: 43000,
          tip_cop: 5000,
          total_paid_cop: 48000,
          confirmed_at: '2026-12-16T15:31:00Z',
        },
        error: null,
      });
    const client = { rpc } as unknown as SupabaseClient;

    await expect(
      submitStartSession(client, { sourceType: 'queue_entry', sourceUuid: UUID }),
    ).resolves.toEqual({
      ok: true,
      sessionUuid: UUID,
      startedAt: '2026-12-16T15:00:00.000Z',
      targetDurationMin: 45,
    });
    expect(rpc).toHaveBeenNthCalledWith(1, 'start_professional_session', {
      p_source_type: 'queue_entry',
      p_source_uuid: UUID,
    });

    await expect(
      submitSetSessionExtra(client, {
        sessionUuid: UUID,
        serviceUuid: SVC_2_UUID,
        included: true,
      }),
    ).resolves.toEqual({
      ok: true,
      sessionUuid: UUID,
      serviceUuid: SVC_2_UUID,
      included: true,
      subtotalCop: 43000,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'set_professional_session_extra', {
      p_session_uuid: UUID,
      p_service_uuid: SVC_2_UUID,
      p_included: true,
    });

    await expect(submitFinishSession(client, { sessionUuid: UUID })).resolves.toEqual({
      ok: true,
      sessionUuid: UUID,
      receiptUuid: RECEIPT_UUID,
      subtotalCop: 43000,
      endedAt: '2026-12-16T15:30:00.000Z',
      durationSec: 1800,
      arrivalDelaySec: null,
    });
    expect(rpc).toHaveBeenNthCalledWith(3, 'finish_professional_session', {
      p_session_uuid: UUID,
    });

    await expect(
      submitConfirmPayment(client, {
        receiptUuid: RECEIPT_UUID,
        paymentMethodCode: 'nequi',
        amountCop: 43000,
        tipCop: 5000,
      }),
    ).resolves.toEqual({
      ok: true,
      receiptUuid: RECEIPT_UUID,
      status: 'confirmado_recibido',
      paymentMethodCode: 'nequi',
      amountCop: 43000,
      tipCop: 5000,
      totalPaidCop: 48000,
      confirmedAt: '2026-12-16T15:31:00.000Z',
    });
    expect(rpc).toHaveBeenNthCalledWith(4, 'confirm_professional_payment', {
      p_receipt_uuid: RECEIPT_UUID,
      p_payment_method_code: 'nequi',
      p_amount_cop: 43000,
      p_tip_cop: 5000,
    });
  });

  it('loads active session with extra options and without exposing sequential ids', async () => {
    const sessionBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: 999,
          uuid: UUID,
          customer_id: 55,
          appointment_id: null,
          queue_entry_id: 77,
          started_at: '2026-12-16T15:00:00.000Z',
          target_duration_min: 45,
        },
        error: null,
      }),
    };
    const customerBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { full_name: 'Carlos Cliente' },
        error: null,
      }),
    };
    const itemsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          {
            id: 10,
            service_id: 101,
            service_name_snapshot: 'Servicio Uno',
            unit_price_cop: 28000,
            planned_duration_min: 30,
            quantity: 1,
            is_extra: false,
          },
        ],
        error: null,
      }),
    };
    const servicesBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
    };
    servicesBuilder.order
      .mockReturnValueOnce(servicesBuilder)
      .mockResolvedValueOnce({
        data: [
          {
            id: 101,
            uuid: SVC_1_UUID,
            name: 'Servicio Uno',
            price_cop: 28000,
            duration_min: 30,
            is_active: true,
            sort_order: 0,
          },
          {
            id: 102,
            uuid: SVC_2_UUID,
            name: 'Adicional Dos',
            price_cop: 15000,
            duration_min: 15,
            is_active: true,
            sort_order: 1,
          },
        ],
        error: null,
      });

    const from = vi.fn((table: string) => {
      if (table === 'sessions') return sessionBuilder;
      if (table === 'customers') return customerBuilder;
      if (table === 'session_items') return itemsBuilder;
      if (table === 'services') return servicesBuilder;
      throw new Error(`Unexpected table ${table}`);
    });
    const client = { from } as unknown as SupabaseClient;

    const loaded = await loadActiveProfessionalSession(client, {
      businessId: 1,
      professionalId: 2,
    });

    expect(loaded).toEqual({
      uuid: UUID,
      startedAt: '2026-12-16T15:00:00.000Z',
      targetDurationMin: 45,
      sourceType: 'queue_entry',
      customerName: 'Carlos Cliente',
      items: [
        {
          index: 0,
          serviceUuid: SVC_1_UUID,
          serviceName: 'Servicio Uno',
          unitPriceCop: 28000,
          plannedDurationMin: 30,
          quantity: 1,
          isExtra: false,
        },
      ],
      extraOptions: [
        {
          serviceUuid: SVC_2_UUID,
          name: 'Adicional Dos',
          priceCop: 15000,
          durationMin: 15,
          isSelected: false,
        },
      ],
      subtotalCop: 28000,
    });
    expect(JSON.stringify(loaded)).not.toContain('999');
    expect(JSON.stringify(loaded)).not.toContain('101');
    expect(JSON.stringify(loaded)).not.toContain('102');
  });

  it('loads receipt detail with active payment methods and no sequential ids', async () => {
    const receiptBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: 888,
          uuid: RECEIPT_UUID,
          session_id: 777,
          customer_id: 55,
          subtotal_cop: 43000,
          status: 'pendiente',
        },
        error: null,
      }),
    };
    const sessionBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { duration_sec: 1500 },
        error: null,
      }),
    };
    const customerBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { full_name: 'Sofía Recibo' },
        error: null,
      }),
    };
    const itemsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          {
            id: 10,
            service_id: 101,
            service_name_snapshot: 'Servicio Uno',
            unit_price_cop: 28000,
            planned_duration_min: 30,
            quantity: 1,
            is_extra: false,
          },
          {
            id: 11,
            service_id: 102,
            service_name_snapshot: 'Adicional Dos',
            unit_price_cop: 15000,
            planned_duration_min: 15,
            quantity: 1,
            is_extra: true,
          },
        ],
        error: null,
      }),
    };
    const methodsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
    };
    methodsBuilder.order.mockReturnValueOnce(methodsBuilder).mockResolvedValueOnce({
      data: [
        { id: 301, code: 'cash', label: 'Efectivo', is_active: true, sort_order: 0 },
        { id: 302, code: 'nequi', label: 'Nequi', is_active: true, sort_order: 1 },
        { id: 303, code: 'bre_b', label: 'Llave Bre-B', is_active: false, sort_order: 4 },
      ],
      error: null,
    });
    const paymentsBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };

    const from = vi.fn((table: string) => {
      if (table === 'receipts') return receiptBuilder;
      if (table === 'sessions') return sessionBuilder;
      if (table === 'customers') return customerBuilder;
      if (table === 'session_items') return itemsBuilder;
      if (table === 'payment_methods') return methodsBuilder;
      if (table === 'payments') return paymentsBuilder;
      throw new Error(`Unexpected table ${table}`);
    });
    const client = { from } as unknown as SupabaseClient;

    const loaded = await loadProfessionalReceipt(
      client,
      { businessId: 1, professionalId: 2 },
      RECEIPT_UUID,
    );

    expect(loaded).toEqual({
      uuid: RECEIPT_UUID,
      status: 'pendiente',
      subtotalCop: 43000,
      durationSec: 1500,
      customerName: 'Sofía Recibo',
      items: [
        {
          index: 0,
          serviceName: 'Servicio Uno',
          unitPriceCop: 28000,
          plannedDurationMin: 30,
          quantity: 1,
          isExtra: false,
        },
        {
          index: 1,
          serviceName: 'Adicional Dos',
          unitPriceCop: 15000,
          plannedDurationMin: 15,
          quantity: 1,
          isExtra: true,
        },
      ],
      paymentMethods: [
        { code: 'cash', label: 'Efectivo', sortOrder: 0 },
        { code: 'nequi', label: 'Nequi', sortOrder: 1 },
      ],
      payment: null,
    });
    expect(JSON.stringify(loaded)).not.toContain('888');
    expect(JSON.stringify(loaded)).not.toContain('777');
    expect(JSON.stringify(loaded)).not.toContain('301');
  });

  it('loads latest pending receipt banner without exposing sequential ids', async () => {
    const receiptBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          uuid: RECEIPT_UUID,
          customer_id: 654321,
          subtotal_cop: 40000,
        },
        error: null,
      }),
    };
    const customerBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: { full_name: 'Camila Pendiente' },
        error: null,
      }),
    };
    const from = vi.fn((table: string) => {
      if (table === 'receipts') return receiptBuilder;
      if (table === 'customers') return customerBuilder;
      throw new Error(`Unexpected table ${table}`);
    });
    const client = { from } as unknown as SupabaseClient;

    const banner = await loadLatestPendingReceiptBanner(client, {
      businessId: 1,
      professionalId: 2,
    });

    expect(banner).toEqual({
      uuid: RECEIPT_UUID,
      customerName: 'Camila Pendiente',
      subtotalCop: 40000,
    });
    expect(JSON.stringify(banner)).not.toContain('654321');
  });
});
