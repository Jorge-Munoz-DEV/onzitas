'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { BRAND } from '@/config/brand';
import { SYSTEM_ERROR_COPY } from '@/app/_lib/system-copy';

export default function ErrorPage({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    // Keep a single console trace for diagnostics without exposing internals to the user.
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-12 text-ink">
      <div className="w-full max-w-[480px] rounded-card bg-surface p-8 text-center ring-1 ring-border/25">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
          {BRAND.name}
        </p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
          {SYSTEM_ERROR_COPY.errorTitle}
        </h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{SYSTEM_ERROR_COPY.errorHint}</p>
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground"
          >
            {SYSTEM_ERROR_COPY.retryAction}
          </button>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/25"
          >
            {SYSTEM_ERROR_COPY.goHomeAction}
          </Link>
        </div>
      </div>
    </main>
  );
}
