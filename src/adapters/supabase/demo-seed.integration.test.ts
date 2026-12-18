import { spawnSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';

describe('Local Supabase integration: idempotent demo seed (T-039)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  const slug = `seed-demo-${suffix}`.toLowerCase();
  const email = `seed-demo-${suffix}@test.local`;
  const appUrl = 'http://127.0.0.1:3000';
  const expectedQueueUrl = `${appUrl}/${slug}/cola?origin=qr`;
  const qrPath = join(tmpdir(), `onzitas-seed-${suffix}.png`);

  function runSeed() {
    const env = { ...process.env };
    delete env.SEED_SUPABASE_URL;
    delete env.SEED_SUPABASE_SERVICE_ROLE_KEY;
    const result = spawnSync('node', ['scripts/seed-demo.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...env,
        SEED_SLUG: slug,
        SEED_EMAIL: email,
        SEED_APP_URL: appUrl,
        SEED_QR_PATH: qrPath,
      },
    });
    if (result.status !== 0) {
      throw new Error(`seed exited with ${result.status}: ${result.stderr}`);
    }
    return result.stdout;
  }

  async function countByBusiness(table: string, businessId: number): Promise<number> {
    const { count, error } = await adminClient
      .from(table)
      .select('*', { count: 'exact', head: true })
      .eq('business_id', businessId);
    if (error) {
      throw new Error(`counting ${table}: ${error.message}`);
    }
    return count ?? 0;
  }

  async function snapshotCounts() {
    const { data: businesses, error } = await adminClient
      .from('businesses')
      .select('id, slug')
      .eq('slug', slug);
    if (error || !businesses) {
      throw new Error(`loading seeded business: ${error?.message}`);
    }
    expect(businesses).toHaveLength(1);
    const businessId = businesses[0]!.id as number;
    const tables = [
      'professionals',
      'services',
      'working_hours',
      'customers',
      'appointments',
      'queue_entries',
      'sessions',
      'receipts',
      'payments',
      'payment_methods',
    ] as const;
    const counts: Record<string, number> = {};
    for (const table of tables) {
      counts[table] = await countByBusiness(table, businessId);
    }
    const { data: users, error: usersError } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (usersError) {
      throw new Error(`listing auth users: ${usersError.message}`);
    }
    counts.demoUsers = users.users.filter((user) => user.email === email).length;
    return counts;
  }

  beforeAll(() => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    const { data: businesses } = await adminClient
      .from('businesses')
      .select('id')
      .eq('slug', slug);
    for (const business of businesses ?? []) {
      const businessId = business.id as number;
      for (const table of [
        'sessions',
        'message_log',
        'usage_events',
        'appointments',
        'queue_entries',
        'customers',
        'services',
        'working_hours',
        'time_off',
        'payment_methods',
      ]) {
        await adminClient.from(table).delete().eq('business_id', businessId);
      }
      await adminClient.from('businesses').delete().eq('id', businessId);
    }
    const { data: users } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const user of users?.users ?? []) {
      if (user.email === email) {
        await adminClient.auth.admin.deleteUser(user.id);
      }
    }
    await rm(qrPath, { force: true });
  });

  it('running pnpm db:seed:demo twice leaves clean, duplicate-free demo data and refreshes the QR', async () => {
    const firstOutput = runSeed();
    expect(firstOutput).toContain(`/${slug}`);
    expect(firstOutput).toContain(email);
    expect(firstOutput).toContain(expectedQueueUrl);
    const generatedQr = await readFile(qrPath);
    expect(generatedQr.byteLength).toBeGreaterThan(0);
    const expectedQr = await QRCode.toBuffer(expectedQueueUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 512,
      color: { dark: '#111111', light: '#FFFFFF' },
    });
    expect(generatedQr.equals(expectedQr)).toBe(true);
    const firstCounts = await snapshotCounts();
    expect(firstCounts).toEqual({
      professionals: 1,
      services: 4,
      working_hours: 7,
      customers: 8,
      appointments: 4,
      queue_entries: 4,
      sessions: 2,
      receipts: 2,
      payments: 2,
      payment_methods: 5,
      demoUsers: 1,
    });

    runSeed();
    const secondCounts = await snapshotCounts();
    expect(secondCounts).toEqual(firstCounts);
    expect(secondCounts.demoUsers).toBe(1);
    expect((await readFile(qrPath)).equals(expectedQr)).toBe(true);
  });
});
