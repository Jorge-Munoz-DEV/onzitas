'use client';

import Link from 'next/link';
import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createSupabaseBrowserClient } from '@/adapters/supabase/browser';
import { getZonedTimeLabel } from '@/core';
import type { VerticalTodayCopy } from '@/verticals/types';
import { QueueEntryActions } from './queue-controls';
import type { QueueDayEntryView } from '@/adapters/queue/professional-queue';

interface TodayQueueProps {
  readonly professionalId: number;
  readonly timeZone: string;
  readonly entries: readonly QueueDayEntryView[];
  readonly workingToday: boolean;
  readonly hasActiveSession: boolean;
  readonly sessionAlreadyActiveError: string;
  readonly copy: VerticalTodayCopy;
}

export function TodayQueue({
  professionalId,
  timeZone,
  entries,
  workingToday,
  hasActiveSession,
  sessionAlreadyActiveError,
  copy,
}: TodayQueueProps) {
  const router = useRouter();

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return;
    }
    const channel = supabase
      .channel(`professional-queue:${professionalId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'queue_entries',
          filter: `professional_id=eq.${professionalId}`,
        },
        () => {
          router.refresh();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [professionalId, router]);

  const renderedEntries = useMemo(
    () =>
      entries.map((entry) => ({
        ...entry,
        estimatedLabel: entry.estimatedStartAt
          ? getZonedTimeLabel(entry.estimatedStartAt, timeZone)
          : copy.queueEstimatePending,
      })),
    [copy.queueEstimatePending, entries, timeZone],
  );

  if (entries.length === 0) {
    return (
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="text-lg font-semibold text-ink">{copy.emptyQueueTitle}</h2>
        <p className="mt-1 text-sm text-ink-muted">{copy.emptyQueueHint}</p>
        <Link
          href="/perfil"
          className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
        >
          {copy.showQrCta}
        </Link>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="today-queue-heading"
      className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="today-queue-heading" className="text-lg font-semibold text-ink">
          {copy.queueSectionTitle}
        </h2>
        <span className="inline-flex items-center gap-2 rounded-pill bg-status-active px-3 py-1 text-xs font-bold text-status-active-ink">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-active-ink" />
          {copy.queueLiveBadge}
        </span>
      </div>

      {!workingToday ? (
        <p className="mt-3 rounded-2xl bg-surface-muted px-4 py-3 text-sm text-ink-muted">
          {copy.queueEstimatePending}
        </p>
      ) : null}

      <ol className="mt-4 space-y-3">
        {renderedEntries.map((entry) => (
          <li
            key={entry.uuid}
            className="rounded-2xl bg-canvas p-4 ring-1 ring-border/20"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-primary text-base font-bold text-primary-foreground">
                {entry.position}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold text-ink">
                  {entry.customerName || entry.customerPhone}
                </p>
                <p className="mt-0.5 truncate text-sm text-ink-muted">
                  {entry.serviceNames.join(' · ')}
                </p>
                <p className="mt-2 text-sm font-semibold text-ink">
                  {copy.queueEstimatedLabel}:{' '}
                  <span className="text-accent">{entry.estimatedLabel}</span>
                </p>
                {entry.status === 'llamado' ? (
                  <p className="mt-2 inline-flex rounded-pill bg-status-active px-3 py-1 text-xs font-bold text-status-active-ink">
                    {copy.nextTurnBadge}
                  </p>
                ) : null}
                {entry.exceedsShift ? (
                  <p className="mt-2 inline-flex rounded-pill bg-status-late px-3 py-1 text-xs font-bold text-status-late-ink">
                    {copy.exceedsShiftBadge}
                  </p>
                ) : null}
                {entry.status === 'esperando' || entry.status === 'llamado' ? (
                  <QueueEntryActions
                    queueUuid={entry.uuid}
                    status={entry.status}
                    hasActiveSession={hasActiveSession}
                    sessionAlreadyActiveError={sessionAlreadyActiveError}
                    copy={copy}
                  />
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
