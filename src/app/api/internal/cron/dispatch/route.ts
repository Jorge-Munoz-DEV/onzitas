import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { SystemClock } from '@/adapters/clock/system-clock';
import { dispatchMessagingCron } from '@/adapters/messaging/cron-dispatch';
import { createSupabaseAdminClient } from '@/adapters/supabase/admin';
import { parseServerEnv } from '@/config/server-env';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isAuthorized(authorization: string | null, expectedSecret: string): boolean {
  if (!authorization) return false;
  const expected = Buffer.from(`Bearer ${expectedSecret}`, 'utf8');
  const received = Buffer.from(authorization, 'utf8');
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let serverEnv;
  try {
    serverEnv = parseServerEnv();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'cron_not_configured' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (!serverEnv.CRON_SECRET) {
    return NextResponse.json(
      { ok: false, code: 'cron_not_configured' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (!isAuthorized(request.headers.get('authorization'), serverEnv.CRON_SECRET)) {
    return NextResponse.json(
      { ok: false, code: 'unauthorized' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, code: 'unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const summary = await dispatchMessagingCron({
      supabase,
      clock: new SystemClock(),
    });
    return NextResponse.json(
      { ok: true, ...summary },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, code: 'dispatch_failed' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
