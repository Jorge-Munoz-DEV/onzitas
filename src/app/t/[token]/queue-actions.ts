'use server';

import { headers } from 'next/headers';
import { SystemClock } from '@/adapters/clock/system-clock';
import { resolveTrustedClientIp } from '@/adapters/http/client-ip';
import { getPublicQueueStatus, leaveQueueByToken } from '@/adapters/queue/public-queue';

export interface QueueRefreshState {
  readonly ok: boolean;
  readonly status?: string;
  readonly position?: number;
  readonly estimatedStartAt?: string | null;
  readonly estimatedEndAt?: string | null;
  readonly exceedsShift?: boolean;
  readonly workingToday?: boolean;
  readonly code?: string;
}

export async function refreshQueueStatusAction(token: string): Promise<QueueRefreshState> {
  const clientIp = resolveTrustedClientIp(await headers());
  const result = await getPublicQueueStatus(token, {
    clock: new SystemClock(),
    clientIp,
  });
  if (!result.ok) {
    return { ok: false, code: result.code };
  }
  return {
    ok: true,
    status: result.view.status,
    position: result.view.position,
    estimatedStartAt: result.view.estimatedStartAt,
    estimatedEndAt: result.view.estimatedEndAt,
    exceedsShift: result.view.exceedsShift,
    workingToday: result.view.workingToday,
  };
}

export async function leaveQueueAction(token: string): Promise<{ readonly ok: boolean }> {
  const clientIp = resolveTrustedClientIp(await headers());
  const result = await leaveQueueByToken(token, { clientIp });
  return { ok: result.ok };
}
