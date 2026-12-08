import type { CSSProperties } from 'react';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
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
  instagram_handle: z.string().nullable(),
  tiktok_handle: z.string().nullable(),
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
  working_hours: z.array(z.object({
    day_of_week: z.number().int().min(0).max(6),
    is_working: z.boolean(),
    start_time: z.string(),
    end_time: z.string(),
    break_start: z.string().nullable(),
    break_end: z.string().nullable(),
  })),
  payment_methods: z.array(z.object({
    code: z.string(),
    label: z.string(),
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
  const files = new SupabaseFileStorage({ supabase });
  const avatarUrl = business.professional.avatar_storage_path
    ? files.getPublicUrl(business.professional.avatar_storage_path)
    : null;
  const gallery = business.professional.gallery_storage_paths.map((path) => files.getPublicUrl(path));
  const mapQuery = business.lat !== null && business.lng !== null
    ? `${business.lat},${business.lng}`
    : business.address;
  const mapUrl = mapQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : null;

  return (
    <main data-vertical={vertical.manifest.key} style={cssVariables} className="min-h-dvh bg-canvas px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto w-full max-w-[480px]">
        <header className="rounded-card bg-surface p-6 shadow-sm ring-1 ring-border/25 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{BRAND.name}</p>
          {avatarUrl && <Image alt={`${vertical.copy.profile.imageAlt}: ${business.professional.display_name}`} className="mt-4 h-24 w-24 rounded-full object-cover" height={96} src={avatarUrl} unoptimized width={96} />}
          <h1 className="mt-3 text-3xl font-bold tracking-tight">{business.name}</h1>
          <p className="mt-2 text-base font-medium text-ink-muted">{business.professional.display_name}</p>
          {business.professional.bio && <p className="mt-4 text-sm leading-6 text-ink-muted">{business.professional.bio}</p>}
          {business.address && <p className="mt-4 text-sm leading-6">{business.address}</p>}
          {mapUrl && <a className="mt-3 inline-flex min-h-12 items-center rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href={mapUrl} rel="noreferrer" target="_blank">{vertical.copy.publicLanding.directionsCta}</a>}
          <div className="mt-4 flex flex-wrap gap-3">
            {business.instagram_handle && <a aria-label={vertical.copy.profile.instagramLabel} className="inline-flex min-h-12 items-center rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href={`https://www.instagram.com/${encodeURIComponent(business.instagram_handle)}`} rel="noreferrer" target="_blank">Instagram</a>}
            {business.tiktok_handle && <a aria-label={vertical.copy.profile.tiktokLabel} className="inline-flex min-h-12 items-center rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href={`https://www.tiktok.com/@${encodeURIComponent(business.tiktok_handle)}`} rel="noreferrer" target="_blank">TikTok</a>}
          </div>
        </header>

        {gallery.length > 0 && (
          <section className="mt-5 rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8" aria-labelledby="gallery-heading">
            <h2 id="gallery-heading" className="text-xl font-bold">{vertical.copy.publicLanding.galleryTitle}</h2>
            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {gallery.map((url, index) => <li key={business.professional.gallery_storage_paths[index]}><Image alt={`${vertical.copy.profile.imageAlt} ${index + 1}`} className="aspect-square w-full rounded-2xl object-cover" height={320} src={url} unoptimized width={320} /></li>)}
            </ul>
          </section>
        )}

        {business.working_hours.length > 0 && (
          <section className="mt-5 rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8" aria-labelledby="hours-heading">
            <h2 id="hours-heading" className="text-xl font-bold">{vertical.copy.publicLanding.scheduleTitle}</h2>
            <ul className="mt-3 space-y-2">
              {business.working_hours.map((hours) => (
                <li className="flex justify-between gap-4 text-sm" key={hours.day_of_week}>
                  <span>{vertical.copy.onboarding.weekdays[hours.day_of_week]}</span>
                  <span className="text-right text-ink-muted">{hours.is_working ? `${hours.start_time.slice(0, 5)}–${hours.end_time.slice(0, 5)}` : vertical.copy.onboarding.closedStatusLabel}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-5 rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8" aria-labelledby="services-heading">
          <h2 id="services-heading" className="text-xl font-bold">{vertical.copy.publicLanding.servicesTitle}</h2>
          {business.services.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {business.services.map((service) => {
                const servicePhotoUrl = service.photo_storage_path
                  ? files.getPublicUrl(service.photo_storage_path)
                  : null;
                return (
                  <li key={service.uuid} className="flex min-h-16 items-center justify-between gap-4 rounded-2xl bg-surface-muted px-4 py-3">
                    <div className="flex items-center gap-3">
                      {servicePhotoUrl ? (
                        <Image
                          alt={`${vertical.copy.services.photoAlt}: ${service.name}`}
                          className="h-14 w-14 shrink-0 rounded-xl object-cover"
                          height={56}
                          src={servicePhotoUrl}
                          unoptimized
                          width={56}
                        />
                      ) : null}
                      <div>
                        <h3 className="font-semibold">{service.name}</h3>
                        <p className="mt-1 text-sm text-ink-muted">{service.duration_min} min</p>
                      </div>
                    </div>
                    <p className="shrink-0 font-bold text-ink">{copFormatter.format(service.price_cop)}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm leading-6 text-ink-muted">{vertical.copy.publicLanding.emptyServicesHint}</p>
          )}
        </section>

        {business.payment_methods.length > 0 && (
          <section className="mt-5 rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8" aria-labelledby="payments-heading">
            <h2 id="payments-heading" className="text-xl font-bold">{vertical.copy.publicLanding.paymentMethodsTitle}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {business.payment_methods.map((method) => <li className="rounded-pill bg-surface-muted px-4 py-2 text-sm font-medium" key={method.code}>{method.label}</li>)}
            </ul>
          </section>
        )}

        <footer className="px-2 py-6 text-center text-xs text-ink-muted">{vertical.manifest.displayName}</footer>
      </div>
    </main>
  );
}
