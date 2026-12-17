import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { processWhatsAppWebhook } from '@/adapters/messaging/whatsapp-webhook';
import { verifyMetaWebhookSignature } from '@/adapters/messaging/whatsapp-webhook-signature';
import { createSupabaseAdminClient } from '@/adapters/supabase/admin';
import { parseServerEnv } from '@/config/server-env';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BODY_CHARS = 262_144;

function safeTokenEquals(received: string | null, expected: string): boolean {
  if (!received) return false;
  const a = Buffer.from(received, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function noStore(headers?: Record<string, string>): Record<string, string> {
  return { 'Cache-Control': 'no-store', ...(headers ?? {}) };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  let env;
  try {
    env = parseServerEnv();
  } catch {
    return new NextResponse('forbidden', { status: 403, headers: noStore() });
  }
  const expectedToken = env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!expectedToken) {
    return new NextResponse('forbidden', { status: 403, headers: noStore() });
  }

  const mode = request.nextUrl.searchParams.get('hub.mode');
  const receivedToken = request.nextUrl.searchParams.get('hub.verify_token');
  const challenge = request.nextUrl.searchParams.get('hub.challenge');

  if (mode !== 'subscribe' || !safeTokenEquals(receivedToken, expectedToken) || !challenge) {
    return new NextResponse('forbidden', { status: 403, headers: noStore() });
  }

  return new NextResponse(challenge, {
    status: 200,
    headers: noStore({ 'Content-Type': 'text/plain; charset=utf-8' }),
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let env;
  try {
    env = parseServerEnv();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'webhook_not_configured' },
      { status: 500, headers: noStore() },
    );
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'invalid_payload' },
      { status: 400, headers: noStore() },
    );
  }
  if (rawBody.length === 0 || rawBody.length > MAX_BODY_CHARS) {
    return NextResponse.json(
      { ok: false, code: 'invalid_payload' },
      { status: 400, headers: noStore() },
    );
  }

  if (env.WHATSAPP_APP_SECRET) {
    const signature = request.headers.get('x-hub-signature-256');
    if (!verifyMetaWebhookSignature(rawBody, signature, env.WHATSAPP_APP_SECRET)) {
      return NextResponse.json(
        { ok: false, code: 'invalid_signature' },
        { status: 401, headers: noStore() },
      );
    }
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json(
      { ok: false, code: 'invalid_payload' },
      { status: 400, headers: noStore() },
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, code: 'unavailable' },
      { status: 503, headers: noStore() },
    );
  }

  try {
    const summary = await processWhatsAppWebhook(supabase, payload, new Date());
    return NextResponse.json(
      { ok: true, ...summary },
      { status: 200, headers: noStore() },
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid_whatsapp_webhook_payload') {
      return NextResponse.json(
        { ok: false, code: 'invalid_payload' },
        { status: 400, headers: noStore() },
      );
    }
    return NextResponse.json(
      { ok: false, code: 'webhook_processing_failed' },
      { status: 500, headers: noStore() },
    );
  }
}
