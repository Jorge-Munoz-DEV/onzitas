import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock, SimulatorMessageProvider, SupabaseFileStorage } from '@/adapters';
import { buildBusinessMediaPath, FileStorageError } from '@/core';

interface SupabaseStatusJson {
  readonly API_URL: string;
  readonly ANON_KEY: string;
  readonly SERVICE_ROLE_KEY: string;
}

const VALID_1X1_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
);

function readLocalSupabaseStatus(): SupabaseStatusJson {
  const raw = execFileSync('pnpm', ['dlx', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      SUPABASE_TELEMETRY_DISABLED: '1',
    },
  });
  const startIdx = raw.indexOf('{');
  const endIdx = raw.lastIndexOf('}');

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Could not parse supabase status JSON output: ${raw}`);
  }
  return JSON.parse(raw.slice(startIdx, endIdx + 1)) as SupabaseStatusJson;
}

interface TenantFixture {
  readonly userId: string;
  readonly businessId: number;
  readonly businessUuid: string;
  readonly customerId: number;
  readonly client: SupabaseClient;
}

describe('Local Supabase integration: SupabaseFileStorage and SimulatorMessageProvider', () => {
  let adminClient: SupabaseClient;
  let status: SupabaseStatusJson;
  let tenantA: TenantFixture;
  let tenantB: TenantFixture;

  async function createTenantFixture(suffix: string): Promise<TenantFixture> {
    const email = `adapter-${suffix}-${Date.now()}@test.local`;
    const password = `Pass-${Date.now()}-Strong!`;

    const { data: createdUser, error: userErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (userErr || !createdUser.user) {
      throw new Error(`Failed creating test user: ${userErr?.message}`);
    }

    const slug = `negocio-${suffix}-${Date.now().toString().slice(-6)}`;
    const { data: biz, error: bizErr } = await adminClient
      .from('businesses')
      .insert({
        slug,
        name: `Negocio ${suffix}`,
        is_onboarding_complete: true,
      })
      .select('id, uuid')
      .single<{ id: number; uuid: string }>();

    if (bizErr || !biz) {
      throw new Error(`Failed creating test business: ${bizErr?.message}`);
    }

    const { error: profErr } = await adminClient.from('professionals').insert({
      business_id: biz.id,
      user_id: createdUser.user.id,
      display_name: `Profesional ${suffix}`,
    });
    if (profErr) {
      throw new Error(`Failed creating test professional: ${profErr.message}`);
    }

    const { data: customer, error: custErr } = await adminClient
      .from('customers')
      .insert({
        business_id: biz.id,
        full_name: `Cliente ${suffix}`,
        phone_e164: suffix === 'a' ? '+573005550101' : '+573005550102',
        whatsapp_opt_in: true,
        whatsapp_opt_in_at: new Date().toISOString(),
        data_policy_accepted_at: new Date().toISOString(),
      })
      .select('id')
      .single<{ id: number }>();

    if (custErr || !customer) {
      throw new Error(`Failed creating test customer: ${custErr?.message}`);
    }

    const tenantClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInErr } = await tenantClient.auth.signInWithPassword({
      email,
      password,
    });
    if (signInErr) {
      throw new Error(`Failed signing in tenant client: ${signInErr.message}`);
    }

    return {
      userId: createdUser.user.id,
      businessId: biz.id,
      businessUuid: biz.uuid,
      customerId: customer.id,
      client: tenantClient,
    };
  }

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    tenantA = await createTenantFixture('a');
    tenantB = await createTenantFixture('b');
  });

  afterAll(async () => {
    if (tenantA) {
      await adminClient.from('businesses').delete().eq('id', tenantA.businessId);
      await adminClient.auth.admin.deleteUser(tenantA.userId);
    }
    if (tenantB) {
      await adminClient.from('businesses').delete().eq('id', tenantB.businessId);
      await adminClient.auth.admin.deleteUser(tenantB.userId);
    }
  });

  it('uploads, reads publicly, isolates tenants, and deletes images via SupabaseFileStorage', async () => {
    const storageA = new SupabaseFileStorage({ supabase: tenantA.client });
    const storageB = new SupabaseFileStorage({ supabase: tenantB.client });

    const avatarPath = buildBusinessMediaPath(tenantA.businessUuid, 'avatar', 'avatar.png');
    const uploaded = await storageA.uploadImage({
      path: avatarPath,
      data: VALID_1X1_PNG,
      contentType: 'image/png',
    });

    expect(uploaded.publicUrl).toContain(`/public-media/${tenantA.businessUuid}/avatar/avatar.png`);
    expect(uploaded.publicUrl).not.toContain(`/public-media/${tenantA.businessId}/`);

    const publicFetch = await fetch(uploaded.publicUrl);
    expect(publicFetch.status).toBe(200);
    expect(publicFetch.headers.get('content-type')).toContain('image/png');

    await expect(
      storageB.uploadImage({
        path: buildBusinessMediaPath(tenantA.businessUuid, 'avatar', 'intruder.png'),
        data: VALID_1X1_PNG,
        contentType: 'image/png',
      }),
    ).rejects.toBeInstanceOf(FileStorageError);

    await storageA.deleteObject(avatarPath);
  });

  it('persists simulated messages to message_log under tenant RLS and deduplicates retries', async () => {
    const clock = new FakeClock('2026-12-06T16:00:00.000Z');
    const simulatorA = new SimulatorMessageProvider({
      clock,
      supabase: tenantA.client,
    });

    const dedupeKey = `integration-booking:${tenantA.businessId}:${Date.now()}`;
    const first = await simulatorA.send({
      businessId: tenantA.businessId,
      customerId: tenantA.customerId,
      recipientPhoneE164: '+573005550101',
      templateKey: 'booking_confirmation',
      renderedBody: 'Reserva confirmada. Responde BAJA para no recibir más mensajes.',
      dedupeKey,
      billingMonth: '2026-12',
    });

    expect(first.status).toBe('simulated');
    expect(first.deduplicated).toBe(false);

    const second = await simulatorA.send({
      businessId: tenantA.businessId,
      customerId: tenantA.customerId,
      recipientPhoneE164: '+573005550101',
      templateKey: 'booking_confirmation',
      renderedBody: 'Reserva confirmada. Responde BAJA para no recibir más mensajes.',
      dedupeKey,
      billingMonth: '2026-12',
    });

    expect(second.status).toBe('simulated');
    expect(second.deduplicated).toBe(true);

    const { data: rowsA } = await tenantA.client
      .from('message_log')
      .select('status, provider, dedupe_key')
      .eq('dedupe_key', dedupeKey);
    expect(rowsA).toHaveLength(1);

    const { data: rowsB } = await tenantB.client
      .from('message_log')
      .select('id')
      .eq('dedupe_key', dedupeKey);
    expect(rowsB).toHaveLength(0);
  });
});
