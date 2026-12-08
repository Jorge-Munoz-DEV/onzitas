import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { BRAND } from '@/config/brand';
import { getSupabasePublicConfig } from '@/config/env';
import { parseServerEnv } from '@/config/server-env';

export async function GET(): Promise<NextResponse> {
  try {
    const publicConfig = getSupabasePublicConfig();
    const serverEnv = parseServerEnv();

    if (!publicConfig) {
      return NextResponse.json(
        {
          ok: false,
          brand: BRAND.name,
          messageProvider: serverEnv.MESSAGE_PROVIDER,
          supabaseConfigured: false,
          supabaseConnected: false,
          error: 'Supabase public environment is not configured.',
        },
        { status: 503 },
      );
    }

    const supabase = createClient(publicConfig.url, publicConfig.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error } = await supabase.rpc('get_public_business', {
      p_slug: 'health-check-probe',
    });

    return NextResponse.json(
      {
        ok: !error,
        brand: BRAND.name,
        messageProvider: serverEnv.MESSAGE_PROVIDER,
        supabaseConfigured: true,
        supabaseConnected: !error,
      },
      { status: error ? 503 : 200 },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        brand: BRAND.name,
        error: 'Environment validation failed.',
      },
      { status: 500 },
    );
  }
}
