'use server';

import { revalidatePath } from 'next/cache';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { isBusinessMediaPath } from '@/core';
import {
  reorderServicesSchema,
  saveServiceSubmissionSchema,
  toggleServiceActiveSchema,
} from './schema';

export type ServiceMutationResult =
  | { readonly status: 'saved'; readonly serviceUuid?: string }
  | { readonly status: 'saved_cleanup_warning'; readonly serviceUuid?: string }
  | { readonly status: 'error' };

function readText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === 'string' ? value : '';
}

async function resolveOwnedBusinessContext(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string,
): Promise<{ readonly businessId: number; readonly businessUuid: string; readonly slug: string } | null> {
  const { data: professional, error: profErr } = await supabase
    .from('professionals')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle<{ business_id: number }>();

  if (profErr || !professional) {
    return null;
  }

  const { data: business, error: bizErr } = await supabase
    .from('businesses')
    .select('id, uuid, slug')
    .eq('id', professional.business_id)
    .maybeSingle<{ id: number; uuid: string; slug: string }>();

  if (bizErr || !business) {
    return null;
  }

  return {
    businessId: business.id,
    businessUuid: business.uuid,
    slug: business.slug,
  };
}

export async function saveServiceAction(formData: FormData): Promise<ServiceMutationResult> {
  const user = await requireOnboardedProfessionalUser('/servicios');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const rawUuid = readText(formData, 'serviceUuid').trim();
  const rawPhotoPath = readText(formData, 'photoPath').trim();
  const rawActive = readText(formData, 'isActive');

  const parsed = saveServiceSubmissionSchema.safeParse({
    serviceUuid: rawUuid.length > 0 ? rawUuid : null,
    name: readText(formData, 'name'),
    priceCop: readText(formData, 'priceCop'),
    durationMin: readText(formData, 'durationMin'),
    photoPath: rawPhotoPath.length > 0 ? rawPhotoPath : null,
    isActive: rawActive === 'true',
  });

  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  if (
    parsed.data.photoPath !== null &&
    !isBusinessMediaPath(context.businessUuid, 'services', parsed.data.photoPath)
  ) {
    return { status: 'error' };
  }

  let previousPhotoPath: string | null = null;
  if (parsed.data.serviceUuid) {
    const { data: existingService, error: existingErr } = await supabase
      .from('services')
      .select('photo_storage_path')
      .eq('business_id', context.businessId)
      .eq('uuid', parsed.data.serviceUuid)
      .maybeSingle<{ photo_storage_path: string | null }>();

    if (existingErr || !existingService) {
      return { status: 'error' };
    }
    previousPhotoPath = existingService.photo_storage_path;
  }

  const { data: savedUuid, error: rpcError } = await supabase.rpc('save_professional_service', {
    p_service_uuid: parsed.data.serviceUuid,
    p_name: parsed.data.name,
    p_price_cop: parsed.data.priceCop,
    p_duration_min: parsed.data.durationMin,
    p_photo_storage_path: parsed.data.photoPath,
    p_is_active: parsed.data.isActive,
  });

  if (rpcError || typeof savedUuid !== 'string') {
    return { status: 'error' };
  }

  let cleanupWarning = false;
  if (previousPhotoPath && previousPhotoPath !== parsed.data.photoPath) {
    const storage = new SupabaseFileStorage({ supabase });
    try {
      await storage.deleteObject(previousPhotoPath);
    } catch {
      cleanupWarning = true;
    }
  }

  revalidatePath('/servicios');
  revalidatePath(`/${context.slug}`);

  return {
    status: cleanupWarning ? 'saved_cleanup_warning' : 'saved',
    serviceUuid: savedUuid,
  };
}

export async function toggleServiceActiveAction(input: {
  readonly serviceUuid: string;
  readonly isActive: boolean;
}): Promise<ServiceMutationResult> {
  const user = await requireOnboardedProfessionalUser('/servicios');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const parsed = toggleServiceActiveSchema.safeParse(input);
  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  const { error } = await supabase.rpc('set_professional_service_active', {
    p_service_uuid: parsed.data.serviceUuid,
    p_is_active: parsed.data.isActive,
  });

  if (error) {
    return { status: 'error' };
  }

  revalidatePath('/servicios');
  revalidatePath(`/${context.slug}`);
  return { status: 'saved' };
}

export async function reorderServicesAction(input: {
  readonly orderedServiceUuids: readonly string[];
}): Promise<ServiceMutationResult> {
  const user = await requireOnboardedProfessionalUser('/servicios');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { status: 'error' };
  }

  const parsed = reorderServicesSchema.safeParse({
    orderedServiceUuids: [...input.orderedServiceUuids],
  });
  if (!parsed.success) {
    return { status: 'error' };
  }

  const context = await resolveOwnedBusinessContext(supabase, user.id);
  if (!context) {
    return { status: 'error' };
  }

  const { error } = await supabase.rpc('reorder_professional_services', {
    p_service_uuids: parsed.data.orderedServiceUuids,
  });

  if (error) {
    return { status: 'error' };
  }

  revalidatePath('/servicios');
  revalidatePath(`/${context.slug}`);
  return { status: 'saved' };
}
