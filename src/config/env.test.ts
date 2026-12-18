import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { parsePublicEnv, getConfiguredPublicOrigin, requireDeploymentPublicEnv } from './env';
import { parseServerEnv, requireProductionServerEnv } from './server-env';

describe('Environment Zod validation (T-010)', () => {
  it('parses local defaults cleanly and accepts either PUBLISHABLE_KEY or ANON_KEY for remote deployment', () => {
    const local = parsePublicEnv({});
    expect(local.NEXT_PUBLIC_APP_URL).toBe('http://localhost:3000');
    expect(local.NEXT_PUBLIC_SUPABASE_URL).toBeUndefined();

    expect(() => requireDeploymentPublicEnv({})).toThrow();

    const remoteWithAnon = requireDeploymentPublicEnv({
      NEXT_PUBLIC_APP_URL: 'https://onzitas.co',
      NEXT_PUBLIC_SUPABASE_URL: 'https://xyzcompany.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid-anon-token',
    });
    expect(remoteWithAnon.appUrl).toBe('https://onzitas.co');
    expect(remoteWithAnon.url).toBe('https://xyzcompany.supabase.co');

    const remoteWithPublishable = requireDeploymentPublicEnv({
      NEXT_PUBLIC_APP_URL: 'https://onzitas.vercel.app',
      NEXT_PUBLIC_SUPABASE_URL: 'https://xyzcompany.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example_public_key_value',
    });
    expect(remoteWithPublishable.anonKey).toBe('sb_publishable_example_public_key_value');
  });

  it('anchors the auth origin to any configured non-local URL, including http', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://onzitas.co');
    expect(getConfiguredPublicOrigin()).toBe('https://onzitas.co');

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://app.onzitas.co');
    expect(getConfiguredPublicOrigin()).toBe('http://app.onzitas.co');

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000');
    expect(getConfiguredPublicOrigin()).toBeNull();

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://127.0.0.1:3000');
    expect(getConfiguredPublicOrigin()).toBeNull();

    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://192.168.0.12:3000');
    expect(getConfiguredPublicOrigin()).toBeNull();

    vi.unstubAllEnvs();
  });

  it('rejects any server secret accidentally prefixed with NEXT_PUBLIC_', () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'leaked-service-role-secret',
      }),
    ).toThrow(/NEXT_PUBLIC_/);

    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_SECRET_KEY: 'sb_secret_leaked',
      }),
    ).toThrow(/NEXT_PUBLIC_/);

    expect(() =>
      parseServerEnv({
        NEXT_PUBLIC_CRON_SECRET: 'leaked-cron-secret',
      }),
    ).toThrow(/NEXT_PUBLIC_/);
  });

  it('validates server secrets, CRON_SECRET length, and conditional WhatsApp Cloud variables', () => {
    const simulatorDefaults = parseServerEnv({});
    expect(simulatorDefaults.MESSAGE_PROVIDER).toBe('simulator');

    expect(() =>
      parseServerEnv({
        CRON_SECRET: 'too-short',
      }),
    ).toThrow(/32/);

    expect(() =>
      parseServerEnv({
        MESSAGE_PROVIDER: 'whatsapp_cloud',
      }),
    ).toThrow(/WHATSAPP_ACCESS_TOKEN/);

    const validProd = requireProductionServerEnv({
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_production_service_role_key_12345',
      CRON_SECRET: '0123456789abcdef0123456789abcdef',
      MESSAGE_PROVIDER: 'whatsapp_cloud',
      WHATSAPP_ACCESS_TOKEN: 'meta-access-token',
      WHATSAPP_PHONE_NUMBER_ID: '1029384756',
      WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'verify-token-1234',
    });

    expect(validProd.MESSAGE_PROVIDER).toBe('whatsapp_cloud');
    expect(validProd.CRON_SECRET).toHaveLength(32);
  });
});
