'use server';

import { headers } from 'next/headers';
import { SystemClock } from '@/adapters/clock/system-clock';
import { resolveTrustedClientIp } from '@/adapters/http/client-ip';
import { getPublicQueueStatus } from '@/adapters/queue/public-queue';

export interface StoredQueueTokenResolution {
  readonly ok: boolean;
  readonly active?: boolean;
  readonly businessSlug?: string;
}

/**
 * Checks whether a queue token already stored on this device still belongs to
 * an active turn of the given business. Used only to redirect a duplicate join
 * back to the visitor's own `/t/{token}` without revealing tokens to others.
 */
export async function resolveStoredQueueToken(
  token: string,
): Promise<StoredQueueTokenResolution> {
  const clientIp = resolveTrustedClientIp(await headers());
  const result = await getPublicQueueStatus(token, {
    clock: new SystemClock(),
    clientIp,
  });
  if (!result.ok) {
    return { ok: false };
  }
  return {
    ok: true,
    active:
      result.view.status === 'esperando' ||
      result.view.status === 'llamado' ||
      result.view.status === 'en_curso',
    businessSlug: result.view.businessSlug,
  };
}
