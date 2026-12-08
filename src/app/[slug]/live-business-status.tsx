'use client';

import Link from 'next/link';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { VerticalPublicLandingCopy } from '@/verticals';

export interface LiveBusinessStatusData {
  readonly worksToday: boolean;
  readonly isOpenNow: boolean;
  readonly hasActiveSession: boolean;
  readonly waitingQueueCount: number;
  readonly estimatedWaitMin: number;
}

const LiveStatusContext = createContext<LiveBusinessStatusData | null>(null);

interface LiveBusinessStatusProviderProps {
  readonly slug: string;
  readonly children: ReactNode;
}

export function LiveBusinessStatusProvider({
  slug,
  children,
}: LiveBusinessStatusProviderProps) {
  const [status, setStatus] = useState<LiveBusinessStatusData | null>(null);

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;

    const loadStatus = async () => {
      controller?.abort();
      controller = new AbortController();

      try {
        const res = await fetch(`/api/public/businesses/${encodeURIComponent(slug)}/live`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          return;
        }
        const payload = (await res.json()) as LiveBusinessStatusData;
        if (active) {
          setStatus(payload);
        }
      } catch {
        // Non-blocking progressive enhancement; keep the static ISR shell intact.
      }
    };

    void loadStatus();
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    }, 60_000);

    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(refreshTimer);
    };
  }, [slug]);

  return <LiveStatusContext.Provider value={status}>{children}</LiveStatusContext.Provider>;
}

interface LiveStatusBadgesProps {
  readonly copy: VerticalPublicLandingCopy;
}

export function LiveBusinessStatusBadges({ copy }: LiveStatusBadgesProps) {
  const status = useContext(LiveStatusContext);

  return (
    <div
      data-testid="live-status-block"
      aria-live="polite"
      className="flex min-h-8 flex-wrap items-center gap-2"
    >
      {status === null ? (
        <span className="inline-flex h-7 w-40 animate-pulse rounded-pill bg-surface-muted" />
      ) : !status.isOpenNow ? (
        <span className="inline-flex rounded-pill bg-surface-muted px-3.5 py-1.5 text-xs font-bold text-ink-muted">
          {copy.closedNowBadge}
        </span>
      ) : status.waitingQueueCount === 0 && !status.hasActiveSession ? (
        <span className="inline-flex rounded-pill bg-status-done px-3.5 py-1.5 text-xs font-bold text-status-done-ink">
          {copy.liveAvailableBadge}
        </span>
      ) : status.hasActiveSession && status.waitingQueueCount === 0 ? (
        <span className="inline-flex rounded-pill bg-status-active px-3.5 py-1.5 text-xs font-bold text-status-active-ink">
          {copy.liveBusyBadge} · {copy.waitApproxUnit} {status.estimatedWaitMin} min
        </span>
      ) : (
        <span className="inline-flex rounded-pill bg-status-waiting px-3.5 py-1.5 text-xs font-bold text-status-waiting-ink">
          {copy.liveQueueBadge}: {status.waitingQueueCount} · {copy.waitApproxUnit}{' '}
          {status.estimatedWaitMin} min
        </span>
      )}
    </div>
  );
}

interface StickyPublicActionsProps {
  readonly slug: string;
  readonly copy: VerticalPublicLandingCopy;
}

export function StickyPublicBookingBar({ slug, copy }: StickyPublicActionsProps) {
  const status = useContext(LiveStatusContext);
  const showQueueCta = Boolean(status?.worksToday && status.isOpenNow);

  return (
    <div
      data-testid="sticky-booking-bar"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/25 bg-surface/95 px-4 py-3 backdrop-blur"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row">
        <Link
          href={`/${slug}/reservar`}
          prefetch={false}
          className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          {copy.bookPrimaryCta}
        </Link>

        {showQueueCta ? (
          <Link
            href={`/${slug}/cola`}
            prefetch={false}
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/25 transition-colors hover:bg-surface"
          >
            {copy.joinTodayQueueCta}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
