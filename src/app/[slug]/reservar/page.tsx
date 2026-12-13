import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { loadPublicBusiness } from '@/app/_lib/public-business';
import { BRAND } from '@/config/brand';
import { resolveVerticalOrDefault, themeToCssVariables } from '@/verticals';
import { BookingWizard } from './booking-wizard';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: Readonly<{
  params: Promise<{ slug: string }>;
}>): Promise<Metadata> {
  const { slug } = await params;
  const loaded = await loadPublicBusiness(slug);
  if (!loaded) {
    return { title: BRAND.name };
  }
  const vertical = resolveVerticalOrDefault(loaded.business.vertical);
  return {
    title: `${vertical.copy.booking.title} · ${loaded.business.name}`,
    description: vertical.copy.booking.subtitle,
    robots: { index: false, follow: true },
  };
}

export default async function PublicBookingPage({
  params,
}: Readonly<{
  params: Promise<{ slug: string }>;
}>) {
  const { slug } = await params;
  const loaded = await loadPublicBusiness(slug);
  if (!loaded) {
    notFound();
  }

  const { business } = loaded;
  const vertical = resolveVerticalOrDefault(business.vertical);

  return (
    <BookingWizard
      slug={business.slug}
      businessName={business.name}
      timeZone={business.timezone}
      services={business.services}
      copy={vertical.copy.booking}
      verticalKey={vertical.manifest.key}
      themeVariables={themeToCssVariables(vertical.theme) as CSSProperties}
    />
  );
}
