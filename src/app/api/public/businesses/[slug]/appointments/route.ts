import { NextResponse, type NextRequest } from 'next/server';
import { SystemClock } from '@/adapters/clock/system-clock';
import { submitPublicBooking } from '@/adapters/booking/public-booking';
import { resolveTrustedClientIp } from '@/adapters/http/client-ip';
import { sendBookingConfirmationForAppointment } from '@/adapters/messaging/notification-triggers';
import { createSupabaseAdminClient } from '@/adapters/supabase/admin';
import { httpStatusForPublicBookingError } from '@/core';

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
  const result = await submitPublicBooking(slug, body, { clientIp });

  if (result.ok) {
    try {
      const admin = createSupabaseAdminClient();
      if (admin) {
        await sendBookingConfirmationForAppointment(
          admin,
          new SystemClock(),
          result.appointmentUuid,
        );
      }
    } catch {
      // Messaging is a side effect: booking creation must still succeed.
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
      status: httpStatusForPublicBookingError(result.code),
      headers,
    },
  );
}
