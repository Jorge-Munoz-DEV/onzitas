import { NextResponse, type NextRequest } from 'next/server';
import { SystemClock } from '@/adapters/clock/system-clock';
import { resolveTrustedClientIp } from '@/adapters/http/client-ip';
import { notifyQueueTurnNearForEntryUuid } from '@/adapters/messaging/notification-triggers';
import { submitPublicQueueJoin } from '@/adapters/queue/public-join';
import { createSupabaseAdminClient } from '@/adapters/supabase/admin';
import { httpStatusForPublicQueueJoinError } from '@/core';

const MAX_BODY_CHARS = 16_384;

export async function POST(
  request: NextRequest,
  context: { readonly params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const { slug } = await context.params;

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'invalid_input' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (rawText.length === 0 || rawText.length > MAX_BODY_CHARS) {
    return NextResponse.json(
      { ok: false, code: 'invalid_input' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawText) as unknown;
  } catch {
    return NextResponse.json(
      { ok: false, code: 'invalid_input' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const clientIp = resolveTrustedClientIp(request.headers);
  const result = await submitPublicQueueJoin(slug, body, { clientIp });

  if (result.ok) {
    if (result.position <= 2) {
      try {
        const admin = createSupabaseAdminClient();
        if (admin) {
          await notifyQueueTurnNearForEntryUuid(admin, new SystemClock(), result.queueUuid);
        }
      } catch {
        // Messaging is a side effect: queue join must still succeed.
      }
    }
    return NextResponse.json(result, {
      status: 201,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  }

  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
  };
  if (result.code === 'rate_limited' && result.retryAfterSec) {
    headers['Retry-After'] = String(result.retryAfterSec);
  }

  return NextResponse.json(
    result.retryAfterSec
      ? { ok: false, code: result.code, retryAfterSec: result.retryAfterSec }
      : { ok: false, code: result.code },
    {
      status: httpStatusForPublicQueueJoinError(result.code),
      headers,
    },
  );
}
