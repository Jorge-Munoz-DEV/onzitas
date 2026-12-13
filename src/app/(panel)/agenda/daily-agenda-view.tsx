'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { BRAND } from '@/config/brand';
import {
  computeManualAppointmentEndLabel,
  getZonedTimeLabel,
  shiftCalendarDate,
  type AgendaActiveServiceOption,
  type AgendaAppointmentRecord,
  type AppointmentStatus,
  type DailyAgendaTimeline,
  type ManualBookingErrorCode,
} from '@/core';
import type { VerticalAgendaCopy } from '@/verticals';
import { createManualAppointmentAction } from './manual-booking-actions';

interface DailyAgendaViewProps {
  readonly copy: VerticalAgendaCopy;
  readonly todayDate: string;
  readonly selectedDate: string;
  readonly timeZone: string;
  readonly activeServices: readonly AgendaActiveServiceOption[];
  readonly timeline: DailyAgendaTimeline;
}

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

function formatLongAgendaDate(date: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function statusBadgeClasses(status: AppointmentStatus): string {
  switch (status) {
    case 'confirmada':
    case 'completada':
      return 'bg-status-done text-status-done-ink';
    case 'en_curso':
      return 'bg-status-active text-status-active-ink';
    case 'cancelada':
    case 'no_asistio':
      return 'bg-status-late text-status-late-ink';
    case 'programada':
      return 'bg-status-waiting text-status-waiting-ink';
  }
}

function manualErrorMessage(code: ManualBookingErrorCode, copy: VerticalAgendaCopy): string {
  switch (code) {
    case 'invalid_input':
      return copy.errors.invalidInput;
    case 'slot_taken':
      return copy.errors.slotTaken;
    case 'slot_in_past':
      return copy.errors.slotInPast;
    case 'outside_working_hours':
      return copy.errors.outsideWorkingHours;
    case 'break_conflict':
      return copy.errors.breakConflict;
    case 'time_off_conflict':
      return copy.errors.timeOffConflict;
    case 'service_not_available':
      return copy.errors.serviceNotAvailable;
    case 'unauthorized':
    case 'unavailable':
    case 'upstream_error':
      return copy.errors.generic;
  }
}

function AppointmentCard({
  appointment,
  startTimeLabel,
  endTimeLabel,
  copy,
}: {
  readonly appointment: AgendaAppointmentRecord;
  readonly startTimeLabel: string;
  readonly endTimeLabel: string;
  readonly copy: VerticalAgendaCopy;
}) {
  const servicesSummary = appointment.services
    .map((service) => service.name)
    .join(' + ');

  return (
    <div className="rounded-2xl bg-canvas p-4 ring-1 ring-border/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex rounded-pill bg-primary px-3 py-1 font-mono text-xs font-bold text-primary-foreground">
          {startTimeLabel}–{endTimeLabel}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex rounded-pill bg-surface-muted px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-border/25">
            {copy.originLabels[appointment.origin]}
          </span>
          <span
            className={`inline-flex rounded-pill px-2.5 py-1 text-xs font-bold ${statusBadgeClasses(
              appointment.status,
            )}`}
          >
            {copy.statusLabels[appointment.status]}
          </span>
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-ink">{appointment.customerName}</p>
          {appointment.customerPhone ? (
            <p className="mt-0.5 font-mono text-xs font-medium text-ink-muted">
              {appointment.customerPhone}
            </p>
          ) : null}
        </div>
        <p className="shrink-0 font-mono text-base font-extrabold text-ink">
          {formatCop(appointment.totalPriceCop)}
        </p>
      </div>

      <p className="mt-2 text-sm text-ink-muted">
        {servicesSummary} · {appointment.totalDurationMin} {copy.minutesShortUnit}
      </p>
    </div>
  );
}

export function DailyAgendaView({
  copy,
  todayDate,
  selectedDate,
  timeZone,
  activeServices,
  timeline,
}: DailyAgendaViewProps) {
  const router = useRouter();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [selectedServiceUuids, setSelectedServiceUuids] = useState<readonly string[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState(`${BRAND.defaultCountryCallingCode} `);
  const [errorCode, setErrorCode] = useState<ManualBookingErrorCode | null>(null);
  const [savedNoticeVisible, setSavedNoticeVisible] = useState(false);
  const [isPending, startTransition] = useTransition();
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const previousDate = shiftCalendarDate(selectedDate, -1) ?? selectedDate;
  const nextDate = shiftCalendarDate(selectedDate, 1) ?? selectedDate;
  const formattedDayTitle = formatLongAgendaDate(selectedDate, timeZone);

  useEffect(() => {
    setIsFormOpen(false);
    setErrorCode(null);
  }, [selectedDate]);

  useEffect(() => {
    if (isFormOpen) {
      nameInputRef.current?.focus();
    }
  }, [isFormOpen]);

  const selectedServices = activeServices.filter((service) =>
    selectedServiceUuids.includes(service.uuid),
  );
  const totalPriceCop = selectedServices.reduce((sum, service) => sum + service.priceCop, 0);
  const totalDurationMin = selectedServices.reduce((sum, service) => sum + service.durationMin, 0);
  const previewEndTime = computeManualAppointmentEndLabel(
    selectedDate,
    startTime,
    totalDurationMin,
    timeZone,
  );

  function openManualBookingAt(slotTimeLabel: string) {
    const firstService = activeServices[0];
    if (!firstService) {
      return;
    }
    setSavedNoticeVisible(false);
    setErrorCode(null);
    setStartTime(slotTimeLabel);
    setSelectedServiceUuids((prev) => {
      const stillValid = prev.filter((uuid) =>
        activeServices.some((service) => service.uuid === uuid),
      );
      return stillValid.length > 0 ? stillValid : [firstService.uuid];
    });
    setIsFormOpen(true);
  }

  function toggleService(uuid: string) {
    setErrorCode(null);
    setSelectedServiceUuids((prev) =>
      prev.includes(uuid) ? prev.filter((item) => item !== uuid) : [...prev, uuid],
    );
  }

  function handleCancelForm() {
    setIsFormOpen(false);
    setErrorCode(null);
  }

  function handleDateInputChange(nextValue: string) {
    if (!nextValue) {
      return;
    }
    setSavedNoticeVisible(false);
    router.push(`/agenda?date=${encodeURIComponent(nextValue)}`);
  }

  function handleManualSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCode(null);
    setSavedNoticeVisible(false);

    if (selectedServiceUuids.length === 0) {
      setErrorCode('invalid_input');
      return;
    }

    startTransition(async () => {
      const result = await createManualAppointmentAction({
        date: selectedDate,
        startTime,
        serviceUuids: selectedServiceUuids,
        customerName,
        phone,
      });

      if (!result.ok) {
        setErrorCode(result.code);
        return;
      }

      setCustomerName('');
      setPhone(`${BRAND.defaultCountryCallingCode} `);
      setIsFormOpen(false);
      setSavedNoticeVisible(true);
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="daily-agenda-heading"
      className="rounded-card bg-surface p-6 ring-1 ring-border/25"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="daily-agenda-heading" className="text-xl font-bold text-ink">
            {copy.daySectionTitle}
          </h2>
          <p className="mt-1 text-sm font-semibold capitalize text-ink-muted">
            {formattedDayTitle}
          </p>
        </div>

        {timeline.isWorkingDay && timeline.workingHoursLabel ? (
          <span className="inline-flex rounded-pill bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent">
            {copy.workingHoursPrefix}: {timeline.workingHoursLabel}
          </span>
        ) : (
          <span className="inline-flex rounded-pill bg-surface-muted px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-border/30">
            {copy.closedDayBadge}
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Link
          className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border bg-surface px-3 text-center text-xs font-semibold text-ink hover:bg-surface-muted"
          href={`/agenda?date=${encodeURIComponent(previousDate)}`}
          onClick={() => setSavedNoticeVisible(false)}
        >
          {copy.previousDayAction}
        </Link>
        <Link
          aria-current={selectedDate === todayDate ? 'date' : undefined}
          className={`inline-flex min-h-12 items-center justify-center rounded-pill px-3 text-center text-xs font-semibold ${
            selectedDate === todayDate
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-surface text-ink hover:bg-surface-muted'
          }`}
          href={`/agenda?date=${encodeURIComponent(todayDate)}`}
          onClick={() => setSavedNoticeVisible(false)}
        >
          {copy.todayAction}
        </Link>
        <Link
          className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border bg-surface px-3 text-center text-xs font-semibold text-ink hover:bg-surface-muted"
          href={`/agenda?date=${encodeURIComponent(nextDate)}`}
          onClick={() => setSavedNoticeVisible(false)}
        >
          {copy.nextDayAction}
        </Link>
      </div>

      <label className="mt-3 block text-sm font-semibold text-ink">
        {copy.dateInputLabel}
        <input
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink"
          onChange={(event) => handleDateInputChange(event.currentTarget.value)}
          type="date"
          value={selectedDate}
        />
      </label>

      {savedNoticeVisible ? (
        <p
          className="mt-4 rounded-2xl bg-status-done px-4 py-3 text-sm font-semibold text-status-done-ink"
          role="status"
        >
          {copy.savedManualNotice}
        </p>
      ) : null}

      {isFormOpen ? (
        <form
          aria-labelledby="manual-booking-heading"
          className="mt-5 space-y-4 rounded-2xl bg-accent-soft p-5 ring-1 ring-border/35"
          onSubmit={handleManualSubmit}
        >
          <div>
            <h3 id="manual-booking-heading" className="text-lg font-bold text-ink">
              {copy.manualFormTitle}
            </h3>
            <p className="mt-0.5 text-xs leading-5 text-ink-muted">{copy.manualFormSubtitle}</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-ink">
              {copy.startTimeLabel}
              <input
                className="mt-1.5 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 font-mono text-base font-normal text-ink"
                onChange={(event) => {
                  setErrorCode(null);
                  setStartTime(event.currentTarget.value);
                }}
                required
                step={300}
                type="time"
                value={startTime}
              />
            </label>

            <div className="flex flex-col justify-end rounded-2xl bg-surface px-4 py-3 ring-1 ring-border/25">
              <span className="text-xs font-semibold text-ink-muted">
                {copy.endTimePreviewLabel}
              </span>
              <span className="mt-0.5 font-mono text-base font-bold text-ink">
                {previewEndTime ?? '—'} · {totalDurationMin} {copy.minutesShortUnit}
              </span>
            </div>
          </div>

          <label className="block text-sm font-semibold text-ink">
            {copy.customerNameLabel}
            <input
              autoComplete="name"
              className="mt-1.5 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink"
              maxLength={80}
              minLength={2}
              onChange={(event) => {
                setErrorCode(null);
                setCustomerName(event.currentTarget.value);
              }}
              placeholder={copy.customerNamePlaceholder}
              ref={nameInputRef}
              required
              type="text"
              value={customerName}
            />
          </label>

          <div>
            <label className="block text-sm font-semibold text-ink" htmlFor="manual-booking-phone">
              {copy.phoneLabel}
            </label>
            <input
              autoComplete="tel"
              className="mt-1.5 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 font-mono text-base font-normal text-ink"
              id="manual-booking-phone"
              inputMode="tel"
              maxLength={24}
              onChange={(event) => {
                setErrorCode(null);
                setPhone(event.currentTarget.value);
              }}
              required
              type="tel"
              value={phone}
            />
            <p className="mt-1 text-xs text-ink-muted">{copy.phoneHint}</p>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold text-ink">{copy.servicesLabel}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {activeServices.map((service) => {
                const selected = selectedServiceUuids.includes(service.uuid);
                return (
                  <button
                    aria-pressed={selected}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border bg-surface text-ink hover:bg-surface-muted'
                    }`}
                    key={service.uuid}
                    onClick={() => toggleService(service.uuid)}
                    type="button"
                  >
                    {service.name} · {service.durationMin} {copy.minutesShortUnit} ·{' '}
                    {formatCop(service.priceCop)}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex items-baseline justify-between rounded-2xl bg-surface px-4 py-3 ring-1 ring-border/25">
            <span className="text-sm font-semibold text-ink-muted">
              {copy.totalLabel} ({totalDurationMin} {copy.minutesShortUnit})
            </span>
            <span className="font-mono text-xl font-extrabold text-ink">
              {formatCop(totalPriceCop)}
            </span>
          </div>

          {errorCode ? (
            <p
              className="rounded-2xl bg-status-late px-4 py-3 text-sm font-semibold text-status-late-ink"
              role="alert"
            >
              {manualErrorMessage(errorCode, copy)}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-5 text-sm font-semibold text-accent-foreground hover:opacity-95 disabled:cursor-wait disabled:opacity-70"
              disabled={isPending}
              type="submit"
            >
              {isPending ? copy.savingManualLabel : copy.saveManualAction}
            </button>
            <button
              className="inline-flex min-h-12 w-full items-center justify-center rounded-pill border border-border bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-60"
              disabled={isPending}
              onClick={handleCancelForm}
              type="button"
            >
              {copy.cancelManualAction}
            </button>
          </div>
        </form>
      ) : null}

      {timeline.blocks.length === 0 ? (
        <div className="mt-5 rounded-2xl bg-canvas p-6 text-center ring-1 ring-border/25">
          <p className="text-base font-bold text-ink">
            {timeline.isWorkingDay ? copy.emptyDayTitle : copy.emptyClosedTitle}
          </p>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            {timeline.isWorkingDay ? copy.emptyDayHint : copy.emptyClosedHint}
          </p>
        </div>
      ) : (
        <ol aria-label={copy.timelineAriaLabel} className="mt-5 space-y-3">
          {timeline.blocks.map((block) => {
            if (block.kind === 'appointment') {
              return (
                <li key={`appointment-${block.appointment.uuid}`}>
                  <AppointmentCard
                    appointment={block.appointment}
                    copy={copy}
                    endTimeLabel={block.endTimeLabel}
                    startTimeLabel={block.startTimeLabel}
                  />
                </li>
              );
            }

            if (block.kind === 'break') {
              return (
                <li
                  className="flex items-center justify-between gap-3 rounded-2xl bg-surface-muted px-4 py-3.5 ring-1 ring-border/25"
                  key={`break-${block.startsAt}`}
                >
                  <span className="font-mono text-xs font-bold text-ink">
                    {block.startTimeLabel}–{block.endTimeLabel}
                  </span>
                  <span className="text-sm font-semibold text-ink">{copy.breakBlockTitle}</span>
                </li>
              );
            }

            if (block.kind === 'time_off') {
              return (
                <li
                  className="rounded-2xl bg-surface-muted px-4 py-3.5 ring-1 ring-border/25"
                  key={`time-off-${block.timeOff.uuid}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-ink">
                      {block.startTimeLabel}–{block.endTimeLabel}
                    </span>
                    <span className="text-sm font-semibold text-ink">
                      {copy.timeOffBlockTitle}
                    </span>
                  </div>
                  {block.timeOff.reason ? (
                    <p className="mt-1 text-xs text-ink-muted">{block.timeOff.reason}</p>
                  ) : null}
                </li>
              );
            }

            return (
              <li
                className="rounded-2xl bg-canvas p-4 ring-1 ring-border/30"
                key={`free-${block.startsAt}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-ink">
                    {block.startTimeLabel}–{block.endTimeLabel}
                  </span>
                  <span className="inline-flex rounded-pill bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
                    {copy.freeSlotTitle} · {block.durationMin} {copy.minutesShortUnit}
                  </span>
                </div>

                {activeServices.length === 0 ? (
                  <p className="mt-2 text-xs text-ink-muted">{copy.freeSlotNoServicesHint}</p>
                ) : (
                  <>
                    <p className="mt-2 text-xs text-ink-muted">{copy.freeSlotTapHint}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {block.candidateStarts.map((candidate) => (
                        <button
                          className="inline-flex min-h-12 items-center justify-center rounded-pill border border-border bg-surface px-4 text-xs font-bold text-ink hover:bg-accent-soft"
                          key={candidate.startsAt}
                          onClick={() => openManualBookingAt(candidate.timeLabel)}
                          type="button"
                        >
                          {copy.bookAtPrefix} {candidate.timeLabel}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {timeline.inactiveAppointments.length > 0 ? (
        <div className="mt-7 border-t border-border/20 pt-5">
          <h3 className="text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
            {copy.inactiveSectionTitle}
          </h3>
          <ul aria-label={copy.inactiveListAriaLabel} className="mt-3 space-y-2.5">
            {timeline.inactiveAppointments.map((appointment) => {
              const startLabel = getZonedTimeLabel(appointment.startsAt, timeZone);
              const endLabel = getZonedTimeLabel(appointment.endsAt, timeZone);

              return (
                <li key={`inactive-${appointment.uuid}`}>
                  <AppointmentCard
                    appointment={appointment}
                    copy={copy}
                    endTimeLabel={endLabel}
                    startTimeLabel={startLabel}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
