import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

export interface OwnedBusinessContext {
  readonly businessId: number;
  readonly businessUuid: string;
  readonly professionalId: number;
  readonly slug: string;
  readonly timezone: string;
}

/**
 * Resolves the business owned by the authenticated professional.
 * Every panel mutation is scoped through this single lookup so RLS and the
 * SECURITY DEFINER RPCs always receive the caller's real tenant.
 */
export async function resolveOwnedBusinessContext(
  supabase: SupabaseClient,
  userId: string,
): Promise<OwnedBusinessContext | null> {
  const { data: professional, error: professionalError } = await supabase
    .from('professionals')
    .select('id, business_id')
    .eq('user_id', userId)
    .maybeSingle<{ id: number; business_id: number }>();

  if (professionalError || !professional) {
    return null;
  }

  const { data: business, error: businessError } = await supabase
    .from('businesses')
    .select('uuid, slug, timezone')
    .eq('id', professional.business_id)
    .maybeSingle<{ uuid: string; slug: string; timezone: string }>();

  if (businessError || !business) {
    return null;
  }

  return {
    businessId: professional.business_id,
    businessUuid: business.uuid,
    professionalId: professional.id,
    slug: business.slug,
    timezone: business.timezone,
  };
}
