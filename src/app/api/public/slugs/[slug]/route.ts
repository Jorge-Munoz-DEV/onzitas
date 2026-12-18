import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { consumePublicReadRateLimit } from '@/adapters/http/public-read-rate-limit';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import { isValidBusinessSlug } from '@/core';

const slugParamSchema = z.string().trim().refine(isValidBusinessSlug, 'invalid_slug');

export async function GET(
  request: NextRequest,
  context: { readonly params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const { slug: rawSlug } = await context.params;
  const parsedSlug = slugParamSchema.safeParse(rawSlug);
  if (!parsedSlug.success) {
    return NextResponse.json({ error: 'invalid_slug' }, { status: 400 });
  }

  const rateLimit = await consumePublicReadRateLimit('slugs', request.headers);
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

  const supabase = createSupabasePublicReadClient();
  if (!supabase) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }

  const { data, error } = await supabase.rpc('is_business_slug_available', {
    p_slug: parsedSlug.data,
  });

  if (error) {
    return NextResponse.json({ error: 'upstream_error' }, { status: 500 });
  }

  if (typeof data !== 'boolean') {
    return NextResponse.json({ error: 'invalid_payload' }, { status: 500 });
  }

  return NextResponse.json(
    { slug: parsedSlug.data, available: data },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
