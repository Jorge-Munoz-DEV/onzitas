import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getConfiguredPublicOrigin, getSupabasePublicConfig } from '@/config/env';
import { isPrivatePath, LOGIN_PATH, resolveAuthRedirect } from '@/core';

export interface StagedCookie {
  readonly name: string;
  readonly value: string;
  readonly options: CookieOptions;
}

export function getRequestOrigin(request: NextRequest): string {
  const configuredOrigin = getConfiguredPublicOrigin();
  if (configuredOrigin) {
    return configuredOrigin;
  }

  const hostHeader = request.headers.get('host');
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host =
    forwardedHost && !forwardedHost.startsWith('localhost')
      ? forwardedHost
      : (hostHeader ?? forwardedHost);

  if (host) {
    const fallbackProto = request.nextUrl.protocol.replace(':', '') || 'http';
    const proto = request.headers.get('x-forwarded-proto') ?? fallbackProto;
    return `${proto}://${host}`;
  }
  return request.nextUrl.origin;
}

export function applyStagedCookiesAndHeaders(
  response: NextResponse,
  stagedCookies: ReadonlyMap<string, StagedCookie>,
  stagedHeaders: Readonly<Record<string, string>>,
): NextResponse {
  for (const { name, value, options } of stagedCookies.values()) {
    response.cookies.set(name, value, options);
  }
  for (const [key, value] of Object.entries(stagedHeaders)) {
    response.headers.set(key, value);
  }
  return response;
}

export async function updateSessionAndGuard(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const hasAuthCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-'));

  if (!isPrivatePath(pathname) && pathname !== LOGIN_PATH && !hasAuthCookie) {
    return NextResponse.next({ request });
  }

  const config = getSupabasePublicConfig();
  let response = NextResponse.next({ request });
  const stagedCookies = new Map<string, StagedCookie>();
  let stagedHeaders: Record<string, string> = {};
  let isAuthenticated = false;

  if (config) {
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
          response = NextResponse.next({ request });
          applyStagedCookiesAndHeaders(response, stagedCookies, stagedHeaders);
        },
      },
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();
    isAuthenticated = Boolean(user);
  }

  const redirectTarget = resolveAuthRedirect({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    isAuthenticated,
  });

  if (redirectTarget) {
    const origin = getRequestOrigin(request);
    const redirectResponse = NextResponse.redirect(new URL(redirectTarget, origin), 307);
    return applyStagedCookiesAndHeaders(redirectResponse, stagedCookies, stagedHeaders);
  }

  return response;
}
