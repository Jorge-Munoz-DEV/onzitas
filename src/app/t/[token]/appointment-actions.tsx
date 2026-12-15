'use client';

import { useActionState, useState } from 'react';
import { SystemClock } from '@/adapters/clock/system-clock';
import { BRAND } from '@/config/brand';
import { buildAppointmentCalendarIcs, type AppointmentActionErrorCode } from '@/core';
import type { VerticalTokenCopy } from '@/verticals';
import { cancelAppointmentAction, confirmAttendanceAction } from './actions';
import { INITIAL_APPOINTMENT_ACTION_STATE } from './action-state';

export interface AppointmentCalendarPayload {
  readonly uuid: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly businessName: string;
  readonly servicesLabel: string;
  readonly location: string | null;
}

interface AppointmentActionsProps {
  readonly token: string;
  readonly copy: VerticalTokenCopy;
  readonly calendar: AppointmentCalendarPayload;
  readonly canConfirm: boolean;
  readonly canCancel: boolean;
  readonly showCancellationWindowClosed: boolean;
  readonly isCancelled: boolean;
}

function actionErrorMessage(
  errorCode: AppointmentActionErrorCode | undefined,
  kind: 'confirm' | 'cancel',
  copy: VerticalTokenCopy,
): string {
  if (errorCode === 'cancellation_window_closed') return copy.cancellationWindowClosed;
  if (errorCode === 'not_cancellable') return copy.cancelNotAllowed;
  if (errorCode === 'not_confirmable') return copy.confirmNotAllowed;
  if (errorCode === 'not_found') return copy.notFoundHint;
  return kind === 'confirm' ? copy.confirmError : copy.cancelError;
}

const browserClock = new SystemClock();

export function AppointmentActions({
  token,
  copy,
  calendar,
  canConfirm,
  canCancel,
  showCancellationWindowClosed,
  isCancelled,
}: AppointmentActionsProps) {
  const [confirmState, confirmFormAction, confirmPending] = useActionState(
    confirmAttendanceAction.bind(null, token),
    INITIAL_APPOINTMENT_ACTION_STATE,
  );
  const [cancelState, cancelFormAction, cancelPending] = useActionState(
    cancelAppointmentAction.bind(null, token),
    INITIAL_APPOINTMENT_ACTION_STATE,
  );
  const [askCancel, setAskCancel] = useState(false);
  const [calendarError, setCalendarError] = useState(false);

  function downloadCalendar() {
    try {
      const ics = buildAppointmentCalendarIcs(browserClock, {
        uid: calendar.uuid,
        startsAtIso: calendar.startsAt,
        endsAtIso: calendar.endsAt,
        summary: `${calendar.businessName} · ${calendar.servicesLabel}`,
        description: `${copy.tokenCaption}: ${window.location.origin}/t/${token}`,
        location: calendar.location,
        producerName: BRAND.name,
        producerSlug: BRAND.slug,
      });
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `cita-${calendar.uuid.slice(0, 8)}.ics`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setCalendarError(false);
    } catch {
      setCalendarError(true);
    }
  }

  const confirmError =
    confirmState.status === 'error'
      ? actionErrorMessage(confirmState.code, 'confirm', copy)
      : null;
  const cancelError =
    cancelState.status === 'error' ? actionErrorMessage(cancelState.code, 'cancel', copy) : null;

  return (
    <div className="space-y-3">
      {confirmState.status === 'success' ? (
        <p
          role="status"
          className="rounded-2xl bg-status-done px-4 py-3 text-sm font-semibold text-status-done-ink"
        >
          {copy.confirmedNotice}
        </p>
      ) : null}
      {cancelState.status === 'success' || isCancelled ? (
        <p
          role="status"
          className="rounded-2xl bg-surface-muted px-4 py-3 text-sm font-semibold text-ink"
        >
          {copy.cancelledNotice}
        </p>
      ) : null}

      {!isCancelled ? (
        <button
          type="button"
          onClick={downloadCalendar}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/30"
        >
          {copy.addToCalendarCta}
        </button>
      ) : null}
      {calendarError ? (
        <p role="alert" className="text-sm font-semibold text-status-late-ink">
          {copy.calendarError}
        </p>
      ) : null}

      {canConfirm ? (
        <form action={confirmFormAction}>
          <button
            type="submit"
            disabled={confirmPending}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
          >
            {confirmPending ? copy.confirmingLabel : copy.confirmAttendanceCta}
          </button>
        </form>
      ) : null}
      {confirmError ? (
        <p role="alert" className="text-sm font-semibold text-status-late-ink">
          {confirmError}
        </p>
      ) : null}

      {canCancel && !isCancelled ? (
        askCancel ? (
          <div className="rounded-2xl bg-status-late p-4">
            <p className="text-sm font-semibold text-status-late-ink">{copy.cancelConfirmPrompt}</p>
            <form action={cancelFormAction} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="submit"
                disabled={cancelPending}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
              >
                {cancelPending ? copy.cancellingLabel : copy.cancelConfirmCta}
              </button>
              <button
                type="button"
                onClick={() => setAskCancel(false)}
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-surface px-5 py-3 text-sm font-semibold text-ink ring-1 ring-border/30"
              >
                {copy.cancelKeepCta}
              </button>
            </form>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAskCancel(true)}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/30"
          >
            {copy.cancelCta}
          </button>
        )
      ) : null}
      {showCancellationWindowClosed && cancelState.status !== 'success' ? (
        <p className="text-center text-sm text-ink-muted">{copy.cancellationWindowClosed}</p>
      ) : null}
      {cancelError ? (
        <p role="alert" className="text-sm font-semibold text-status-late-ink">
          {cancelError}
        </p>
      ) : null}
    </div>
  );
}
