import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getPublicEnv } from '@/config/env';
import { parseServerEnv } from '@/config/server-env';

/**
 * Server-only admin client used exclusively by trusted background flows
 * (`pg_cron` dispatcher and Meta webhook) where no professional session exists.
 * The key never leaves the server and must never be exposed with NEXT_PUBLIC_.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  const publicEnv = getPublicEnv();
  const serverEnv = parseServerEnv();
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}
