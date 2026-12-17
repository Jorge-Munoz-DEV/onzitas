import 'server-only';

import { z } from 'zod';
import { assertNoPublicSecretLeaks } from './env';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim().length === 0 ? undefined : value;

export const serverEnvSchema = z
  .object({
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(emptyToUndefined, z.string().min(20).optional()),
    CRON_SECRET: z.preprocess(
      emptyToUndefined,
      z.string().min(32, 'CRON_SECRET debe tener al menos 32 caracteres.').optional(),
    ),
    MESSAGE_PROVIDER: z.preprocess(
      emptyToUndefined,
      z.enum(['simulator', 'whatsapp_cloud']).default('simulator'),
    ),
    WHATSAPP_ACCESS_TOKEN: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    WHATSAPP_PHONE_NUMBER_ID: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
    WHATSAPP_APP_SECRET: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
    WHATSAPP_API_VERSION: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  })
  .superRefine((data, ctx) => {
    if (data.MESSAGE_PROVIDER === 'whatsapp_cloud') {
      if (!data.WHATSAPP_ACCESS_TOKEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_ACCESS_TOKEN'],
          message: 'WHATSAPP_ACCESS_TOKEN es obligatorio cuando MESSAGE_PROVIDER=whatsapp_cloud.',
        });
      }
      if (!data.WHATSAPP_PHONE_NUMBER_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_PHONE_NUMBER_ID'],
          message:
            'WHATSAPP_PHONE_NUMBER_ID es obligatorio cuando MESSAGE_PROVIDER=whatsapp_cloud.',
        });
      }
      if (!data.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_WEBHOOK_VERIFY_TOKEN'],
          message:
            'WHATSAPP_WEBHOOK_VERIFY_TOKEN es obligatorio cuando MESSAGE_PROVIDER=whatsapp_cloud.',
        });
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): ServerEnv {
  assertNoPublicSecretLeaks(envSource);
  return serverEnvSchema.parse({
    SUPABASE_SERVICE_ROLE_KEY: envSource.SUPABASE_SERVICE_ROLE_KEY,
    CRON_SECRET: envSource.CRON_SECRET,
    MESSAGE_PROVIDER: envSource.MESSAGE_PROVIDER,
    WHATSAPP_ACCESS_TOKEN: envSource.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: envSource.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: envSource.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
    WHATSAPP_APP_SECRET: envSource.WHATSAPP_APP_SECRET,
    WHATSAPP_API_VERSION: envSource.WHATSAPP_API_VERSION,
  });
}

export function requireProductionServerEnv(
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): Required<Pick<ServerEnv, 'SUPABASE_SERVICE_ROLE_KEY' | 'CRON_SECRET'>> & ServerEnv {
  const parsed = parseServerEnv(envSource);
  if (!parsed.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY es obligatorio en producción.');
  }
  if (!parsed.CRON_SECRET) {
    throw new Error('CRON_SECRET es obligatorio en producción.');
  }
  return {
    ...parsed,
    SUPABASE_SERVICE_ROLE_KEY: parsed.SUPABASE_SERVICE_ROLE_KEY,
    CRON_SECRET: parsed.CRON_SECRET,
  };
}
