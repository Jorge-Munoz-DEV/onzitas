import type { CSSProperties } from 'react';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { BRAND } from '@/config/brand';
import { resolveVerticalOrDefault, themeToCssVariables } from '@/verticals';

const publicBusinessSchema = z.object({
  uuid: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  vertical: z.string(),
  timezone: z.string(),
  address: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  professional: z.object({
    uuid: z.string().uuid(),
    display_name: z.string(),
    bio: z.string().nullable(),
    avatar_storage_path: z.string().nullable(),
    gallery_storage_paths: z.array(z.string()),
  }),
  services: z.array(z.object({
    uuid: z.string().uuid(),
    name: z.string(),
    price_cop: z.number().int().nonnegative(),
    duration_min: z.number().int().positive(),
    photo_storage_path: z.string().nullable(),
    sort_order: z.number().int(),
  })),
});

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

export const dynamic = 'force-dynamic';

export default async function PublicBusinessPage({
  params,
}: Readonly<{
  params: Promise<{ slug: string }>;
}>) {
  const { slug } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) notFound();

  const { data, error } = await supabase.rpc('get_public_business', { p_slug: slug });
  const parsed = error ? null : publicBusinessSchema.safeParse(data);
  if (!parsed?.success) notFound();

  const business = parsed.data;
  const vertical = resolveVerticalOrDefault(business.vertical);
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  return (
    <main data-vertical={vertical.manifest.key} style={cssVariables} className="min-h-dvh bg-canvas px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto w-full max-w-[480px]">
        <header className="rounded-card bg-surface p-6 shadow-sm ring-1 ring-border/25 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{BRAND.name}</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">{business.name}</h1>
          <p className="mt-2 text-base font-medium text-ink-muted">{business.professional.display_name}</p>
          {business.professional.bio && <p className="mt-4 text-sm leading-6 text-ink-muted">{business.professional.bio}</p>}
        </header>

        <section className="mt-5 rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8" aria-labelledby="services-heading">
          <h2 id="services-heading" className="text-xl font-bold">{vertical.copy.publicLanding.servicesTitle}</h2>
          {business.services.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {business.services.map((service) => (
                <li key={service.uuid} className="flex min-h-16 items-center justify-between gap-4 rounded-2xl bg-surface-muted px-4 py-3">
                  <div>
                    <h3 className="font-semibold">{service.name}</h3>
                    <p className="mt-1 text-sm text-ink-muted">{service.duration_min} min</p>
                  </div>
                  <p className="shrink-0 font-bold text-ink">{copFormatter.format(service.price_cop)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm leading-6 text-ink-muted">{vertical.copy.publicLanding.emptyServicesHint}</p>
          )}
        </section>

        <footer className="px-2 py-6 text-center text-xs text-ink-muted">{vertical.manifest.displayName}</footer>
      </div>
    </main>
  );
}
