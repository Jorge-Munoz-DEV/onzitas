import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  cancelAppointmentByToken,
  confirmAppointmentAttendance,
  getPublicTokenStatus,
} from './appointment-token';

const VALID_TOKEN = 'a'.repeat(32);

function makeFakeSupabase(payload: unknown, error: { code?: string; message: string } | null = null) {
  const rpc = vi.fn().mockResolvedValue({ data: payload, error });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

describe('appointment-token adapter (T-019)', () => {
  it('rejects malformed tokens before calling Supabase', async () => {
    const { client, rpc } = makeFakeSupabase(null);

    await expect(getPublicTokenStatus('short', { supabase: client })).resolves.toEqual({
      ok: false,
      code: 'invalid_token',
    });
    await expect(confirmAppointmentAttendance('UPPERCASE'.repeat(4), { supabase: client })).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    await expect(cancelAppointmentByToken('bad-token', { supabase: client })).resolves.toEqual({
      ok: false,
      code: 'invalid_input',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('maps get_token_status appointment payloads with canonical UTC timestamps', async () => {
    const { client, rpc } = makeFakeSupabase({
      type: 'appointment',
      uuid: '11111111-2222-4333-8444-555555555555',
      status: 'programada',
      starts_at: '2026-12-14T10:30:00-05:00',
      ends_at: '2026-12-14T11:15:00-05:00',
      total_price_cop: 35000,
      total_duration_min: 45,
      cancelled_at: null,
      cancellation_source: null,
      customer_name: 'Camila',
      business: {
        name: 'Estudio Norte',
        slug: 'estudio-norte',
        vertical: 'demo_minimal',
        timezone: 'America/Bogota',
        address: 'Calle 85 # 15-20',
        lat: 4.67,
        lng: -74.05,
      },
      professional: {
        display_name: 'Especialista Norte',
      },
      services: [
        {
          name: 'Servicio principal',
          price_cop: 35000,
          duration_min: 45,
        },
      ],
    });

    const result = await getPublicTokenStatus(`  ${VALID_TOKEN}  `, { supabase: client });
    expect(rpc).toHaveBeenCalledWith('get_token_status', { p_access_token: VALID_TOKEN });
    expect(result).toEqual({
      ok: true,
      view: {
        type: 'appointment',
        uuid: '11111111-2222-4333-8444-555555555555',
        status: 'programada',
        startsAt: '2026-12-14T15:30:00.000Z',
        endsAt: '2026-12-14T16:15:00.000Z',
        totalPriceCop: 35000,
        totalDurationMin: 45,
        cancelledAt: null,
        cancellationSource: null,
        customerName: 'Camila',
        business: {
          name: 'Estudio Norte',
          slug: 'estudio-norte',
          vertical: 'demo_minimal',
          timezone: 'America/Bogota',
          address: 'Calle 85 # 15-20',
          lat: 4.67,
          lng: -74.05,
        },
        professionalDisplayName: 'Especialista Norte',
        services: [{ name: 'Servicio principal', priceCop: 35000, durationMin: 45 }],
      },
    });
  });

  it('returns not_found on null RPC response and sanitizes RPC errors', async () => {
    const empty = makeFakeSupabase(null);
    await expect(getPublicTokenStatus(VALID_TOKEN, { supabase: empty.client })).resolves.toEqual({
      ok: false,
      code: 'not_found',
    });

    const failing = makeFakeSupabase(null, { code: 'XX000', message: 'internal detail' });
    await expect(getPublicTokenStatus(VALID_TOKEN, { supabase: failing.client })).resolves.toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });

  it('delegates confirm_appointment and cancel_appointment RPCs and maps domain responses', async () => {
    const confirmDb = makeFakeSupabase({ ok: true, status: 'confirmada', already_applied: false });
    await expect(
      confirmAppointmentAttendance(VALID_TOKEN, { supabase: confirmDb.client }),
    ).resolves.toEqual({
      ok: true,
      status: 'confirmada',
      alreadyApplied: false,
    });
    expect(confirmDb.rpc).toHaveBeenCalledWith('confirm_appointment', {
      p_access_token: VALID_TOKEN,
    });

    const cancelDb = makeFakeSupabase({ ok: false, code: 'cancellation_window_closed' });
    await expect(
      cancelAppointmentByToken(VALID_TOKEN, { supabase: cancelDb.client }),
    ).resolves.toEqual({
      ok: false,
      code: 'cancellation_window_closed',
    });
    expect(cancelDb.rpc).toHaveBeenCalledWith('cancel_appointment', {
      p_access_token: VALID_TOKEN,
    });
  });
});
