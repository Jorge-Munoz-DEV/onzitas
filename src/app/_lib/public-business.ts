import { cache } from 'react';
import { z } from 'zod';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import { isValidBusinessSlug } from '@/core';
import { getPublicMediaUrl } from './media-url';

export const publicBusinessSchema = z.object({
  uuid: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  vertical: z.string(),
  timezone: z.string(),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  instagram_handle: z.string().nullable(),
  tiktok_handle: z.string().nullable(),
  professional: z.object({
    uuid: z.string().uuid(),
    display_name: z.string(),
    bio: z.string().nullable(),
    avatar_storage_path: z.string().nullable(),
    gallery_storage_paths: z.array(z.string()),
  }),
  services: z.array(
    z.object({
      uuid: z.string().uuid(),
      name: z.string(),
      price_cop: z.number().int().nonnegative(),
      duration_min: z.number().int().positive(),
      photo_storage_path: z.string().nullable(),
      sort_order: z.number().int(),
    }),
  ),
  working_hours: z.array(
    z.object({
      day_of_week: z.number().int().min(0).max(6),
      is_working: z.boolean(),
      start_time: z.string(),
      end_time: z.string(),
      break_start: z.string().nullable(),
      break_end: z.string().nullable(),
    }),
  ),
  payment_methods: z.array(
    z.object({
      code: z.string(),
      label: z.string(),
    }),
  ),
});

export type PublicBusiness = z.infer<typeof publicBusinessSchema>;
export type PublicBusinessService = PublicBusiness['services'][number];

export interface LoadedPublicBusiness {
  readonly business: PublicBusiness;
  readonly avatarUrl: string | null;
  readonly galleryUrls: readonly string[];
  readonly servicePhotoUrls: ReadonlyMap<string, string>;
}

const copNumberFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
});

export function formatCopLabel(amountCop: number): string {
  return `$ ${copNumberFormatter.format(Math.round(amountCop))}`;
}

/**
 * Public, cookie-free business projection shared by the ISR landing and the
 * booking wizard. `cache()` deduplicates the RPC inside a single request.
 */
export const loadPublicBusiness = cache(async (slug: string): Promise<LoadedPublicBusiness | null> => {
  if (!isValidBusinessSlug(slug)) {
    return null;
  }

  const supabase = createSupabasePublicReadClient();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.rpc('get_public_business', { p_slug: slug });
  if (error || !data) {
    return null;
  }

  const parsed = publicBusinessSchema.safeParse(data);
  if (!parsed.success) {
    return null;
  }

  const business = parsed.data;
  const files = new SupabaseFileStorage({ supabase });

  const avatarUrl = getPublicMediaUrl(files, business.professional.avatar_storage_path);
  const galleryUrls = business.professional.gallery_storage_paths
    .map((path) => getPublicMediaUrl(files, path))
    .filter((url): url is string => url !== null);
  const servicePhotoUrls = new Map<string, string>();
  for (const service of business.services) {
    const photoUrl = getPublicMediaUrl(files, service.photo_storage_path);
    if (photoUrl) {
      servicePhotoUrls.set(service.uuid, photoUrl);
    }
  }

  return {
    business,
    avatarUrl,
    galleryUrls,
    servicePhotoUrls,
  };
});
