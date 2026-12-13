import type { Metadata } from 'next';
import Link from 'next/link';
import { BRAND } from '@/config/brand';
import { PRIVACY_COPY } from '@/app/_lib/system-copy';

export const revalidate = 86_400;

export const metadata: Metadata = {
  title: 'Política de tratamiento de datos',
  description: `${BRAND.name}: cómo se tratan los datos personales de las reservas y la fila virtual (Ley 1581 de 2012).`,
};

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-canvas px-4 py-8 text-ink sm:py-12">
      <article className="mx-auto w-full max-w-2xl space-y-5">
        <header className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
            {PRIVACY_COPY.eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">
            {PRIVACY_COPY.title}
          </h1>
          <p className="mt-2 text-xs font-medium text-ink-muted">{PRIVACY_COPY.updatedLabel}</p>
          <p className="mt-4 text-sm leading-6 text-ink-muted">{PRIVACY_COPY.intro}</p>
        </header>

        {PRIVACY_COPY.sections.map((section) => (
          <section
            key={section.title}
            className="rounded-card bg-surface p-6 ring-1 ring-border/25 sm:p-8"
          >
            <h2 className="text-lg font-bold text-ink">{section.title}</h2>
            <div className="mt-2 space-y-2">
              {section.body.map((paragraph) => (
                <p key={paragraph} className="text-sm leading-6 text-ink-muted">
                  {paragraph}
                </p>
              ))}
            </div>
          </section>
        ))}

        <section className="rounded-card bg-accent-soft p-6 ring-1 ring-border/20 sm:p-8">
          <h2 className="text-lg font-bold text-ink">{PRIVACY_COPY.contactTitle}</h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">{PRIVACY_COPY.contactBody}</p>
        </section>

        <footer className="pb-6 text-center">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/30"
          >
            {PRIVACY_COPY.backToHomeAction}
          </Link>
          <p className="mt-4 text-xs text-ink-muted">
            {BRAND.name} · {BRAND.description}
          </p>
        </footer>
      </article>
    </main>
  );
}
