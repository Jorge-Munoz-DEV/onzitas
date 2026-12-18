import { NextResponse, type NextRequest } from 'next/server';
import { getPublicBookingAvailability } from '@/adapters/booking/public-booking';
import { bookingServiceUuidsSchema, bookingSlugSchema } from '@/adapters/booking/public-booking-schema';
import { consumePublicReadRateLimit } from '@/adapters/http/public-read-rate-limit';
import { httpStatusForPublicBookingError } from '@/core';

/**
 * Non-PII availability feed for the 3-step public booking wizard.
 * Dates and occupancy are computed server-side in `src/core/`, so the browser
 * never sees sequential IDs, customer data, or internal scheduling rules.
 */
export async function GET(
  request: NextRequest,
  context: { readonly params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const { slug } = await context.params;

  const parsedSlug = bookingSlugSchema.safeParse(slug);
  if (!parsedSlug.success) {
    return NextResponse.json(
      { ok: false, code: 'invalid_input' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const rawServices = request.nextUrl.searchParams.get('services') ?? '';
  const parsedServices = bookingServiceUuidsSchema.safeParse(
    rawServices
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );
  if (!parsedServices.success) {
    return NextResponse.json(
      { ok: false, code: 'invalid_input' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const rateLimit = await consumePublicReadRateLimit('availability', request.headers);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { ok: false, code: 'rate_limited' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': String(rateLimit.retryAfterSec),
        },
      },
    );
  }

  const result = await getPublicBookingAvailability({
    slug: parsedSlug.data,
    serviceUuids: parsedServices.data,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code },
      {
        status: httpStatusForPublicBookingError(result.code),
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      timeZone: result.availability.timeZone,
      totalPriceCop: result.totalPriceCop,
      totalDurationMin: result.totalDurationMin,
      generatedAt: result.availability.generatedAt,
      days: result.availability.days,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
