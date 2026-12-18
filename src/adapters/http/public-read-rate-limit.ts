import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import {
  hashClientIpForRateLimit,
  resolveTrustedClientIp,
  type HeaderReader,
} from './client-ip';

export const PUBLIC_READ_RATE_LIMIT_SCOPES = ['slugs', 'live', 'availability'] as const;
export type PublicReadRateLimitScope = (typeof PUBLIC_READ_RATE_LIMIT_SCOPES)[number];

export interface PublicReadRateLimitResult {
  readonly allowed: boolean;
  readonly retryAfterSec: number;
}

export interface PublicReadRateLimitDeps {
  readonly supabase?: SupabaseClient | null;
  readonly envSource?: Readonly<Record<string, string | undefined>>;
}

const rateLimitRpcSchema = z.object({
  allowed: z.boolean(),
  retry_after_sec: z.number().int().nonnegative(),
});

const ALLOW: PublicReadRateLimitResult = { allowed: true, retryAfterSec: 0 };

/**
 * Basic shared per-IP rate limit for public GET probes (`slugs`, `live`, `availability`).
 * Without a trusted client IP it fails open, matching the rest of the rate-limit design.
 * A failing or malformed limit probe never blocks public reads.
 */
export async function consumePublicReadRateLimit(
  scope: PublicReadRateLimitScope,
  headers: HeaderReader,
  deps: PublicReadRateLimitDeps = {},
): Promise<PublicReadRateLimitResult> {
  const clientIp = resolveTrustedClientIp(headers, deps.envSource ?? process.env);
  if (!clientIp) {
    return ALLOW;
  }

  const supabase =
    deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
  if (!supabase) {
    return ALLOW;
  }

  const { data, error } = await supabase.rpc('consume_public_read_rate_limit', {
    p_route: scope,
    p_client_ip_hash: hashClientIpForRateLimit(clientIp),
  });
  if (error) {
    return ALLOW;
  }

  const parsed = rateLimitRpcSchema.safeParse(data);
  if (!parsed.success || parsed.data.allowed) {
    return ALLOW;
  }

  return {
    allowed: false,
    retryAfterSec: Math.max(1, parsed.data.retry_after_sec),
  };
}
