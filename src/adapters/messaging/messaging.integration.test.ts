import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FakeClock } from '@/adapters/clock/fake-clock';
import { sendMessageToCustomer } from '@/adapters/messaging/business-message';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';

const BOGOTA = 'America/Bogota';

describe('Local Supabase integration: messaging policies and simulator inbox (T-035)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  let tenantClient: SupabaseClient;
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

  async function createTenant() {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    const email = `mensajes-${suffix}@test.local`;
    const password = `Pass-${suffix}-Strong!`;
    const createdUser = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (createdUser.error || !createdUser.data.user) {
      throw new Error(`Failed creating auth user: ${createdUser.error?.message}`);
    }
    createdUserIds.push(createdUser.data.user.id);

    const { data: business, error: businessError } = await adminClient
      .from('businesses')
      .insert({
        slug: `mensajes-${suffix}`.toLowerCase(),
        name: 'Estudio Mensajes',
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

    const { error: professionalError } = await adminClient.from('professionals').insert({
      business_id: business.id,
      user_id: createdUser.data.user.id,
      display_name: 'Profesional Mensajes',
    });
    if (professionalError) {
      throw new Error(`Failed creating professional: ${professionalError.message}`);
    }

    const { data: customer, error: customerError } = await adminClient
      .from('customers')
      .insert({
        business_id: business.id,
        full_name: 'Camila Restrepo',
        phone_e164: '+573001112233',
        whatsapp_opt_in: true,
        whatsapp_opt_in_at: new Date().toISOString(),
        data_policy_accepted_at: new Date().toISOString(),
      })
      .select('id')
      .single<{ id: number }>();
    if (customerError || !customer) {
      throw new Error(`Failed creating customer: ${customerError?.message}`);
    }

    const client = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    if (signInError) {
      throw new Error(`Failed signing in tenant: ${signInError.message}`);
    }

    return { businessId: business.id, customerId: customer.id, client };
  }

  it('records simulated, deduplicated, blocked-by-window, blocked-by-opt-out and blocked-by-limit rows visible under tenant RLS', async () => {
    const tenant = await createTenant();
    const baseParams = {
      businessId: tenant.businessId,
      customerId: tenant.customerId,
      templateKey: 'queue_turn_near' as const,
      variables: {
        position: '1',
        tokenUrl: 'https://onzitas.co/t/0123456789abcdef0123456789abcdef',
      },
    };

    const dayClock = new FakeClock('2026-12-17T15:00:00.000Z'); // 10:00 Bogotá
    const first = await sendMessageToCustomer(tenant.client, dayClock, {
      ...baseParams,
      dedupeKey: 'turn_near:integration-1',
    });
    expect(first).toMatchObject({
      provider: 'simulator',
      status: 'simulated',
      deduplicated: false,
    });

    const retry = await sendMessageToCustomer(tenant.client, dayClock, {
      ...baseParams,
      dedupeKey: 'turn_near:integration-1',
    });
    expect(retry).toMatchObject({ status: 'simulated', deduplicated: true });

    const quietClock = new FakeClock('2026-12-18T03:00:00.000Z'); // 22:00 Bogotá
    const quiet = await sendMessageToCustomer(tenant.client, quietClock, {
      ...baseParams,
      dedupeKey: 'turn_near:integration-quiet',
    });
    expect(quiet).toMatchObject({ status: 'blocked_quiet_hours', sentAt: null });

    const { error: optOutError } = await tenant.client
      .from('customers')
      .update({
        whatsapp_opt_in: false,
        whatsapp_opted_out_at: '2026-12-17T15:05:00.000Z',
      })
      .eq('business_id', tenant.businessId)
      .eq('id', tenant.customerId);
    expect(optOutError).toBeNull();

    const optedOut = await sendMessageToCustomer(tenant.client, dayClock, {
      ...baseParams,
      dedupeKey: 'turn_near:integration-optout',
    });
    expect(optedOut).toMatchObject({ status: 'blocked_opt_out' });

    const { error: optInError } = await tenant.client
      .from('customers')
      .update({ whatsapp_opt_in: true, whatsapp_opted_out_at: null })
      .eq('business_id', tenant.businessId)
      .eq('id', tenant.customerId);
    expect(optInError).toBeNull();
    const { error: limitError } = await tenant.client
      .from('businesses')
      .update({ whatsapp_monthly_limit: 1 })
      .eq('id', tenant.businessId);
    expect(limitError).toBeNull();

    const limited = await sendMessageToCustomer(tenant.client, dayClock, {
      ...baseParams,
      dedupeKey: 'turn_near:integration-limit',
    });
    expect(limited).toMatchObject({ status: 'blocked_limit' });

    const { data: inbox, error: inboxError } = await tenant.client
      .from('message_log')
      .select('status, dedupe_key')
      .eq('business_id', tenant.businessId)
      .order('id', { ascending: true });
    expect(inboxError).toBeNull();
    expect(inbox?.map((row) => row.status)).toEqual([
      'simulated',
      'blocked_quiet_hours',
      'blocked_opt_out',
      'blocked_limit',
    ]);
    expect(inbox?.[1]?.dedupe_key).toBe('blocked:turn_near:integration-quiet');
  });
});
