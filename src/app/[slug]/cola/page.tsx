import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { CSSProperties } from 'react';
import { loadPublicBusiness } from '@/app/_lib/public-business';
import { BRAND } from '@/config/brand';
import { resolveVerticalOrDefault, themeToCssVariables } from '@/verticals';
import { QueueJoinForm } from './queue-join-form';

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
    title: `${vertical.copy.queue.publicTitle} · ${loaded.business.name}`,
    description: vertical.copy.queue.publicSubtitle,
    robots: { index: false, follow: true },
  };
}

export default async function PublicQueueJoinPage({
  params,
  searchParams,
}: Readonly<{
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ origin?: string | string[] }>;
}>) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;
  const rawOrigin = Array.isArray(resolvedSearchParams.origin)
    ? resolvedSearchParams.origin[0]
    : resolvedSearchParams.origin;
  const entryOrigin: 'public_web' | 'qr' = rawOrigin === 'qr' ? 'qr' : 'public_web';
  const loaded = await loadPublicBusiness(slug);
  if (!loaded) {
    notFound();
  }

  const { business } = loaded;
  const vertical = resolveVerticalOrDefault(business.vertical);
  const themeVariables = themeToCssVariables(vertical.theme) as CSSProperties;
  const services = [...business.services].sort(
    (left, right) => left.sort_order - right.sort_order,
  );

  if (services.length === 0) {
    return (
      <main
        data-vertical={vertical.manifest.key}
        style={themeVariables}
        className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10 text-ink"
      >
        <div className="w-full max-w-[480px] space-y-4 rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
            {business.name}
          </p>
          <h1 className="text-xl font-bold tracking-tight">{vertical.copy.queue.noServicesTitle}</h1>
          <p className="text-sm leading-6 text-ink-muted">{vertical.copy.queue.noServicesHint}</p>
          <Link
            href={`/${business.slug}`}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
          >
            {vertical.copy.queue.backToBusinessCta}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <QueueJoinForm
      slug={business.slug}
      businessName={business.name}
      services={services}
      entryOrigin={entryOrigin}
      copy={vertical.copy.queue}
      verticalKey={vertical.manifest.key}
      themeVariables={themeVariables}
    />
  );
}
