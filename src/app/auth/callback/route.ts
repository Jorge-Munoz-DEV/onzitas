import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  applyStagedCookiesAndHeaders,
  getRequestOrigin,
  type StagedCookie,
} from '@/adapters/supabase/middleware';
import { authCallbackParamsSchema } from '@/app/login/schema';
import { getSupabasePublicConfig } from '@/config/env';
import { LOGIN_PATH, sanitizeNextPath } from '@/core';

function buildLoginErrorRedirect(origin: string, nextPath: string): NextResponse {
  const loginUrl = new URL(LOGIN_PATH, origin);
  loginUrl.searchParams.set('error', 'invalid_link');
  loginUrl.searchParams.set('next', nextPath);
  return NextResponse.redirect(loginUrl, 303);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = authCallbackParamsSchema.safeParse(rawParams);
  const safeNext = sanitizeNextPath(rawParams.next);
  const origin = getRequestOrigin(request);

  if (!parsed.success || parsed.data.error) {
    return buildLoginErrorRedirect(origin, safeNext);
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return buildLoginErrorRedirect(origin, safeNext);
  }

  const stagedCookies = new Map<string, StagedCookie>();
  let stagedHeaders: Record<string, string> = {};

  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          if (options.maxAge === 0) {
            request.cookies.delete(name);
          } else {
            request.cookies.set(name, value);
          }
          stagedCookies.set(name, { name, value, options });
        }
        stagedHeaders = { ...stagedHeaders, ...headers };
      },
    },
  });

  const { code, token_hash: tokenHash, type } = parsed.data;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return applyStagedCookiesAndHeaders(
        buildLoginErrorRedirect(origin, safeNext),
        stagedCookies,
        stagedHeaders,
      );
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) {
      return applyStagedCookiesAndHeaders(
        buildLoginErrorRedirect(origin, safeNext),
        stagedCookies,
        stagedHeaders,
      );
    }
  } else {
    return buildLoginErrorRedirect(origin, safeNext);
  }

  const successRedirect = NextResponse.redirect(new URL(safeNext, origin), 303);
  return applyStagedCookiesAndHeaders(successRedirect, stagedCookies, stagedHeaders);
}
