import { z } from 'zod';

const FORBIDDEN_PUBLIC_SECRET_KEYS = [
  'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SUPABASE_SECRET_KEY',
  'NEXT_PUBLIC_CRON_SECRET',
  'NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN',
  'NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN',
  'NEXT_PUBLIC_WHATSAPP_APP_SECRET',
] as const;

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
});

const requiredPublicEnvSchema = z
  .object({
    NEXT_PUBLIC_APP_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(15).optional(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(15).optional(),
  })
  .refine(
    (data) =>
      Boolean(data.NEXT_PUBLIC_SUPABASE_ANON_KEY || data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
    {
      path: ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'],
      message:
        'Debes configurar NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (o NEXT_PUBLIC_SUPABASE_ANON_KEY).',
    },
  );

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export interface SupabasePublicConfig {
  readonly appUrl: string;
  readonly url: string;
  readonly anonKey: string;
}

export function assertNoPublicSecretLeaks(
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): void {
  for (const forbiddenKey of FORBIDDEN_PUBLIC_SECRET_KEYS) {
    const value = envSource[forbiddenKey];
    if (typeof value === 'string' && value.trim().length > 0) {
      throw new Error(
        `Configuración insegura: "${forbiddenKey}" no puede exponerse con prefijo NEXT_PUBLIC_.`,
      );
    }
  }
}

export function parsePublicEnv(
  envSource: Readonly<Record<string, string | undefined>>,
): PublicEnv {
  assertNoPublicSecretLeaks(envSource);
  return publicEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: envSource.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: envSource.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: envSource.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      envSource.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined,
  });
}

export function getPublicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SUPABASE_SECRET_KEY: process.env.NEXT_PUBLIC_SUPABASE_SECRET_KEY,
    NEXT_PUBLIC_CRON_SECRET: process.env.NEXT_PUBLIC_CRON_SECRET,
    NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN: process.env.NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN,
    NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN:
      process.env.NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN,
    NEXT_PUBLIC_WHATSAPP_APP_SECRET: process.env.NEXT_PUBLIC_WHATSAPP_APP_SECRET,
  });
}

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const env = getPublicEnv();
  const resolvedPublicKey =
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !resolvedPublicKey) {
    return null;
  }
  return {
    appUrl: env.NEXT_PUBLIC_APP_URL,
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: resolvedPublicKey,
  };
}

/**
 * Fixed origin for auth redirects once `NEXT_PUBLIC_APP_URL` points to a
 * non-local host. Local/private development hosts return null so callers can
 * fall back to the incoming request headers; a non-local URL is always
 * anchored, even when configured with `http://`, to prevent Origin /
 * X-Forwarded-Host spoofing.
 */
function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (normalized === 'localhost' || normalized.endsWith('.localhost')) {
    return true;
  }
  if (normalized === '::1') {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized);
  if (!ipv4) {
    return false;
  }
  const first = Number(ipv4[1]);
  const second = Number(ipv4[2]);
  return (
    first === 127 ||
    first === 10 ||
    (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31)
  );
}

export function getConfiguredPublicOrigin(): string | null {
  try {
    const url = new URL(getPublicEnv().NEXT_PUBLIC_APP_URL);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return null;
    }
    if (isLocalHostname(url.hostname)) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function requireDeploymentPublicEnv(
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): SupabasePublicConfig {
  assertNoPublicSecretLeaks(envSource);
  const parsed = requiredPublicEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: envSource.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: envSource.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: envSource.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      envSource.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined,
  });
  const resolvedKey =
    parsed.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? parsed.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  return {
    appUrl: parsed.NEXT_PUBLIC_APP_URL,
    url: parsed.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: resolvedKey,
  };
}
