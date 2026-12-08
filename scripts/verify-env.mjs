import { z } from 'zod';

const deploymentEnvSchema = z
  .object({
    NEXT_PUBLIC_APP_URL: z
      .string()
      .url('NEXT_PUBLIC_APP_URL debe ser una URL válida (https://...).'),
    NEXT_PUBLIC_SUPABASE_URL: z
      .string()
      .url('NEXT_PUBLIC_SUPABASE_URL debe ser la URL HTTPS de tu proyecto Supabase.'),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(15).optional(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(15).optional(),
    SUPABASE_SERVICE_ROLE_KEY: z
      .string()
      .min(20, 'SUPABASE_SERVICE_ROLE_KEY es obligatoria en servidor.'),
    CRON_SECRET: z
      .string()
      .min(32, 'CRON_SECRET debe tener al menos 32 caracteres aleatorios.'),
    MESSAGE_PROVIDER: z.enum(['simulator', 'whatsapp_cloud']).default('simulator'),
    WHATSAPP_ACCESS_TOKEN: z.string().min(1).optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().min(8).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.NEXT_PUBLIC_SUPABASE_ANON_KEY && !data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'],
        message:
          'Configura NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY o NEXT_PUBLIC_SUPABASE_ANON_KEY.',
      });
    }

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

const leakedKeys = [
  'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SUPABASE_SECRET_KEY',
  'NEXT_PUBLIC_CRON_SECRET',
  'NEXT_PUBLIC_WHATSAPP_ACCESS_TOKEN',
  'NEXT_PUBLIC_WHATSAPP_WEBHOOK_VERIFY_TOKEN',
].filter((key) => Boolean(process.env[key]?.trim()));

if (leakedKeys.length > 0) {
  console.error(
    `Secretos prohibidos con prefijo NEXT_PUBLIC_ detectados: ${leakedKeys.join(', ')}`,
  );
  process.exit(1);
}

const result = deploymentEnvSchema.safeParse(process.env);
if (!result.success) {
  console.error('Faltan o son inválidas las siguientes variables para despliegue remoto:');
  for (const issue of result.error.issues) {
    console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

console.log('Variables de entorno para despliegue remoto validadas correctamente.');
