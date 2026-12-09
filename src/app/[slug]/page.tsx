import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { cache, type CSSProperties } from 'react';
import { z } from 'zod';
import { SupabaseFileStorage } from '@/adapters/storage/supabase-file-storage';
import { createSupabasePublicReadClient } from '@/adapters/supabase/public-client';
import { BRAND } from '@/config/brand';
import { getPublicMediaUrl } from '@/app/_lib/media-url';
import { isValidBusinessSlug, weekDisplayIndex } from '@/core';
import { resolveVerticalOrDefault, themeToCssVariables } from '@/verticals';
import {
  LiveBusinessStatusBadges,
  LiveBusinessStatusProvider,
  StickyPublicBookingBar,
} from './live-business-status';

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

type PublicBusiness = z.infer<typeof publicBusinessSchema>;

const copNumberFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
});

function formatCopLabel(amountCop: number): string {
  return `$ ${copNumberFormatter.format(Math.round(amountCop))}`;
}

export const revalidate = 3600;

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  return [];
}

const fetchPublicBusiness = cache(async (slug: string): Promise<{
  readonly business: PublicBusiness;
  readonly avatarUrl: string | null;
  readonly galleryUrls: readonly string[];
  readonly servicePhotoUrls: ReadonlyMap<string, string>;
} | null> => {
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

export async function generateMetadata({
  params,
}: Readonly<{
  params: Promise<{ slug: string }>;
}>): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await fetchPublicBusiness(slug);
  if (!loaded) {
    return { title: BRAND.name };
  }
  return {
    title: loaded.business.name,
    description:
      loaded.business.professional.bio ??
      `${loaded.business.name} · ${loaded.business.professional.display_name}`,
  };
}

export default async function PublicBusinessPage({
  params,
}: Readonly<{
  params: Promise<{ slug: string }>;
}>) {
  const { slug } = await params;
  const loaded = await fetchPublicBusiness(slug);
  if (!loaded) {
    notFound();
  }

  const { business, avatarUrl, galleryUrls, servicePhotoUrls } = loaded;
  const vertical = resolveVerticalOrDefault(business.vertical);
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  const mapQuery =
    business.lat !== null && business.lng !== null
      ? `${business.lat},${business.lng}`
      : business.address;
  const mapUrl = mapQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : null;

  const initials = business.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <LiveBusinessStatusProvider slug={business.slug}>
      <main
        data-vertical={vertical.manifest.key}
        style={cssVariables}
        className="min-h-dvh bg-canvas pb-32 pt-6 text-ink sm:pt-10"
      >
        <div className="mx-auto grid w-full max-w-4xl gap-5 px-4 md:grid-cols-2 md:items-start">
          <div className="space-y-5">
            <header className="space-y-4 rounded-card bg-surface p-6 shadow-sm ring-1 ring-border/25 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
                  {BRAND.name}
                </p>
                <LiveBusinessStatusBadges copy={vertical.copy.publicLanding} />
              </div>

            <div className="flex items-center gap-4">
              {avatarUrl ? (
                <Image
                  alt={`${vertical.copy.profile.imageAlt}: ${business.professional.display_name}`}
                  className="h-20 w-20 shrink-0 rounded-full object-cover ring-2 ring-border/20"
                  height={80}
                  priority
                  src={avatarUrl}
                  unoptimized
                  width={80}
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-bold text-primary-foreground"
                >
                  {initials || BRAND.prefix}
                </div>
              )}

              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  {business.name}
                </h1>
                <p className="mt-1 text-base font-medium text-ink-muted">
                  {business.professional.display_name}
                </p>
              </div>
            </div>

            {business.professional.bio ? (
              <p className="text-sm leading-6 text-ink-muted">{business.professional.bio}</p>
            ) : null}

            {business.address || mapUrl ? (
              <div className="rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
                {business.address ? (
                  <p className="text-sm font-semibold text-ink">{business.address}</p>
                ) : null}
                {mapUrl ? (
                  <a
                    className="mt-3 inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-border/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    href={mapUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {vertical.copy.publicLanding.directionsCta}
                  </a>
                ) : null}
              </div>
            ) : null}

            {business.instagram_handle || business.tiktok_handle ? (
              <div className="flex flex-wrap gap-3">
                {business.instagram_handle ? (
                  <a
                    aria-label={vertical.copy.profile.instagramLabel}
                    className="inline-flex min-h-12 items-center rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    href={`https://www.instagram.com/${encodeURIComponent(business.instagram_handle)}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Instagram
                  </a>
                ) : null}
                {business.tiktok_handle ? (
                  <a
                    aria-label={vertical.copy.profile.tiktokLabel}
                    className="inline-flex min-h-12 items-center rounded-pill border border-border px-4 text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    href={`https://www.tiktok.com/@${encodeURIComponent(business.tiktok_handle)}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    TikTok
                  </a>
                ) : null}
              </div>
            ) : null}
          </header>

          {business.working_hours.length > 0 ? (
            <section
              className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-7"
              aria-labelledby="hours-heading"
            >
              <h2 id="hours-heading" className="text-xl font-bold text-ink">
                {vertical.copy.publicLanding.scheduleTitle}
              </h2>
              <ul className="mt-3 divide-y divide-border/15">
                {[...business.working_hours]
                  .sort(
                    (left, right) =>
                      weekDisplayIndex(left.day_of_week) - weekDisplayIndex(right.day_of_week),
                  )
                  .map((hours) => {
                  const hasBreak = Boolean(hours.break_start && hours.break_end);
                  return (
                    <li
                      className="flex items-baseline justify-between gap-4 py-2 text-sm"
                      key={hours.day_of_week}
                    >
                      <span className="font-medium text-ink">
                        {vertical.copy.onboarding.weekdays[hours.day_of_week]}
                      </span>
                      <span className="text-right text-ink-muted">
                        {hours.is_working ? (
                          <>
                            {hours.start_time.slice(0, 5)}–{hours.end_time.slice(0, 5)}
                            {hasBreak
                              ? ` (${vertical.copy.publicLanding.breakLabel.toLowerCase()} ${hours.break_start?.slice(0, 5)}–${hours.break_end?.slice(0, 5)})`
                              : ''}
                          </>
                        ) : (
                          vertical.copy.onboarding.closedStatusLabel
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        <div className="space-y-5">
          <section
            className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-7"
            aria-labelledby="services-heading"
          >
            <h2 id="services-heading" className="text-xl font-bold text-ink">
              {vertical.copy.publicLanding.servicesTitle}
            </h2>

            {business.services.length > 0 ? (
              <ul className="mt-4 space-y-3">
                {business.services.map((service) => {
                  const servicePhotoUrl = servicePhotoUrls.get(service.uuid) ?? null;
                  return (
                    <li
                      key={service.uuid}
                      className="flex min-h-16 items-center justify-between gap-4 rounded-2xl bg-canvas p-4 ring-1 ring-border/25"
                    >
                      <div className="flex items-center gap-3">
                        {servicePhotoUrl ? (
                          <Image
                            alt={`${vertical.copy.services.photoAlt}: ${service.name}`}
                            className="h-14 w-14 shrink-0 rounded-xl object-cover"
                            height={56}
                            loading="lazy"
                            src={servicePhotoUrl}
                            unoptimized
                            width={56}
                          />
                        ) : null}
                        <div>
                          <h3 className="font-bold text-ink">{service.name}</h3>
                          <p className="mt-0.5 text-xs font-medium text-ink-muted">
                            {service.duration_min} min
                          </p>
                        </div>
                      </div>
                      <p className="shrink-0 text-base font-extrabold text-ink">
                        {formatCopLabel(service.price_cop)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="mt-4 rounded-2xl bg-canvas p-6 text-center ring-1 ring-border/20">
                <p className="text-base font-bold text-ink">
                  {vertical.copy.publicLanding.emptyServicesTitle}
                </p>
                <p className="mt-1 text-sm leading-6 text-ink-muted">
                  {vertical.copy.publicLanding.emptyServicesHint}
                </p>
              </div>
            )}
          </section>

          {galleryUrls.length > 0 ? (
            <section
              className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-7"
              aria-labelledby="gallery-heading"
            >
              <h2 id="gallery-heading" className="text-xl font-bold text-ink">
                {vertical.copy.publicLanding.galleryTitle}
              </h2>
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {galleryUrls.map((url, index) => (
                  <li key={business.professional.gallery_storage_paths[index]}>
                    <Image
                      alt={`${vertical.copy.profile.imageAlt} ${index + 1}`}
                      className="aspect-square w-full rounded-2xl object-cover"
                      height={240}
                      loading="lazy"
                      src={url}
                      unoptimized
                      width={240}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {business.payment_methods.length > 0 ? (
            <section
              className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-7"
              aria-labelledby="payments-heading"
            >
              <h2 id="payments-heading" className="text-xl font-bold text-ink">
                {vertical.copy.publicLanding.paymentMethodsTitle}
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {business.payment_methods.map((method) => (
                  <li
                    className="rounded-pill bg-surface-muted px-4 py-2 text-sm font-semibold text-ink"
                    key={method.code}
                  >
                    {method.label}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      <footer className="mx-auto max-w-4xl px-4 py-6 text-center text-xs text-ink-muted">
        {BRAND.name} · {vertical.manifest.displayName}
      </footer>

      <StickyPublicBookingBar slug={business.slug} copy={vertical.copy.publicLanding} />
    </main>
    </LiveBusinessStatusProvider>
  );
}
