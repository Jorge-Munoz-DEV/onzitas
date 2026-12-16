import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  loadActiveProfessionalSession,
  submitFinishSession,
  submitSetSessionExtra,
  submitStartSession,
} from './professional-session';

const UUID = '11111111-2222-4333-8444-555555555555';
const SVC_1_UUID = 'aaaaaaaa-2222-4333-8444-555555555501';
const SVC_2_UUID = 'aaaaaaaa-2222-4333-8444-555555555502';

describe('professional session adapters (T-028 / T-029)', () => {
  it('validates inputs before calling start/finish/extra RPCs', async () => {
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
    expect(rpc).not.toHaveBeenCalled();
  });

  it('calls start_professional_session, set_professional_session_extra and finish_professional_session with expected args', async () => {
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
          receipt_uuid: SVC_1_UUID,
          subtotal_cop: 43000,
          ended_at: '2026-12-16T15:30:00Z',
          duration_sec: 1800,
          arrival_delay_sec: null,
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
      receiptUuid: SVC_1_UUID,
      subtotalCop: 43000,
      endedAt: '2026-12-16T15:30:00.000Z',
      durationSec: 1800,
      arrivalDelaySec: null,
    });
    expect(rpc).toHaveBeenNthCalledWith(3, 'finish_professional_session', {
      p_session_uuid: UUID,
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
});
