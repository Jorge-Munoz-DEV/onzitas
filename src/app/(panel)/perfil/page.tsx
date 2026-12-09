import { notFound } from 'next/navigation';
import { z } from 'zod';
import { getPublicMediaUrl } from '@/app/_lib/media-url';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { getSupabasePublicConfig } from '@/config/env';
import { resolveVerticalOrDefault } from '@/verticals';
import { ProfileEditor } from './profile-editor';

const paymentCodeSchema = z.enum(['cash', 'nequi', 'daviplata', 'bancolombia', 'bre_b']);
const professionalSchema = z.object({
  id: z.number().int().positive(),
  business_id: z.number().int().positive(),
  display_name: z.string().min(2).max(80),
  bio: z.string().nullable(),
  avatar_storage_path: z.string().nullable(),
  gallery_storage_paths: z.array(z.string()),
});
const businessSchema = z.object({
  uuid: z.string().uuid(),
  name: z.string().min(2).max(80),
  slug: z.string(),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  instagram_handle: z.string().nullable(),
  tiktok_handle: z.string().nullable(),
});
const paymentMethodsSchema = z.array(z.object({
  code: paymentCodeSchema,
  label: z.string().min(1),
  is_active: z.boolean(),
})).length(5);

export default async function ProfilePanelPage() {
  const user = await requireOnboardedProfessionalUser('/perfil');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) notFound();

  const { data: professionalData, error: professionalError } = await supabase
    .from('professionals')
    .select('id, business_id, display_name, bio, avatar_storage_path, gallery_storage_paths')
    .eq('user_id', user.id)
    .maybeSingle();
  if (professionalError || !professionalData) throw new Error('No se pudo cargar el perfil profesional.');
  const professional = professionalSchema.safeParse(professionalData);
  if (!professional.success) throw new Error('Los datos del perfil profesional no son válidos.');

  const { data: businessData, error: businessError } = await supabase
    .from('businesses')
    .select('uuid, name, slug, address, lat, lng, instagram_handle, tiktok_handle')
    .eq('id', professional.data.business_id)
    .maybeSingle();
  if (businessError || !businessData) throw new Error('No se pudo cargar el negocio.');
  const business = businessSchema.safeParse(businessData);
  if (!business.success) throw new Error('Los datos del negocio no son válidos.');

  const { data: methodsData, error: methodsError } = await supabase
    .from('payment_methods')
    .select('code, label, is_active')
    .eq('business_id', professional.data.business_id)
    .order('sort_order');
  if (methodsError) throw new Error('No se pudieron cargar los medios de pago.');
  const paymentMethods = paymentMethodsSchema.safeParse(methodsData);
  if (!paymentMethods.success) throw new Error('Los medios de pago guardados no son válidos.');

  const files = new SupabaseFileStorage({ supabase });
  const appUrl = getSupabasePublicConfig()?.appUrl ?? 'http://localhost:3000';
  return (
    <section className="space-y-5">
      <header className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.profile}</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{vertical.copy.profile.description}</p>
      </header>
      <ProfileEditor
        appUrl={appUrl}
        business={{
          uuid: business.data.uuid,
          businessUuid: business.data.uuid,
          name: business.data.name,
          slug: business.data.slug,
          address: business.data.address,
          lat: business.data.lat,
          lng: business.data.lng,
          instagram_handle: business.data.instagram_handle,
          tiktok_handle: business.data.tiktok_handle,
        }}
        copy={vertical.copy.profile}
        initialProfile={{
          professionalName: professional.data.display_name,
          bio: professional.data.bio ?? '',
          avatarPath: professional.data.avatar_storage_path,
          avatarUrl: getPublicMediaUrl(files, professional.data.avatar_storage_path),
          gallery: professional.data.gallery_storage_paths.flatMap((path) => {
            const url = getPublicMediaUrl(files, path);
            return url ? [{ path, url }] : [];
          }),
        }}
        paymentMethods={paymentMethods.data.map((method) => ({
          code: method.code,
          label: method.label,
          isActive: method.is_active,
        }))}
      />
    </section>
  );
}
