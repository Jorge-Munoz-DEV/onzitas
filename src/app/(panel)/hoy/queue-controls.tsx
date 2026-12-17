'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { FreedGapView, LateAppointmentView } from '@/adapters/queue/professional-queue';
import type {
  LateAppointmentAction,
  ProfessionalQueueErrorCode,
  ProfessionalQueueResult,
  ProfessionalQueueStatusTarget,
} from '@/core';
import type { VerticalTodayCopy } from '@/verticals/types';
import {
  adjustQueueOffsetAction,
  resolveLateAppointmentAction,
  sendSlotAvailableOfferAction,
  setQueueStatusAction,
} from '../_lib/queue-actions';
import { startSessionAction } from '../_lib/session-actions';

const BUTTON_BASE =
  'inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill px-4 text-sm font-semibold disabled:opacity-60';

const CONFLICT_ERROR_CODES = new Set<ProfessionalQueueErrorCode>([
  'slot_taken',
  'outside_working_hours',
  'break_conflict',
  'time_off_conflict',
]);

/** Runs a queue mutation, refreshes the server data and exposes a shared error flag. */
function useQueueMutation(resolveError: (code: ProfessionalQueueErrorCode) => string) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(task: () => Promise<ProfessionalQueueResult>) {
    if (isPending) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        setError(resolveError(result.code));
      }
      router.refresh();
    });
  }

  return { run, isPending, error };
}

function ErrorNotice({ message }: { readonly message: string | null }) {
  return message ? (
    <p role="alert" className="mt-2 rounded-2xl bg-status-late px-3 py-2 text-sm font-medium text-status-late-ink">
      {message}
    </p>
  ) : null;
}

interface QueueEntryActionsProps {
  readonly queueUuid: string;
  readonly status: 'esperando' | 'llamado';
  readonly hasActiveSession: boolean;
  readonly sessionAlreadyActiveError: string;
  readonly copy: VerticalTodayCopy;
}

/** Per-turn controls: start session (T-028), call, mark absent (T-026) and +/-5 min offset (T-027). */
export function QueueEntryActions({
  queueUuid,
  status,
  hasActiveSession,
  sessionAlreadyActiveError,
  copy,
}: QueueEntryActionsProps) {
  const router = useRouter();
  const { run, isPending, error } = useQueueMutation(() => copy.actionErrorNotice);
  const [starting, startSessionTransition] = useTransition();
  const [startError, setStartError] = useState<string | null>(null);

  const setStatus = (targetStatus: ProfessionalQueueStatusTarget) =>
    run(() => setQueueStatusAction({ queueUuid, targetStatus }));
  const shift = (deltaMin: number) => run(() => adjustQueueOffsetAction({ queueUuid, deltaMin }));

  const handleStart = () => {
    if (isPending || starting) {
      return;
    }
    setStartError(null);
    startSessionTransition(async () => {
      const result = await startSessionAction({
        sourceType: 'queue_entry',
        sourceUuid: queueUuid,
      });
      if (!result.ok) {
        setStartError(
          result.code === 'session_already_active'
            ? sessionAlreadyActiveError
            : copy.actionErrorNotice,
        );
        router.refresh();
        return;
      }
      router.push('/hoy/sesion');
      router.refresh();
    });
  };

  const disabled = isPending || starting;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        {!hasActiveSession ? (
          <button
            type="button"
            disabled={disabled}
            onClick={handleStart}
            className={`${BUTTON_BASE} bg-accent text-accent-foreground`}
          >
            {copy.startSessionCta}
          </button>
        ) : null}
        {status === 'esperando' ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setStatus('llamado')}
            className={`${BUTTON_BASE} bg-primary text-primary-foreground`}
          >
            {copy.callCta}
          </button>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          onClick={() => setStatus('ausente')}
          className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/25`}
        >
          {copy.markAbsentCta}
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-label={copy.offsetEarlierAriaLabel}
          onClick={() => shift(-5)}
          className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/25`}
        >
          −5
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-label={copy.offsetLaterAriaLabel}
          onClick={() => shift(5)}
          className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/25`}
        >
          +5
        </button>
      </div>
      <ErrorNotice message={startError ?? error} />
    </div>
  );
}

interface LateAppointmentsPanelProps {
  readonly appointments: readonly LateAppointmentView[];
  readonly copy: VerticalTodayCopy;
}

/** Appointments past `late_tolerance_min`: wait, move to the queue or mark no-show (T-026). */
export function LateAppointmentsPanel({ appointments, copy }: LateAppointmentsPanelProps) {
  const { run, isPending, error } = useQueueMutation((code) =>
    CONFLICT_ERROR_CODES.has(code) ? copy.lateWaitConflictNotice : copy.actionErrorNotice,
  );

  if (appointments.length === 0) {
    return null;
  }

  const resolve = (appointmentUuid: string, action: LateAppointmentAction) =>
    run(() => resolveLateAppointmentAction({ appointmentUuid, action }));

  return (
    <section
      aria-labelledby="late-appointments-heading"
      className="rounded-card bg-surface p-5 ring-1 ring-border/25"
    >
      <h2 id="late-appointments-heading" className="text-lg font-semibold text-ink">
        {copy.lateAppointmentTitle}
      </h2>
      <ul className="mt-3 space-y-3">
        {appointments.map((appointment) => (
          <li key={appointment.uuid} className="rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
            <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-ink">
              <span>{appointment.customerName}</span>
              <span className="rounded-pill bg-status-late px-3 py-1 text-xs font-bold text-status-late-ink">
                {copy.lateBadge} · {appointment.minutesLate} min
              </span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => resolve(appointment.uuid, 'wait')}
                className={`${BUTTON_BASE} bg-primary text-primary-foreground`}
              >
                {copy.waitTenMinCta}
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => resolve(appointment.uuid, 'move_to_queue')}
                className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/25`}
              >
                {copy.moveToQueueCta}
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => resolve(appointment.uuid, 'no_show')}
                className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/25`}
              >
                {copy.noShowCta}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <ErrorNotice message={error} />
    </section>
  );
}

interface FreedGapPromptProps {
  readonly gap: FreedGapView | null;
  readonly copy: VerticalTodayCopy;
}

/** Suggests calling the first waiting turn that fits the free gap (T-026) or alerting it by WhatsApp (T-037). */
export function FreedGapPrompt({ gap, copy }: FreedGapPromptProps) {
  const router = useRouter();
  const { run, isPending, error } = useQueueMutation(() => copy.actionErrorNotice);
  const [isSendingOffer, startOfferTransition] = useTransition();
  const [offerMessage, setOfferMessage] = useState<{
    readonly tone: 'ok' | 'error';
    readonly text: string;
  } | null>(null);

  if (!gap) {
    return null;
  }

  const handleNotifySlot = () => {
    if (isSendingOffer || isPending) {
      return;
    }
    setOfferMessage(null);
    startOfferTransition(async () => {
      try {
        const result = await sendSlotAvailableOfferAction();
        if (!result.ok) {
          setOfferMessage({ tone: 'error', text: copy.actionErrorNotice });
        } else if (
          result.status === 'blocked_opt_out' ||
          result.status === 'blocked_limit' ||
          result.status === 'blocked_quiet_hours' ||
          result.status === 'failed'
        ) {
          setOfferMessage({ tone: 'error', text: copy.actionErrorNotice });
        } else {
          setOfferMessage({ tone: 'ok', text: copy.freeSlotNotifyNotice });
        }
        router.refresh();
      } catch {
        setOfferMessage({ tone: 'error', text: copy.actionErrorNotice });
      }
    });
  };

  return (
    <section
      aria-label={copy.freeSlotPrompt}
      className="rounded-card bg-surface-muted p-5 ring-1 ring-border/25"
    >
      <p className="text-sm font-semibold text-ink">{copy.freeSlotPrompt}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isPending || isSendingOffer}
          onClick={() => run(() => setQueueStatusAction({ queueUuid: gap.entryUuid, targetStatus: 'llamado' }))}
          className={`${BUTTON_BASE} bg-accent text-accent-foreground`}
        >
          {copy.freeSlotCallCta.replace('{name}', gap.customerName)}
        </button>
        <button
          type="button"
          disabled={isPending || isSendingOffer}
          onClick={handleNotifySlot}
          className={`${BUTTON_BASE} bg-surface text-ink ring-1 ring-border/30`}
        >
          {copy.freeSlotNotifyCta}
        </button>
      </div>
      {offerMessage ? (
        <p
          role="status"
          className={`mt-3 rounded-2xl px-4 py-2.5 text-sm font-medium ${
            offerMessage.tone === 'ok'
              ? 'bg-status-done text-status-done-ink'
              : 'bg-status-late text-status-late-ink'
          }`}
        >
          {offerMessage.text}
        </p>
      ) : null}
      <ErrorNotice message={error} />
    </section>
  );
}
