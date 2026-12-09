'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import {
  isValidWorkingHoursWeek,
  sortWorkingHoursForDisplay,
  type WorkingHoursDay,
} from '@/core';
import type { VerticalScheduleCopy } from '@/verticals/types';
import { saveScheduleAction } from './schedule-actions';

interface ScheduleEditorLabels {
  readonly startTime: string;
  readonly endTime: string;
  readonly breakStart: string;
  readonly breakEnd: string;
  readonly openStatus: string;
  readonly closedStatus: string;
}

interface ScheduleEditorProps {
  readonly copy: VerticalScheduleCopy;
  readonly weekdays: readonly string[];
  readonly labels: ScheduleEditorLabels;
  readonly initialDays: readonly WorkingHoursDay[];
}

type EditorMessage = 'idle' | 'saved' | 'error';

function normalizeWeek(initialDays: readonly WorkingHoursDay[]): WorkingHoursDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => {
    const match = initialDays.find((day) => day.dayOfWeek === dayOfWeek);
    return (
      match ?? {
        dayOfWeek,
        isWorking: false,
        startTime: '09:00',
        endTime: '19:00',
        breakStart: null,
        breakEnd: null,
      }
    );
  });
}

export function ScheduleEditor({ copy, weekdays, labels, initialDays }: ScheduleEditorProps) {
  const router = useRouter();
  const [days, setDays] = useState<WorkingHoursDay[]>(() => normalizeWeek(initialDays));
  const [message, setMessage] = useState<EditorMessage>('idle');
  const [isPending, startTransition] = useTransition();

  function updateDay(dayOfWeek: number, changes: Partial<WorkingHoursDay>) {
    setMessage('idle');
    setDays((current) =>
      current.map((day) => (day.dayOfWeek === dayOfWeek ? { ...day, ...changes } : day)),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValidWorkingHoursWeek(days)) {
      setMessage('error');
      return;
    }

    startTransition(async () => {
      const result = await saveScheduleAction({ days });
      if (result.status === 'saved') {
        setMessage('saved');
        router.refresh();
        return;
      }
      setMessage('error');
    });
  }

  return (
    <section
      aria-labelledby="schedule-heading"
      className="rounded-card bg-surface p-6 ring-1 ring-border/25"
    >
      <h2 id="schedule-heading" className="text-xl font-bold text-ink">
        {copy.title}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-muted">{copy.hint}</p>

      <form className="mt-5 space-y-3" onSubmit={handleSubmit}>
        {sortWorkingHoursForDisplay(days).map((day) => (
          <fieldset key={day.dayOfWeek} className="rounded-2xl border border-border/40 p-3">
            <legend className="sr-only">{weekdays[day.dayOfWeek]}</legend>
            <label className="flex min-h-12 items-center gap-3 font-semibold text-ink">
              <input
                checked={day.isWorking}
                className="h-5 w-5 accent-accent"
                onChange={(event) =>
                  updateDay(day.dayOfWeek, { isWorking: event.currentTarget.checked })
                }
                type="checkbox"
              />
              <span>{weekdays[day.dayOfWeek]}</span>
              <span className="ml-auto text-xs font-normal text-ink-muted">
                {day.isWorking ? labels.openStatus : labels.closedStatus}
              </span>
            </label>

            {day.isWorking ? (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-ink-muted">
                  {labels.startTime}
                  <input
                    className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    onChange={(event) =>
                      updateDay(day.dayOfWeek, { startTime: event.currentTarget.value })
                    }
                    required
                    type="time"
                    value={day.startTime}
                  />
                </label>
                <label className="text-xs font-semibold text-ink-muted">
                  {labels.endTime}
                  <input
                    className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    onChange={(event) =>
                      updateDay(day.dayOfWeek, { endTime: event.currentTarget.value })
                    }
                    required
                    type="time"
                    value={day.endTime}
                  />
                </label>
                <label className="text-xs font-semibold text-ink-muted">
                  {labels.breakStart}
                  <input
                    className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    onChange={(event) =>
                      updateDay(day.dayOfWeek, {
                        breakStart: event.currentTarget.value || null,
                      })
                    }
                    type="time"
                    value={day.breakStart ?? ''}
                  />
                </label>
                <label className="text-xs font-semibold text-ink-muted">
                  {labels.breakEnd}
                  <input
                    className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    onChange={(event) =>
                      updateDay(day.dayOfWeek, { breakEnd: event.currentTarget.value || null })
                    }
                    type="time"
                    value={day.breakEnd ?? ''}
                  />
                </label>
              </div>
            ) : null}
          </fieldset>
        ))}

        <div className="space-y-3 pt-2">
          {message === 'saved' ? (
            <p
              className="rounded-2xl bg-status-done px-4 py-3 text-sm font-medium text-status-done-ink"
              role="status"
            >
              {copy.savedMessage}
            </p>
          ) : null}
          {message === 'error' ? (
            <p
              className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
              role="alert"
            >
              {copy.invalidData}
            </p>
          ) : null}
          <button
            className="min-h-12 w-full rounded-pill bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            disabled={isPending}
            type="submit"
          >
            {isPending ? copy.savingLabel : copy.saveAction}
          </button>
        </div>
      </form>
    </section>
  );
}
