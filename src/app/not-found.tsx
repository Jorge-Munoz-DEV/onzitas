import Link from 'next/link';
import { BRAND } from '@/config/brand';
import { SYSTEM_ERROR_COPY } from '@/app/_lib/system-copy';

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12 text-ink">
      <div className="w-full max-w-[480px] rounded-card bg-surface p-8 text-center ring-1 ring-border/25">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
          {BRAND.name}
        </p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
          {SYSTEM_ERROR_COPY.notFoundTitle}
        </h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{SYSTEM_ERROR_COPY.notFoundHint}</p>
        <Link
          href="/"
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground"
        >
          {SYSTEM_ERROR_COPY.goHomeAction}
        </Link>
      </div>
    </main>
  );
}
