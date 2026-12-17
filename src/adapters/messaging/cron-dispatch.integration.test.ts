import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FakeClock } from '@/adapters/clock/fake-clock';
import { dispatchMessagingCron } from '@/adapters/messaging/cron-dispatch';
import { SimulatorMessageProvider } from '@/adapters/messaging/simulator-message-provider';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';
import { getReactivationCycle } from '@/core';

const BOGOTA = 'America/Bogota';
const NOW = '2026-12-17T15:30:00.000Z'; // 10:30 Bogotá (reactivation window open)

describe('Local Supabase integration: idempotent messaging cron dispatch (T-036)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  const createdUserIds: string[] = [];
  const createdBusinessIds: number[] = [];

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const businessId of createdBusinessIds) {
      await adminClient.from('businesses').delete().eq('id', businessId);
    }
    for (const userId of createdUserIds) {
      await adminClient.auth.admin.deleteUser(userId);
    }
  });

  async function createFixture() {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    const email = `cron-${suffix}@test.local`;
    const createdUser = await adminClient.auth.admin.createUser({
      email,
      password: `Pass-${suffix}-Strong!`,
      email_confirm: true,
    });
    if (createdUser.error || !createdUser.data.user) {
      throw new Error(`Failed creating auth user: ${createdUser.error?.message}`);
    }
    createdUserIds.push(createdUser.data.user.id);

    const { data: business, error: businessError } = await adminClient
      .from('businesses')
      .insert({
        slug: `cron-${suffix}`.toLowerCase(),
        name: 'Estudio Cron',
        vertical: 'demo_minimal',
        timezone: BOGOTA,
        address: 'Calle 10 # 5-20, Bogotá',
        is_onboarding_complete: true,
      })
      .select('id')
      .single<{ id: number }>();
    if (businessError || !business) {
      throw new Error(`Failed creating business: ${businessError?.message}`);
    }
    createdBusinessIds.push(business.id);

    const { data: professional, error: professionalError } = await adminClient
      .from('professionals')
      .insert({
        business_id: business.id,
        user_id: createdUser.data.user.id,
        display_name: 'Profesional Cron',
      })
      .select('id')
      .single<{ id: number }>();
    if (professionalError || !professional) {
      throw new Error(`Failed creating professional: ${professionalError?.message}`);
    }

    const { data: service, error: serviceError } = await adminClient
      .from('services')
      .insert({
        business_id: business.id,
        professional_id: professional.id,
        name: 'Servicio cron',
        price_cop: 30000,
        duration_min: 30,
        is_active: true,
        sort_order: 0,
      })
      .select('id')
      .single<{ id: number }>();
    if (serviceError || !service) {
      throw new Error(`Failed creating service: ${serviceError?.message}`);
    }

    return { businessId: business.id, professionalId: professional.id };
  }

  it('sends reminder and reactivation once and stays idempotent across repeated runs', async () => {
    const fixture = await createFixture();
    const now = new Date(NOW);
    const oldSessionAt = new Date(now.getTime() - 15 * 86_400_000).toISOString();

    const { data: reminderCustomer, error: reminderCustomerError } = await adminClient
      .from('customers')
      .insert({
        business_id: fixture.businessId,
        full_name: 'Cliente Recordatorio',
        phone_e164: '+573001110001',
        whatsapp_opt_in: true,
        whatsapp_opt_in_at: now.toISOString(),
        data_policy_accepted_at: now.toISOString(),
      })
      .select('id')
      .single<{ id: number }>();
    if (reminderCustomerError || !reminderCustomer) {
      throw new Error(reminderCustomerError?.message);
    }

    const { data: reactivationCustomer, error: reactivationCustomerError } = await adminClient
      .from('customers')
      .insert({
        business_id: fixture.businessId,
        full_name: 'Cliente Reactivación',
        phone_e164: '+573001110002',
        whatsapp_opt_in: true,
        whatsapp_opt_in_at: now.toISOString(),
        data_policy_accepted_at: now.toISOString(),
        last_completed_session_at: oldSessionAt,
      })
      .select('id')
      .single<{ id: number }>();
    if (reactivationCustomerError || !reactivationCustomer) {
      throw new Error(reactivationCustomerError?.message);
    }

    const { data: futureCustomer, error: futureCustomerError } = await adminClient
      .from('customers')
      .insert({
        business_id: fixture.businessId,
        full_name: 'Cliente Con Cita',
        phone_e164: '+573001110003',
        whatsapp_opt_in: true,
        whatsapp_opt_in_at: now.toISOString(),
        data_policy_accepted_at: now.toISOString(),
        last_completed_session_at: oldSessionAt,
      })
      .select('id')
      .single<{ id: number }>();
    if (futureCustomerError || !futureCustomer) {
      throw new Error(futureCustomerError?.message);
    }

    const appointmentStartsAt = new Date(now.getTime() + 120 * 60_000).toISOString();
    const { data: reminderAppointment, error: appointmentError } = await adminClient
      .from('appointments')
      .insert({
        business_id: fixture.businessId,
        professional_id: fixture.professionalId,
        customer_id: reminderCustomer.id,
        starts_at: appointmentStartsAt,
        ends_at: new Date(new Date(appointmentStartsAt).getTime() + 30 * 60_000).toISOString(),
        total_price_cop: 30000,
        total_duration_min: 30,
        status: 'programada',
        origin: 'public_web',
      })
      .select('id')
      .single<{ id: number }>();
    if (appointmentError || !reminderAppointment) {
      throw new Error(appointmentError?.message);
    }

    const { error: futureAppointmentError } = await adminClient.from('appointments').insert({
      business_id: fixture.businessId,
      professional_id: fixture.professionalId,
      customer_id: futureCustomer.id,
      starts_at: new Date(now.getTime() + 3 * 86_400_000).toISOString(),
      ends_at: new Date(now.getTime() + 3 * 86_400_000 + 30 * 60_000).toISOString(),
      total_price_cop: 30000,
      total_duration_min: 30,
      status: 'programada',
      origin: 'public_web',
    });
    expect(futureAppointmentError).toBeNull();

    const clock = new FakeClock(NOW);
    const provider = new SimulatorMessageProvider({ clock, supabase: adminClient });
    const options = {
      supabase: adminClient,
      clock,
      appUrl: 'https://onzitas.co',
      provider,
      availability: async () => [
        { startsAt: '2026-12-17T20:00:00.000Z' },
        { startsAt: '2026-12-18T15:00:00.000Z' },
      ],
    };

    const first = await dispatchMessagingCron(options);
    expect(first.reminders).toMatchObject({ candidates: 1, sent: 1, deduplicated: 0, failed: 0 });
    expect(first.reactivations).toMatchObject({
      candidates: 1,
      sent: 1,
      deduplicated: 0,
      failed: 0,
    });

    const second = await dispatchMessagingCron(options);
    expect(second.reminders).toMatchObject({ candidates: 1, sent: 0, deduplicated: 1 });
    expect(second.reactivations).toMatchObject({ candidates: 1, sent: 0, deduplicated: 1 });

    const { data: rows, error: rowsError } = await adminClient
      .from('message_log')
      .select('template_key, status, dedupe_key')
      .eq('business_id', fixture.businessId)
      .order('id', { ascending: true });
    expect(rowsError).toBeNull();
    expect(rows).toHaveLength(2);
    expect(rows?.map((row) => row.dedupe_key)).toEqual([
      `reminder_2h:${reminderAppointment.id}`,
      `reactivation:${reactivationCustomer.id}:${getReactivationCycle(now)}`,
    ]);
    expect(rows?.every((row) => row.status === 'simulated')).toBe(true);
  });
});
