'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import {
  formatZonedDateTimeRange,
  isValidTimeOffRange,
  zonedDateTimeToUtcIso,
} from '@/core';
import type { VerticalTimeOffCopy } from '@/verticals/types';
import { createTimeOffAction, deleteTimeOffAction } from './time-off-actions';

export interface TimeOffBlock {
  readonly uuid: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly reason: string | null;
}

interface TimeOffManagerProps {
  readonly copy: VerticalTimeOffCopy;
  readonly timeZone: string;
  readonly today: string;
  readonly initialBlocks: readonly TimeOffBlock[];
}

type ManagerMessage = 'idle' | 'saved' | 'deleted' | 'invalid' | 'overlap';

export function TimeOffManager({ copy, timeZone, today, initialBlocks }: TimeOffManagerProps) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(today);
  const [startTime, setStartTime] = useState('10:00');
  const [endDate, setEndDate] = useState(today);
  const [endTime, setEndTime] = useState('11:00');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<ManagerMessage>('idle');
  const [deletingUuid, setDeletingUuid] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('idle');

    const startsAt = zonedDateTimeToUtcIso(startDate, startTime, timeZone);
    const endsAt = zonedDateTimeToUtcIso(endDate, endTime, timeZone);
    if (!startsAt || !endsAt || !isValidTimeOffRange({ startsAt, endsAt })) {
      setMessage('invalid');
      return;
    }

    startTransition(async () => {
      const result = await createTimeOffAction({ startDate, startTime, endDate, endTime, reason });
      if (result.status === 'saved') {
        setReason('');
        setMessage('saved');
        router.refresh();
        return;
      }
      setMessage(result.status === 'overlap' ? 'overlap' : 'invalid');
    });
  }

  function handleDelete(uuid: string) {
    setMessage('idle');
    setDeletingUuid(uuid);
    startTransition(async () => {
      const result = await deleteTimeOffAction({ uuid });
      setDeletingUuid(null);
      if (result.status === 'deleted') {
        setMessage('deleted');
        router.refresh();
        return;
      }
      setMessage('invalid');
    });
  }

  return (
    <section
      aria-labelledby="time-off-heading"
      className="rounded-card bg-surface p-6 ring-1 ring-border/25"
    >
      <h2 id="time-off-heading" className="text-xl font-bold text-ink">
        {copy.title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">{copy.hint}</p>

      <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-semibold text-ink">
            {copy.startDateLabel}
            <input
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onChange={(event) => {
                setStartDate(event.currentTarget.value);
                setEndDate(event.currentTarget.value);
              }}
              required
              type="date"
              value={startDate}
            />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.startTimeLabel}
            <input
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onChange={(event) => setStartTime(event.currentTarget.value)}
              required
              type="time"
              value={startTime}
            />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.endDateLabel}
            <input
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onChange={(event) => setEndDate(event.currentTarget.value)}
              required
              type="date"
              value={endDate}
            />
          </label>
          <label className="block text-sm font-semibold text-ink">
            {copy.endTimeLabel}
            <input
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              onChange={(event) => setEndTime(event.currentTarget.value)}
              required
              type="time"
              value={endTime}
            />
          </label>
        </div>
        <label className="block text-sm font-semibold text-ink">
          {copy.reasonLabel}
          <input
            className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
            maxLength={120}
            onChange={(event) => setReason(event.currentTarget.value)}
            placeholder={copy.reasonPlaceholder}
            value={reason}
          />
        </label>

        {message === 'saved' || message === 'deleted' ? (
          <p
            className="rounded-2xl bg-status-done px-4 py-3 text-sm font-medium text-status-done-ink"
            role="status"
          >
            {message === 'saved' ? copy.savedMessage : copy.deletedMessage}
          </p>
        ) : null}
        {message === 'invalid' || message === 'overlap' ? (
          <p
            className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
            role="alert"
          >
            {message === 'overlap' ? copy.overlapError : copy.invalidData}
          </p>
        ) : null}

        <button
          className="min-h-12 w-full rounded-pill bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          disabled={isPending}
          type="submit"
        >
          {isPending ? copy.savingLabel : copy.createAction}
        </button>
      </form>

      <div className="mt-7">
        <h3 className="text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
          {copy.upcomingTitle}
        </h3>

        {initialBlocks.length === 0 ? (
          <div className="mt-3 rounded-2xl bg-canvas p-5 text-center ring-1 ring-border/20">
            <p className="text-sm font-bold text-ink">{copy.emptyTitle}</p>
            <p className="mt-1 text-sm leading-6 text-ink-muted">{copy.emptyHint}</p>
          </div>
        ) : (
          <ul aria-label={copy.listAriaLabel} className="mt-3 space-y-2">
            {initialBlocks.map((block) => {
              const rangeLabel = formatZonedDateTimeRange(block.startsAt, block.endsAt, timeZone);
              return (
                <li
                  className="flex items-center justify-between gap-3 rounded-2xl bg-canvas p-4 ring-1 ring-border/20"
                  key={block.uuid}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{rangeLabel}</p>
                    {block.reason ? (
                      <p className="mt-0.5 text-xs text-ink-muted">{block.reason}</p>
                    ) : null}
                  </div>
                  <button
                    aria-label={`${copy.deleteAction}: ${rangeLabel}`}
                    className="inline-flex min-h-12 shrink-0 items-center rounded-pill border border-border px-4 text-xs font-semibold text-ink hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-wait disabled:opacity-60"
                    disabled={isPending && deletingUuid === block.uuid}
                    onClick={() => handleDelete(block.uuid)}
                    type="button"
                  >
                    {copy.deleteAction}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
