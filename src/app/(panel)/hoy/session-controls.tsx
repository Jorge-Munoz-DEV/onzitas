'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { SystemClock } from '@/adapters/clock/system-clock';
import type { ActiveSessionBannerView } from '@/adapters/queue/professional-queue';
import type { PendingReceiptBannerView } from '@/adapters/session/professional-session';
import {
  computeSessionTimer,
  getZonedTimeLabel,
  type NextTurnCandidate,
  type SessionTimerSnapshot,
} from '@/core';
import type { VerticalActiveSessionCopy, VerticalTodayCopy } from '@/verticals/types';
import { startSessionAction } from '../_lib/session-actions';

interface ActiveSessionBannerProps {
  readonly session: ActiveSessionBannerView;
  readonly initialSnapshot: SessionTimerSnapshot;
  readonly copy: VerticalTodayCopy;
  readonly activeSessionCopy: VerticalActiveSessionCopy;
}

/** Persistent banner on `Hoy` when a session is active, keeping live time from `startedAt`. */
export function ActiveSessionBanner({
  session,
  initialSnapshot,
  copy,
  activeSessionCopy,
}: ActiveSessionBannerProps) {
  const [snapshot, setSnapshot] = useState<SessionTimerSnapshot>(initialSnapshot);

  useEffect(() => {
    const clock = new SystemClock();
    const sync = () => {
      setSnapshot(computeSessionTimer(clock, session.startedAt, session.targetDurationMin));
    };
    sync();
    const interval = window.setInterval(sync, 1000);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        sync();
      }
    };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus);
    };
  }, [session.startedAt, session.targetDurationMin]);

  return (
    <section
      aria-label={copy.activeSessionBanner}
      className={`rounded-card p-6 ring-1 ring-border/25 ${
        snapshot.isOverTarget
          ? 'bg-status-waiting text-status-waiting-ink'
          : 'bg-surface text-ink'
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-accent">
            {copy.activeSessionBanner}
          </p>
          <p className="mt-1 text-xl font-bold tracking-tight">{session.customerName}</p>
        </div>
        <p className="font-mono text-2xl font-extrabold tabular-nums">
          {snapshot.formattedElapsed}
        </p>
      </div>
      <p className="mt-1 text-xs font-medium opacity-90">
        {snapshot.isOverTarget ? activeSessionCopy.overTargetHint : activeSessionCopy.targetHint}
      </p>
      <Link
        href="/hoy/sesion"
        className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
      >
        {copy.resumeSessionCta}
      </Link>
    </section>
  );
}

interface NextTurnCardProps {
  readonly turn: NextTurnCandidate;
  readonly timeZone: string;
  readonly todayCopy: VerticalTodayCopy;
  readonly activeSessionCopy: VerticalActiveSessionCopy;
}

/** Protagonist next-turn card on `Hoy` with 1-tap start session CTA. */
export function NextTurnCard({
  turn,
  timeZone,
  todayCopy,
  activeSessionCopy,
}: NextTurnCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const scheduleLabel =
    turn.sourceType === 'appointment'
      ? getZonedTimeLabel(turn.startsAt, timeZone)
      : turn.estimatedStartAt
        ? `${todayCopy.queueEstimatedLabel}: ${getZonedTimeLabel(turn.estimatedStartAt, timeZone)}`
        : `${todayCopy.queueEstimatedLabel}: ${todayCopy.queueEstimatePending}`;

  function handleStart() {
    if (isPending) {
      return;
    }
    setErrorMessage(null);
    startTransition(async () => {
      const result = await startSessionAction({
        sourceType: turn.sourceType,
        sourceUuid: turn.uuid,
      });
      if (!result.ok) {
        setErrorMessage(
          result.code === 'session_already_active'
            ? activeSessionCopy.sessionAlreadyActiveError
            : activeSessionCopy.actionErrorNotice,
        );
        router.refresh();
        return;
      }
      router.push('/hoy/sesion');
      router.refresh();
    });
  }

  return (
    <section
      aria-label={todayCopy.nextTurnBadge}
      className="rounded-card bg-surface p-6 ring-1 ring-border/25"
    >
      <p className="text-xs font-bold uppercase tracking-wide text-accent">
        {todayCopy.nextTurnBadge}
      </p>
      <p className="mt-1 text-2xl font-bold tracking-tight text-ink">{turn.customerName}</p>
      {turn.serviceNames.length > 0 ? (
        <p className="mt-1 text-sm text-ink-muted">{turn.serviceNames.join(' · ')}</p>
      ) : null}
      <p className="mt-2 text-sm font-semibold text-ink">{scheduleLabel}</p>

      {errorMessage ? (
        <p
          role="alert"
          className="mt-3 rounded-2xl bg-status-late px-3 py-2 text-sm font-medium text-status-late-ink"
        >
          {errorMessage}
        </p>
      ) : null}

      <button
        type="button"
        disabled={isPending}
        onClick={handleStart}
        className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground disabled:opacity-60"
      >
        {todayCopy.startSessionCta}
      </button>
    </section>
  );
}

interface PendingReceiptBannerProps {
  readonly receipt: PendingReceiptBannerView;
  readonly copy: VerticalTodayCopy;
}

function formatCopBanner(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

/** One-tap shortcut on `Hoy` when a closed session still has a pending receipt. */
export function PendingReceiptBanner({ receipt, copy }: PendingReceiptBannerProps) {
  return (
    <section
      aria-label={copy.pendingReceiptBanner}
      className="rounded-card bg-surface p-6 ring-1 ring-border/25"
    >
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-accent">
            {copy.pendingReceiptBanner}
          </p>
          <p className="mt-1 text-xl font-bold tracking-tight text-ink">{receipt.customerName}</p>
        </div>
        <p className="text-2xl font-extrabold text-ink">{formatCopBanner(receipt.subtotalCop)}</p>
      </div>
      <Link
        href={`/hoy/recibo/${receipt.uuid}`}
        className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-sm font-semibold text-accent-foreground"
      >
        {copy.openPendingReceiptCta}
      </Link>
    </section>
  );
}
