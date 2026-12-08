import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GET } from './route';

describe('GET /api/health', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('responds 503 when the public Supabase environment is missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('MESSAGE_PROVIDER', 'simulator');

    const response = await GET();
    const body = (await response.json()) as {
      ok: boolean;
      supabaseConfigured: boolean;
      messageProvider: string;
    };

    expect(response.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.supabaseConfigured).toBe(false);
    expect(body.messageProvider).toBe('simulator');
  });
});
