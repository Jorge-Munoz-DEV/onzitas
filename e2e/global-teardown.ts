import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

const E2E_EMAIL_SUFFIX = '@test.local';
const PUBLIC_MEDIA_BUCKET = 'public-media';
const BUSINESS_CHILD_TABLES = [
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
] as const;
const MEDIA_FOLDERS = ['avatar', 'gallery', 'services'] as const;

interface LocalSupabaseStatus {
  readonly API_URL: string;
  readonly SERVICE_ROLE_KEY: string;
}

function readLocalSupabaseStatus(): LocalSupabaseStatus | null {
  try {
    const raw = execFileSync('pnpm', ['dlx', 'supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const startIdx = raw.indexOf('{');
    const endIdx = raw.lastIndexOf('}');
    if (startIdx === -1 || endIdx <= startIdx) {
      return null;
    }
    const parsed = JSON.parse(raw.slice(startIdx, endIdx + 1)) as Partial<LocalSupabaseStatus>;
    if (!parsed.API_URL || !parsed.SERVICE_ROLE_KEY) {
      return null;
    }
    return { API_URL: parsed.API_URL, SERVICE_ROLE_KEY: parsed.SERVICE_ROLE_KEY };
  } catch {
    return null;
  }
}

async function listAllAuthUsers(admin: SupabaseClient): Promise<User[]> {
  const users: User[] = [];
  let page = 1;
  while (true) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      throw new Error(`Listing auth users: ${error.message}`);
    }
    users.push(...data.users);
    if (data.users.length < 1000) {
      return users;
    }
    page += 1;
  }
}

function throwIfError(label: string, error: { message: string } | null | undefined): void {
  if (error) {
    throw new Error(`[e2e teardown] ${label}: ${error.message}`);
  }
}

async function removeBusinessMedia(admin: SupabaseClient, businessUuid: string): Promise<void> {
  const bucket = admin.storage.from(PUBLIC_MEDIA_BUCKET);
  const paths: string[] = [];
  for (const folder of MEDIA_FOLDERS) {
    const { data, error } = await bucket.list(`${businessUuid}/${folder}`, { limit: 1000 });
    throwIfError(`listing media ${businessUuid}/${folder}`, error);
    for (const entry of data ?? []) {
      if (entry.name) {
        paths.push(`${businessUuid}/${folder}/${entry.name}`);
      }
    }
  }
  if (paths.length > 0) {
    const { error } = await bucket.remove(paths);
    throwIfError(`removing media for ${businessUuid}`, error);
  }
}

async function deleteBusiness(
  admin: SupabaseClient,
  businessId: number,
  businessUuid: string,
): Promise<void> {
  await removeBusinessMedia(admin, businessUuid);
  for (const table of BUSINESS_CHILD_TABLES) {
    // Sessions go first so receipt/payment immutability triggers never block cascades.
    const { error } = await admin.from(table).delete().eq('business_id', businessId);
    throwIfError(`cleaning ${table} for business ${businessId}`, error);
  }
  const { error: professionalsError } = await admin
    .from('professionals')
    .delete()
    .eq('business_id', businessId);
  throwIfError(`cleaning professionals for business ${businessId}`, professionalsError);
  const { error: businessError } = await admin.from('businesses').delete().eq('id', businessId);
  throwIfError(`deleting business ${businessId}`, businessError);
}

/**
 * Local-only cleanup for Playwright runs (DT-E2E-CLEANUP): removes every auth
 * user with the `@test.local` suffix, their businesses and dependent rows, and
 * their uploaded objects in `public-media`. Never touches real users or demo seed.
 */
export default async function globalTeardown(): Promise<void> {
  const status = readLocalSupabaseStatus();
  if (!status) {
    console.warn('[e2e teardown] local Supabase status unavailable; skipping cleanup');
    return;
  }

  const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const users = await listAllAuthUsers(admin);
  const e2eUsers = users.filter((user) => user.email?.toLowerCase().endsWith(E2E_EMAIL_SUFFIX));
  let removedBusinesses = 0;
  let removedUsers = 0;

  for (const user of e2eUsers) {
    const { data: professionals } = await admin
      .from('professionals')
      .select('business_id')
      .eq('user_id', user.id);
    const businessIds = new Set(
      (professionals ?? []).map((row) => row.business_id as number),
    );
    for (const businessId of businessIds) {
      const { data: business } = await admin
        .from('businesses')
        .select('uuid')
        .eq('id', businessId)
        .maybeSingle<{ uuid: string }>();
      if (business) {
        await deleteBusiness(admin, businessId, business.uuid);
        removedBusinesses += 1;
      }
    }
    const { error: deleteUserError } = await admin.auth.admin.deleteUser(user.id);
    throwIfError(`deleting auth user ${user.id}`, deleteUserError);
    removedUsers += 1;
  }

  // Local rate-limit buckets are ephemeral; clearing them keeps repeated local
  // and CI runs from blocking public booking/queue tests within the same window.
  const { error: rateLimitError } = await admin
    .from('public_rate_limits')
    .delete()
    .neq('bucket_key', '');
  throwIfError('clearing public_rate_limits', rateLimitError);

  console.log(
    `[e2e teardown] removed ${removedBusinesses} E2E businesses and ${removedUsers} E2E auth users`,
  );
}
