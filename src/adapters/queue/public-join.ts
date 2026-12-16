import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { hashClientIpForRateLimit, normalizeIpLiteral } from '@/adapters/http/client-ip';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import {
  isHoneypotTriggered,
  mapPublicQueueJoinRpcResponse,
  type PublicQueueJoinResult,
} from '@/core';
import {
  publicQueueJoinSubmissionSchema,
  queueJoinSlugSchema,
} from './public-join-schema';

export interface PublicQueueJoinDependencies {
  readonly supabase?: SupabaseClient | null;
  readonly clientIp?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates and submits a public queue join using only the public `anon` client.
 * Honeypot hits short-circuit with a generic rejection before touching Postgres.
 */
export async function submitPublicQueueJoin(
  slug: string,
  rawBody: unknown,
  deps: PublicQueueJoinDependencies = {},
): Promise<PublicQueueJoinResult> {
  if (!isRecord(rawBody)) {
    return { ok: false, code: 'invalid_input' };
  }

  const rawHoneypot = rawBody.website;
  if (rawHoneypot !== undefined && rawHoneypot !== null && typeof rawHoneypot !== 'string') {
    return { ok: false, code: 'request_rejected' };
  }
  if (typeof rawHoneypot === 'string' && isHoneypotTriggered(rawHoneypot)) {
    return { ok: false, code: 'request_rejected' };
  }

  const parsedSlug = queueJoinSlugSchema.safeParse(slug);
  if (!parsedSlug.success) {
    return { ok: false, code: 'invalid_input' };
  }

  if (rawBody.dataPolicyAccepted === false) {
    return { ok: false, code: 'data_policy_required' };
  }

  const parsedBody = publicQueueJoinSubmissionSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return { ok: false, code: 'invalid_input' };
  }

  if (!parsedBody.data.dataPolicyAccepted) {
    return { ok: false, code: 'data_policy_required' };
  }

  const supabase =
    deps.supabase !== undefined ? deps.supabase : createSupabasePublicReadClient();
  if (!supabase) {
    return { ok: false, code: 'unavailable' };
  }

  const canonicalIp = normalizeIpLiteral(deps.clientIp ?? null);
  const clientIpHash = canonicalIp ? hashClientIpForRateLimit(canonicalIp) : null;

  const { data, error } = await supabase.rpc('create_public_queue_entry', {
    p_slug: parsedSlug.data,
    p_service_uuid: parsedBody.data.serviceUuid,
    p_customer_name: parsedBody.data.customerName,
    p_phone_e164: parsedBody.data.phone,
    p_data_policy_accepted: parsedBody.data.dataPolicyAccepted,
    p_whatsapp_opt_in: parsedBody.data.whatsappOptIn,
    p_client_ip_hash: clientIpHash,
    p_origin: parsedBody.data.origin,
  });

  return mapPublicQueueJoinRpcResponse(
    data,
    error ? { code: error.code ?? null, message: error.message } : null,
  );
}
