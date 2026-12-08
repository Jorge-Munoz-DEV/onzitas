'use server';

import { revalidatePath } from 'next/cache';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { profileSubmissionSchema } from './schema';

export type ProfileActionResult =
  | { readonly status: 'saved' }
  | { readonly status: 'saved_cleanup_warning' }
  | { readonly status: 'error' };

function readText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

export async function saveProfileAction(formData: FormData): Promise<ProfileActionResult> {
  const user = await requireOnboardedProfessionalUser('/perfil');
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: 'error' };

  let galleryPaths: unknown;
  let paymentMethods: unknown;
  try {
    galleryPaths = JSON.parse(readText(formData, 'galleryPaths')) as unknown;
    paymentMethods = JSON.parse(readText(formData, 'paymentMethods')) as unknown;
  } catch {
    return { status: 'error' };
  }

  const parsed = profileSubmissionSchema.safeParse({
    businessName: readText(formData, 'businessName'),
    professionalName: readText(formData, 'professionalName'),
    bio: readText(formData, 'bio'),
    address: readText(formData, 'address'),
    latitude: readText(formData, 'latitude'),
    longitude: readText(formData, 'longitude'),
    instagramHandle: readText(formData, 'instagramHandle'),
    tiktokHandle: readText(formData, 'tiktokHandle'),
    avatarPath: readText(formData, 'avatarPath') || null,
    galleryPaths,
    paymentMethods,
  });
  if (!parsed.success) return { status: 'error' };

  const { data: professional, error: professionalError } = await supabase
    .from('professionals')
    .select('id, business_id, avatar_storage_path, gallery_storage_paths')
    .eq('user_id', user.id)
    .maybeSingle();
  if (professionalError || !professional) return { status: 'error' };

  const { data: business, error: businessError } = await supabase
    .from('businesses')
    .select('uuid, slug')
    .eq('id', professional.business_id)
    .maybeSingle();
  if (businessError || !business) return { status: 'error' };

  const isOwnedMediaPath = (path: string, folder: 'avatar' | 'gallery') =>
    new RegExp(`^${business.uuid}/${folder}/[A-Za-z0-9._-]+$`).test(path);
  if (
    (parsed.data.avatarPath !== null && !isOwnedMediaPath(parsed.data.avatarPath, 'avatar')) ||
    parsed.data.galleryPaths.some((path) => !isOwnedMediaPath(path, 'gallery'))
  ) return { status: 'error' };

  const rpcPaymentMethods = parsed.data.paymentMethods.map((method) => ({
    code: method.code,
    is_active: method.isActive,
  }));
  const { error: updateError } = await supabase.rpc('update_professional_profile', {
    p_business_name: parsed.data.businessName,
    p_professional_name: parsed.data.professionalName,
    p_bio: parsed.data.bio || null,
    p_address: parsed.data.address || null,
    p_lat: parsed.data.latitude,
    p_lng: parsed.data.longitude,
    p_instagram_handle: parsed.data.instagramHandle || null,
    p_tiktok_handle: parsed.data.tiktokHandle || null,
    p_avatar_storage_path: parsed.data.avatarPath,
    p_gallery_storage_paths: parsed.data.galleryPaths,
    p_payment_methods: rpcPaymentMethods,
  });
  if (updateError) return { status: 'error' };

  const retainedPaths = new Set([
    ...(parsed.data.avatarPath ? [parsed.data.avatarPath] : []),
    ...parsed.data.galleryPaths,
  ]);
  const previousPaths = [
    ...(professional.avatar_storage_path ? [professional.avatar_storage_path] : []),
    ...(professional.gallery_storage_paths ?? []),
  ];
  const obsoletePaths = previousPaths.filter((path) => !retainedPaths.has(path));
  let cleanupWarning = false;
  if (obsoletePaths.length > 0) {
    const fileStorage = new SupabaseFileStorage({ supabase });
    for (const path of obsoletePaths) {
      try {
        await fileStorage.deleteObject(path);
      } catch {
        cleanupWarning = true;
      }
    }
  }

  revalidatePath('/perfil');
  revalidatePath(`/${business.slug}`);
  return { status: cleanupWarning ? 'saved_cleanup_warning' : 'saved' };
}
