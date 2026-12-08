'use server';

import { headers } from 'next/headers';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { getConfiguredPublicOrigin, getPublicEnv } from '@/config/env';
import { sanitizeNextPath } from '@/core';
import { magicLinkLoginSchema, type MagicLinkActionState } from './schema';

async function resolveRequestOrigin(): Promise<string> {
  const configuredOrigin = getConfiguredPublicOrigin();
  if (configuredOrigin) {
    return configuredOrigin;
  }

  const headerStore = await headers();
  const originHeader = headerStore.get('origin');
  if (originHeader) {
    try {
      return new URL(originHeader).origin;
    } catch {
      // Ignore malformed origin header and fall through.
    }
  }

  const hostHeader = headerStore.get('host');
  const forwardedHost = headerStore.get('x-forwarded-host');
  const host =
    forwardedHost && !forwardedHost.startsWith('localhost')
      ? forwardedHost
      : (hostHeader ?? forwardedHost);

  if (host) {
    const proto = headerStore.get('x-forwarded-proto') ?? 'http';
    try {
      return new URL(`${proto}://${host}`).origin;
    } catch {
      // Fall back to configured app URL.
    }
  }

  return new URL(getPublicEnv().NEXT_PUBLIC_APP_URL).origin;
}

export async function requestMagicLinkAction(
  _prevState: MagicLinkActionState,
  formData: FormData,
): Promise<MagicLinkActionState> {
  const rawEmail = formData.get('email');
  const rawNext = formData.get('next');

  const parsed = magicLinkLoginSchema.safeParse({
    email: typeof rawEmail === 'string' ? rawEmail : '',
    next: typeof rawNext === 'string' && rawNext.length > 0 ? rawNext : undefined,
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      status: 'error',
      message: firstIssue?.message ?? 'Revisa el correo electrónico ingresado.',
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      status: 'error',
      message: 'La conexión de autenticación no está configurada en este entorno.',
    };
  }

  const origin = await resolveRequestOrigin();
  const safeNext = sanitizeNextPath(parsed.data.next);
  const callbackUrl = new URL('/auth/callback', origin);
  callbackUrl.searchParams.set('next', safeNext);

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      emailRedirectTo: callbackUrl.toString(),
    },
  });

  if (error) {
    return {
      status: 'error',
      message: 'No pudimos enviar el enlace en este momento. Intenta de nuevo en unos segundos.',
    };
  }

  return {
    status: 'sent',
    email: parsed.data.email,
    message: `Enviamos un enlace de acceso a ${parsed.data.email}. Ábrelo desde este navegador para entrar.`,
  };
}
