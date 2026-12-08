import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isValidBusinessSlug } from '@/core';
import { readLocalSupabaseStatus, type LocalSupabaseStatusJson } from './local-supabase-status';

describe('Local Supabase integration: business slug availability (T-015)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let insertedIds: number[] = [];

  const suffix = Date.now().toString().slice(-8);
  const publishedSlug = `ocupado-${suffix}`;
  const draftSlug = `borrador-${suffix}`;

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anonClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await adminClient
      .from('businesses')
      .insert([
        { slug: publishedSlug, name: 'Negocio Publicado', is_onboarding_complete: true },
        { slug: draftSlug, name: 'Negocio Borrador', is_onboarding_complete: false },
      ])
      .select('id');

    if (error || !data) {
      throw new Error(`Failed creating slug fixtures: ${error?.message}`);
    }
    insertedIds = data.map((row) => row.id as number);
  });

  afterAll(async () => {
    if (insertedIds.length > 0) {
      await adminClient.from('businesses').delete().in('id', insertedIds);
    }
  });

  it('reports free slugs as available for anonymous visitors', async () => {
    const { data, error } = await anonClient.rpc('is_business_slug_available', {
      p_slug: `libre-${suffix}`,
    });
    expect(error).toBeNull();
    expect(data).toBe(true);
  });

  it('detects published and unpublished slug collisions alike', async () => {
    const published = await anonClient.rpc('is_business_slug_available', { p_slug: publishedSlug });
    expect(published.error).toBeNull();
    expect(published.data).toBe(false);

    const draft = await anonClient.rpc('is_business_slug_available', { p_slug: draftSlug });
    expect(draft.error).toBeNull();
    expect(draft.data).toBe(false);
  });

  it('rejects reserved routes and invalid formats from the SQL side too', async () => {
    for (const slug of ['onboarding', 'sitemap-xml', 'ab', 'Mal Slug']) {
      const { data, error } = await anonClient.rpc('is_business_slug_available', { p_slug: slug });
      expect(error).toBeNull();
      expect(data).toBe(false);
      expect(isValidBusinessSlug(slug)).toBe(false);
    }
  });
});
