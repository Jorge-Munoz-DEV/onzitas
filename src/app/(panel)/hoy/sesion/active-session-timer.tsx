'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { SystemClock } from '@/adapters/clock/system-clock';
import type { ActiveProfessionalSessionView } from '@/adapters/session/professional-session';
import {
  applyOptimisticExtraToggle,
  computeSessionSubtotalCop,
  computeSessionTimer,
  type SessionExtraOption,
  type SessionLineItem,
  type SessionTimerSnapshot,
} from '@/core';
import type { VerticalActiveSessionCopy } from '@/verticals/types';
import { finishSessionAction, setSessionExtraAction } from '../../_lib/session-actions';

interface ActiveSessionTimerProps {
  readonly session: ActiveProfessionalSessionView;
  readonly initialSnapshot: SessionTimerSnapshot;
  readonly minutesShortUnit: string;
  readonly copy: VerticalActiveSessionCopy;
}

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

export function ActiveSessionTimer({
  session,
  initialSnapshot,
  minutesShortUnit,
  copy,
}: ActiveSessionTimerProps) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<SessionTimerSnapshot>(initialSnapshot);
  const [items, setItems] = useState<readonly SessionLineItem[]>(session.items);
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightExtrasRef = useRef(0);
  const hadMutationErrorRef = useRef(false);
  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (inFlightExtrasRef.current === 0) {
      setItems(session.items);
    }
  }, [session.items]);

  useEffect(() => {
    const clock = new SystemClock();
    const syncTimer = () => {
      setSnapshot(computeSessionTimer(clock, session.startedAt, session.targetDurationMin));
    };

    syncTimer();
    const interval = window.setInterval(syncTimer, 1000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncTimer();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [session.startedAt, session.targetDurationMin]);

  const extraOptions: readonly SessionExtraOption[] = session.extraOptions.map((option) => ({
    ...option,
    isSelected: items.some(
      (item) => item.isExtra && item.serviceUuid === option.serviceUuid,
    ),
  }));

  const subtotalCop = computeSessionSubtotalCop(items);

  function handleToggleExtra(option: SessionExtraOption) {
    if (isPending) {
      return;
    }

    const nextIncluded = !option.isSelected;
    setErrorMessage(null);
    setItems((current) => applyOptimisticExtraToggle(current, option, nextIncluded));

    inFlightExtrasRef.current += 1;
    mutationQueueRef.current = mutationQueueRef.current
      .then(async () => {
        try {
          const result = await setSessionExtraAction({
            sessionUuid: session.uuid,
            serviceUuid: option.serviceUuid,
            included: nextIncluded,
          });
          if (!result.ok) {
            hadMutationErrorRef.current = true;
            setErrorMessage(copy.actionErrorNotice);
          }
        } catch {
          hadMutationErrorRef.current = true;
          setErrorMessage(copy.actionErrorNotice);
        }
      })
      .finally(() => {
        inFlightExtrasRef.current = Math.max(0, inFlightExtrasRef.current - 1);
        if (inFlightExtrasRef.current === 0 && hadMutationErrorRef.current) {
          hadMutationErrorRef.current = false;
          router.refresh();
        }
      });
  }

  function handleFinish() {
    if (isPending) {
      return;
    }
    setErrorMessage(null);
    startTransition(async () => {
      try {
        await mutationQueueRef.current;
        const result = await finishSessionAction({ sessionUuid: session.uuid });
        if (!result.ok) {
          setErrorMessage(copy.actionErrorNotice);
          router.refresh();
          return;
        }
        router.push(`/hoy/recibo/${result.receiptUuid}`);
        router.refresh();
      } catch {
        setErrorMessage(copy.actionErrorNotice);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <p className="text-xs font-bold uppercase tracking-wide text-accent">{copy.title}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">{session.customerName}</h1>

        <div
          data-over-target={snapshot.isOverTarget ? 'true' : 'false'}
          className={`mt-4 rounded-card p-6 text-center transition-colors ${
            snapshot.isOverTarget
              ? 'bg-status-waiting text-status-waiting-ink'
              : 'bg-canvas text-ink ring-1 ring-border/25'
          }`}
        >
          <p
            aria-live="off"
            data-testid="session-timer-display"
            className="font-mono text-5xl font-extrabold tabular-nums tracking-tight"
          >
            {snapshot.formattedElapsed}
          </p>
          <p className="mt-2 text-sm font-semibold">
            {snapshot.isOverTarget ? copy.overTargetHint : copy.targetHint}
          </p>
        </div>

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-ink">{copy.extrasTitle}</h2>
          {extraOptions.length === 0 ? (
            <p className="mt-2 rounded-2xl bg-canvas p-4 text-sm text-ink-muted ring-1 ring-border/20">
              {copy.emptyExtrasHint}
            </p>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {extraOptions.map((option) => (
                <button
                  key={option.serviceUuid}
                  type="button"
                  aria-pressed={option.isSelected}
                  disabled={isPending}
                  onClick={() => handleToggleExtra(option)}
                  className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
                    option.isSelected
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-surface-muted text-ink ring-1 ring-border/30'
                  }`}
                >
                  {option.isSelected ? '✓' : '+'} {option.name} · {formatCop(option.priceCop)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-5">
          <h2 className="text-sm font-semibold text-ink">{copy.plannedServicesTitle}</h2>
          <ul className="mt-2 divide-y divide-border/15">
            {items.map((item, index) => (
              <li
                key={`${item.serviceUuid ?? 'custom'}-${item.isExtra ? 'extra' : 'base'}-${index}`}
                className="flex items-baseline justify-between gap-3 py-2 text-sm"
              >
                <span className="font-medium text-ink">
                  {item.serviceName}
                  {item.isExtra ? (
                    <span className="ml-1.5 inline-block rounded-pill bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                      {copy.extraBadge}
                    </span>
                  ) : null}
                  <span className="ml-1.5 text-xs text-ink-muted">
                    {item.plannedDurationMin} {minutesShortUnit}
                  </span>
                </span>
                <span className="font-bold text-ink">
                  {formatCop(item.unitPriceCop * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex items-baseline justify-between border-t border-border/20 pt-4">
          <span className="text-sm font-medium text-ink-muted">{copy.subtotalLabel}</span>
          <span
            data-testid="session-subtotal-display"
            className="text-3xl font-extrabold text-ink"
          >
            {formatCop(subtotalCop)}
          </span>
        </div>

        {errorMessage ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
          >
            {errorMessage}
          </p>
        ) : null}

        <button
          type="button"
          disabled={isPending}
          onClick={handleFinish}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground disabled:opacity-60"
        >
          {isPending ? copy.finishingLabel : copy.finishSessionCta}
        </button>
      </section>
    </div>
  );
}
