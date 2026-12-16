'use client';

import { useCallback, useEffect, useState } from 'react';
import { createSupabaseBrowserClient } from '@/adapters/supabase/browser';
import type { PredictionQueueStatus } from '@/core';
import type { VerticalQueueCopy, VerticalTokenCopy } from '@/verticals/types';
import { leaveQueueAction, refreshQueueStatusAction } from './queue-actions';

interface QueueLiveStatusProps {
  readonly token: string;
  readonly uuid: string;
  readonly initialStatus: PredictionQueueStatus;
  readonly initialPosition: number;
  readonly initialEstimatedStartAt: string | null;
  readonly initialEstimatedEndAt: string | null;
  readonly initialExceedsShift: boolean;
  readonly timezone: string;
  readonly copy: VerticalTokenCopy;
  readonly queueCopy: VerticalQueueCopy;
}

interface QueueState {
  readonly status: PredictionQueueStatus;
  readonly position: number;
  readonly estimatedStartAt: string | null;
  readonly estimatedEndAt: string | null;
  readonly exceedsShift: boolean;
}

const ACTIVE_STATUSES: readonly PredictionQueueStatus[] = ['esperando', 'llamado'];
const TERMINAL_STATUSES: readonly PredictionQueueStatus[] = [
  'completado',
  'ausente',
  'cancelado',
];

function formatTime(iso: string | null, timezone: string): string | null {
  if (!iso) {
    return null;
  }
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function QueueLiveStatus({
  token,
  uuid,
  initialStatus,
  initialPosition,
  initialEstimatedStartAt,
  initialEstimatedEndAt,
  initialExceedsShift,
  timezone,
  copy,
  queueCopy,
}: QueueLiveStatusProps) {
  const [state, setState] = useState<QueueState>({
    status: initialStatus,
    position: initialPosition,
    estimatedStartAt: initialEstimatedStartAt,
    estimatedEndAt: initialEstimatedEndAt,
    exceedsShift: initialExceedsShift,
  });
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState(false);
  const [refreshError, setRefreshError] = useState(false);

  const refresh = useCallback(async () => {
    const result = await refreshQueueStatusAction(token);
    if (!result.ok || !result.status) {
      setRefreshError(true);
      return;
    }
    setRefreshError(false);
    setState({
      status: result.status as PredictionQueueStatus,
      position: result.position ?? 0,
      estimatedStartAt: result.estimatedStartAt ?? null,
      estimatedEndAt: result.estimatedEndAt ?? null,
      exceedsShift: result.exceedsShift ?? false,
    });
  }, [token]);

  useEffect(() => {
    if (TERMINAL_STATUSES.includes(state.status)) {
      return;
    }

    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      ?.channel(`queue-entry:${uuid}`)
      .on('broadcast', { event: 'queue_updated' }, () => {
        void refresh();
      })
      .subscribe();

    const interval = window.setInterval(() => {
      void refresh();
    }, 45_000);

    return () => {
      window.clearInterval(interval);
      if (supabase && channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [refresh, state.status, uuid]);

  async function handleLeave() {
    setLeaving(true);
    setLeaveError(false);
    const result = await leaveQueueAction(token);
    setLeaving(false);
    if (!result.ok) {
      setLeaveError(true);
      return;
    }
    setConfirmingLeave(false);
    setState((current) => ({ ...current, status: 'cancelado' }));
  }

  const isActive = ACTIVE_STATUSES.includes(state.status);
  const estimatedStart = formatTime(state.estimatedStartAt, timezone);

  if (!isActive) {
    if (state.status === 'en_curso') {
      return (
        <section
          aria-live="polite"
          className="space-y-3 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6"
        >
          <span className="inline-flex items-center gap-2 rounded-pill bg-status-active px-3 py-1 text-xs font-bold text-status-active-ink">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-active-ink" />
            {copy.queueLiveBadge}
          </span>
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {copy.queueStatusLabels.en_curso}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">{copy.queueInProgressHint}</p>
        </section>
      );
    }

    if (state.status === 'completado') {
      return (
        <section className="space-y-2 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {copy.queueStatusLabels.completado}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">{copy.queueCompletedHint}</p>
        </section>
      );
    }

    if (state.status === 'ausente') {
      return (
        <section className="space-y-2 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {copy.queueStatusLabels.ausente}
          </h2>
          <p className="text-sm leading-6 text-ink-muted">{copy.queueAbsentHint}</p>
        </section>
      );
    }

    return (
      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
        <h2 className="text-xl font-bold tracking-tight text-ink">{copy.queueLeftTitle}</h2>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{copy.queueLeftHint}</p>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-pill bg-status-active px-3 py-1 text-xs font-bold text-status-active-ink">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-active-ink" />
          {copy.queueLiveBadge}
        </span>
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          {copy.queueStatusLabels[state.status]}
        </span>
      </div>

      <div aria-live="polite" aria-atomic="false">
        <p className="text-sm font-bold uppercase tracking-wide text-ink-muted">
          {queueCopy.positionLabel}
        </p>
        <p className="mt-1 text-4xl font-extrabold tracking-tight text-ink">{state.position}</p>

        <p className="mt-4 text-sm font-bold uppercase tracking-wide text-ink-muted">
          {queueCopy.estimatedStartLabel}
        </p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight text-ink">
          {estimatedStart ?? copy.queueEstimatePending}
        </p>
        {state.exceedsShift ? (
          <p className="mt-2 rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink">
            {copy.queueExceedsShiftNotice}
          </p>
        ) : null}
      </div>

      {refreshError ? (
        <p role="status" className="text-xs font-medium text-ink-muted">
          {copy.queueRefreshError}
        </p>
      ) : null}

      {confirmingLeave ? (
        <div className="space-y-2 rounded-2xl bg-canvas p-3 ring-1 ring-border/20">
          <p className="text-sm font-medium text-ink">{copy.queueLeaveConfirmPrompt}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleLeave}
              disabled={leaving}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-status-late px-5 py-3 text-sm font-semibold text-status-late-ink disabled:opacity-70"
            >
              {leaving ? copy.queueLeavingLabel : copy.queueLeaveConfirmCta}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingLeave(false)}
              disabled={leaving}
              className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-surface px-5 py-3 text-sm font-semibold text-ink ring-1 ring-border/35 disabled:opacity-70"
            >
              {copy.queueLeaveKeepCta}
            </button>
          </div>
          {leaveError ? (
            <p role="alert" className="text-sm font-medium text-status-late-ink">
              {copy.queueLeaveError}
            </p>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmingLeave(true)}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface px-5 py-3 text-sm font-semibold text-status-late-ink ring-1 ring-border/35"
        >
          {queueCopy.leaveQueueCta}
        </button>
      )}
    </section>
  );
}
