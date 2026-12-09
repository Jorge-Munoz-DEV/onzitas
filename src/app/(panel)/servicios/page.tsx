import { notFound } from 'next/navigation';
import { z } from 'zod';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { getPublicMediaUrl } from '@/app/_lib/media-url';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { resolveVerticalOrDefault } from '@/verticals';
import { ServicesManager } from './services-manager';

const professionalRowSchema = z.object({
  business_id: z.number().int().positive(),
});

const businessRowSchema = z.object({
  uuid: z.string().uuid(),
});

const serviceRowsSchema = z.array(
  z.object({
    uuid: z.string().uuid(),
    name: z.string().min(2).max(80),
    price_cop: z.number().int().nonnegative(),
    duration_min: z.number().int().min(5).max(480),
    photo_storage_path: z.string().nullable(),
    is_active: z.boolean(),
    sort_order: z.number().int(),
  }),
);

export default async function ServicesPanelPage() {
  const user = await requireOnboardedProfessionalUser('/servicios');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const { data: professionalData, error: profError } = await supabase
    .from('professionals')
    .select('business_id')
    .eq('user_id', user.id)
    .maybeSingle();
  const professional = profError ? null : professionalRowSchema.safeParse(professionalData);
  if (!professional?.success) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const { data: businessData, error: bizError } = await supabase
    .from('businesses')
    .select('uuid')
    .eq('id', professional.data.business_id)
    .maybeSingle();
  const business = bizError ? null : businessRowSchema.safeParse(businessData);
  if (!business?.success) {
    throw new Error('No se pudo cargar la configuración del negocio.');
  }

  const { data: servicesData, error: servicesError } = await supabase
    .from('services')
    .select('uuid, name, price_cop, duration_min, photo_storage_path, is_active, sort_order')
    .eq('business_id', professional.data.business_id)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  const services = servicesError ? null : serviceRowsSchema.safeParse(servicesData);
  if (!services?.success) {
    throw new Error('No se pudo cargar el catálogo de servicios.');
  }

  const storage = new SupabaseFileStorage({ supabase });

  return (
    <section className="space-y-5">
      <header className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.services}</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{vertical.copy.services.description}</p>
      </header>

      <ServicesManager
        businessUuid={business.data.uuid}
        copy={vertical.copy.services}
        initialServices={services.data.map((service) => ({
          uuid: service.uuid,
          name: service.name,
          priceCop: service.price_cop,
          durationMin: service.duration_min,
          photoPath: service.photo_storage_path,
          photoUrl: getPublicMediaUrl(storage, service.photo_storage_path),
          isActive: service.is_active,
          sortOrder: service.sort_order,
        }))}
      />
    </section>
  );
}
