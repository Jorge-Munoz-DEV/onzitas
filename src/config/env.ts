import { z } from 'zod';

const FORBIDDEN_PUBLIC_SECRET_KEYS = [
  'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_CRON_SECRET',
  'NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN',
  'NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN',
] as const;

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
});

const requiredPublicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
});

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
  });
}

export function getPublicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY,
    NEXT_PUBLIC_CRON_SECRET: process.env.NEXT_PUBLIC_CRON_SECRET,
    NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN: process.env.NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN,
    NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN:
      process.env.NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN,
  });
}

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const env = getPublicEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }
  return {
    appUrl: env.NEXT_PUBLIC_APP_URL,
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

export function requireDeploymentPublicEnv(
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): SupabasePublicConfig {
  assertNoPublicSecretLeaks(envSource);
  const parsed = requiredPublicEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: envSource.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: envSource.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: envSource.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return {
    appUrl: parsed.NEXT_PUBLIC_APP_URL,
    url: parsed.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}
