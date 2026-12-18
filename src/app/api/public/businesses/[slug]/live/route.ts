import { NextResponse, type NextRequest } from 'next/server';
import { consumePublicReadRateLimit } from '@/adapters/http/public-read-rate-limit';
import { getPublicLiveStatus } from '@/adapters/queue/public-live-status';

export async function GET(
  request: NextRequest,
  context: { readonly params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const rateLimit = await consumePublicReadRateLimit('live', request.headers);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'rate_limited' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': String(rateLimit.retryAfterSec),
        },
      },
    );
  }

  const { slug } = await context.params;
  const result = await getPublicLiveStatus(slug);

  if (!result.ok) {
    switch (result.code) {
      case 'invalid_slug':
        return NextResponse.json({ error: 'invalid_slug' }, { status: 400 });
      case 'not_found':
        return NextResponse.json({ error: 'not_found' }, { status: 404 });
      case 'unavailable':
        return NextResponse.json({ error: 'unavailable' }, { status: 503 });
      case 'upstream_error':
        return NextResponse.json({ error: 'upstream_error' }, { status: 500 });
    }
  }

  return NextResponse.json(result.status, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=15, stale-while-revalidate=30',
    },
  });
}
