import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import { isValidBusinessSlug } from '@/core';

const slugParamSchema = z.string().trim().refine(isValidBusinessSlug, 'invalid_slug');

const liveStatusPayloadSchema = z.object({
  works_today: z.boolean(),
  is_open_now: z.boolean(),
  has_active_session: z.boolean(),
  waiting_queue_count: z.number().int().nonnegative(),
  estimated_wait_min: z.number().int().nonnegative(),
});

export async function GET(
  _request: NextRequest,
  context: { readonly params: Promise<{ slug: string }> },
): Promise<NextResponse> {
  const { slug: rawSlug } = await context.params;
  const parsedSlug = slugParamSchema.safeParse(rawSlug);
  if (!parsedSlug.success) {
    return NextResponse.json({ error: 'invalid_slug' }, { status: 400 });
  }

  const supabase = createSupabasePublicReadClient();
  if (!supabase) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }

  const { data, error } = await supabase.rpc('get_public_business_live_status', {
    p_slug: parsedSlug.data,
  });

  if (error) {
    return NextResponse.json({ error: 'upstream_error' }, { status: 500 });
  }

  if (data === null) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const parsedStatus = liveStatusPayloadSchema.safeParse(data);
  if (!parsedStatus.success) {
    return NextResponse.json({ error: 'invalid_payload' }, { status: 500 });
  }

  return NextResponse.json(
    {
      worksToday: parsedStatus.data.works_today,
      isOpenNow: parsedStatus.data.is_open_now,
      hasActiveSession: parsedStatus.data.has_active_session,
      waitingQueueCount: parsedStatus.data.waiting_queue_count,
      estimatedWaitMin: parsedStatus.data.estimated_wait_min,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=15, stale-while-revalidate=30',
      },
    },
  );
}
