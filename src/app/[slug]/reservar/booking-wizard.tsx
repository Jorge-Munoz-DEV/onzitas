'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { BRAND } from '@/config/brand';
import { getZonedDateLabel, getZonedTimeLabel, normalizePhoneToE164 } from '@/core';
import type { PublicBusinessService } from '@/app/_lib/public-business';
import type { VerticalBookingCopy } from '@/verticals';

interface BookingWizardProps {
  readonly slug: string;
  readonly businessName: string;
  readonly timeZone: string;
  readonly services: readonly PublicBusinessService[];
  readonly copy: VerticalBookingCopy;
  readonly verticalKey: string;
  readonly themeVariables: CSSProperties;
}

interface BookingSlot {
  readonly startsAt: string;
  readonly endsAt: string;
}

interface BookingDay {
  readonly date: string;
  readonly slots: readonly BookingSlot[];
}

interface AvailabilityPayload {
  readonly ok: true;
  readonly timeZone: string;
  readonly days: readonly BookingDay[];
}

type SlotsStatus = 'idle' | 'loading' | 'ready' | 'error';
type Step = 0 | 1 | 2;

const STORAGE_KEY = `${BRAND.slug}:appointment-tokens`;

function isAvailabilityPayload(value: unknown): value is AvailabilityPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { ok?: unknown; timeZone?: unknown; days?: unknown };
  return candidate.ok === true && typeof candidate.timeZone === 'string' && Array.isArray(candidate.days);
}

function rememberAppointmentToken(token: string): void {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const previous = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
    const next = [token, ...previous.filter((item) => item !== token)].slice(0, 10);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private-mode or quota failures must never block the booking redirect.
  }
}

function errorMessageFor(code: string | null, copy: VerticalBookingCopy): string {
  switch (code) {
    case 'slot_taken':
      return copy.errors.slotTaken;
    case 'slot_unavailable':
    case 'slot_outside_window':
      return copy.errors.slotUnavailable;
    case 'rate_limited':
      return copy.errors.rateLimited;
    case 'customer_appointment_limit':
      return copy.errors.appointmentLimit;
    case 'business_not_found':
    case 'unavailable':
    case 'upstream_error':
      return copy.errors.businessUnavailable;
    case 'invalid_input':
    case 'data_policy_required':
    case 'request_rejected':
      return copy.errors.invalidData;
    default:
      return copy.errors.generic;
  }
}

function formatDayLabel(date: string, timeZone: string): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

export function BookingWizard({
  slug,
  businessName,
  timeZone: initialTimeZone,
  services,
  copy,
  verticalKey,
  themeVariables,
}: BookingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(0);
  const [selectedServiceUuids, setSelectedServiceUuids] = useState<readonly string[]>([]);
  const [timeZone, setTimeZone] = useState(initialTimeZone);
  const [days, setDays] = useState<readonly BookingDay[] | null>(null);
  const [slotsStatus, setSlotsStatus] = useState<SlotsStatus>('idle');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<BookingSlot | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState(`${BRAND.defaultCountryCallingCode} `);
  const [dataPolicyAccepted, setDataPolicyAccepted] = useState(false);
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState(false);
  const [nameInvalid, setNameInvalid] = useState(false);
  const [phoneInvalid, setPhoneInvalid] = useState(false);
  const availabilityRequestRef = useRef(0);
  const dayStripRef = useRef<HTMLDivElement | null>(null);

  const selectedServices = useMemo(
    () => services.filter((service) => selectedServiceUuids.includes(service.uuid)),
    [services, selectedServiceUuids],
  );
  const totalPriceCop = selectedServices.reduce((sum, service) => sum + service.price_cop, 0);
  const totalDurationMin = selectedServices.reduce((sum, service) => sum + service.duration_min, 0);

  async function loadAvailability(
    serviceUuids: readonly string[],
    preservedError: string | null = null,
  ) {
    const requestId = ++availabilityRequestRef.current;
    setStep(1);
    setSlotsStatus('loading');
    setDays(null);
    setSelectedSlot(null);
    setErrorMessage(preservedError);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    try {
      const response = await fetch(
        `/api/public/businesses/${encodeURIComponent(slug)}/availability?services=${encodeURIComponent(
          serviceUuids.join(','),
        )}`,
        { cache: 'no-store' },
      );
      const payload: unknown = await response.json();
      if (requestId !== availabilityRequestRef.current) {
        return;
      }
      if (!response.ok || !isAvailabilityPayload(payload)) {
        setSlotsStatus('error');
        return;
      }
      setTimeZone(payload.timeZone);
      setDays(payload.days);
      setSelectedDate((previousDate) => {
        if (
          previousDate &&
          payload.days.some((day) => day.date === previousDate && day.slots.length > 0)
        ) {
          return previousDate;
        }
        return payload.days.find((day) => day.slots.length > 0)?.date ?? null;
      });
      setSlotsStatus('ready');
    } catch {
      if (requestId === availabilityRequestRef.current) {
        setSlotsStatus('error');
      }
    }
  }

  const dayLabelFormatter = useMemo(
    () => ({
      format: (date: string) => formatDayLabel(date, timeZone),
    }),
    [timeZone],
  );
  const selectedDay = days?.find((day) => day.date === selectedDate) ?? null;

  function toggleService(uuid: string) {
    setErrorMessage(null);
    setSelectedServiceUuids((current) =>
      current.includes(uuid) ? current.filter((item) => item !== uuid) : [...current, uuid],
    );
  }

  function goToStep(nextStep: Step) {
    setErrorMessage(null);
    setStep(nextStep);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function continueFromServices() {
    if (selectedServiceUuids.length === 0) {
      return;
    }
    void loadAvailability(selectedServiceUuids);
  }

  function continueFromSchedule() {
    if (!selectedSlot) {
      return;
    }
    goToStep(2);
  }

  function selectSlot(slot: BookingSlot) {
    setSelectedSlot(slot);
    setErrorMessage(null);
  }

  function retryAvailability() {
    void loadAvailability(selectedServiceUuids);
  }

  function scrollDays(direction: -1 | 1) {
    dayStripRef.current?.scrollBy({ left: direction * 220, behavior: 'smooth' });
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlot) {
      return;
    }
    const trimmedName = customerName.trim();
    const isNameInvalid = trimmedName.length < 2 || trimmedName.length > 80;
    const isPhoneInvalid =
      normalizePhoneToE164(phone.trim(), BRAND.defaultCountryCallingCode) === null;
    setNameInvalid(isNameInvalid);
    setPhoneInvalid(isPhoneInvalid);
    if (isNameInvalid || isPhoneInvalid) {
      setErrorMessage(copy.errors.invalidData);
      return;
    }
    if (!dataPolicyAccepted) {
      setPolicyError(true);
      return;
    }
    setPolicyError(false);
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/public/businesses/${encodeURIComponent(slug)}/appointments`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serviceUuids: selectedServiceUuids,
            startsAt: selectedSlot.startsAt,
            customerName: customerName.trim(),
            phone: phone.trim(),
            dataPolicyAccepted,
            whatsappOptIn,
            website,
          }),
        },
      );
      const payload: unknown = await response.json();
      if (
        !response.ok ||
        typeof payload !== 'object' ||
        payload === null ||
        (payload as { ok?: unknown }).ok !== true ||
        typeof (payload as { accessToken?: unknown }).accessToken !== 'string'
      ) {
        const code =
          typeof payload === 'object' && payload !== null
            ? ((payload as { code?: unknown }).code as string | undefined) ?? null
            : null;
        const message = errorMessageFor(code, copy);
        setSubmitting(false);
        if (
          code === 'slot_taken' ||
          code === 'slot_unavailable' ||
          code === 'slot_outside_window'
        ) {
          void loadAvailability(selectedServiceUuids, message);
          return;
        }
        setErrorMessage(message);
        return;
      }

      const accessToken = (payload as { accessToken: string }).accessToken;
      rememberAppointmentToken(accessToken);
      router.push(`/t/${accessToken}`);
    } catch {
      setErrorMessage(copy.errors.generic);
      setSubmitting(false);
    }
  }

  const stepLabels = copy.stepLabels;

  return (
    <main
      data-vertical={verticalKey}
      style={themeVariables}
      className="min-h-dvh bg-canvas px-4 py-6 text-ink sm:py-10"
    >
      <div className="mx-auto w-full max-w-[560px] space-y-4">
        <header className="space-y-3">
          <Link
            href={`/${slug}`}
            className="inline-flex min-h-12 items-center text-sm font-semibold text-ink-muted underline-offset-4 hover:underline"
          >
            ← {businessName}
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{copy.title}</h1>
            <p className="mt-1 text-sm leading-6 text-ink-muted">{copy.subtitle}</p>
          </div>

          <ol className="flex flex-wrap gap-2" aria-label={copy.title}>
            {stepLabels.map((label, index) => {
              const isCurrent = index === step;
              return (
                <li
                  key={label}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`inline-flex min-h-9 items-center rounded-pill px-3 text-xs font-bold ${
                    isCurrent
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {copy.stepLabelPrefix} {index + 1} · {label}
                </li>
              );
            })}
          </ol>
        </header>

        {step === 0 ? (
          <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
            <h2 className="text-lg font-bold text-ink">{copy.stepServicesTitle}</h2>
            <p id="services-continue-hint" className="mt-1 text-sm text-ink-muted">
              {copy.servicesHint}
            </p>

            {services.length === 0 ? (
              <div className="mt-4 rounded-2xl bg-canvas p-5 text-center ring-1 ring-border/25">
                <p className="text-base font-bold text-ink">{copy.emptyServicesTitle}</p>
                <p className="mt-1 text-sm text-ink-muted">{copy.emptyServicesHint}</p>
              </div>
            ) : (
              <>
                <ul className="mt-4 space-y-2">
                  {services.map((service) => {
                    const checked = selectedServiceUuids.includes(service.uuid);
                    return (
                      <li key={service.uuid}>
                        <button
                          type="button"
                          aria-pressed={checked}
                          onClick={() => toggleService(service.uuid)}
                          className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors ${
                            checked
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-canvas text-ink ring-1 ring-border/30'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate">{service.name}</span>
                            <span
                              className={`mt-0.5 block text-xs font-medium ${
                                checked ? 'text-primary-foreground' : 'text-ink-muted'
                              }`}
                            >
                              {service.duration_min} {copy.minutesShortUnit}
                            </span>
                          </span>
                          <span className="shrink-0">{formatCop(service.price_cop)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      {copy.totalLabel}
                    </dt>
                    <dd className="mt-0.5 text-lg font-extrabold text-ink">
                      {formatCop(totalPriceCop)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      {copy.durationLabel}
                    </dt>
                    <dd className="mt-0.5 text-lg font-extrabold text-ink">
                      {totalDurationMin} {copy.minutesShortUnit}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    disabled={selectedServiceUuids.length === 0}
                    aria-describedby={
                      selectedServiceUuids.length === 0 ? 'services-continue-hint' : undefined
                    }
                    onClick={continueFromServices}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {copy.continueAction}
                  </button>
                </div>
              </>
            )}
          </section>
        ) : null}

        {step === 1 ? (
          <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-ink">{copy.stepDateTimeTitle}</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {selectedServices.length} · {totalDurationMin} {copy.minutesShortUnit}
                </p>
              </div>
              {slotsStatus === 'ready' && days && days.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={copy.previousDaysAction}
                    onClick={() => scrollDays(-1)}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface-muted px-3 text-base font-bold text-ink ring-1 ring-border/25"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    aria-label={copy.nextDaysAction}
                    onClick={() => scrollDays(1)}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface-muted px-3 text-base font-bold text-ink ring-1 ring-border/25"
                  >
                    →
                  </button>
                </div>
              ) : null}
            </div>

            {errorMessage ? (
              <p
                role="alert"
                className="mt-4 rounded-2xl bg-status-late px-4 py-3 text-sm font-semibold text-status-late-ink"
              >
                {errorMessage}
              </p>
            ) : null}

            {slotsStatus === 'loading' ? (
              <div role="status" className="mt-4 space-y-3">
                <span className="block h-12 w-full animate-pulse rounded-pill bg-surface-muted" />
                <span className="block h-24 w-full animate-pulse rounded-2xl bg-surface-muted" />
                <span className="sr-only">{copy.loadingSlotsLabel}</span>
              </div>
            ) : null}

            {slotsStatus === 'error' ? (
              <div role="alert" className="mt-4 rounded-2xl bg-status-late p-5 text-center">
                <p className="text-sm font-semibold text-status-late-ink">{copy.loadSlotsError}</p>
                <button
                  type="button"
                  onClick={retryAvailability}
                  className="mt-3 inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-border/30"
                >
                  {copy.retryAction}
                </button>
              </div>
            ) : null}

            {slotsStatus === 'ready' && days ? (
              <>
                <div
                  ref={dayStripRef}
                  className="-mx-1 mt-4 flex snap-x gap-2 overflow-x-auto px-1 pb-2"
                >
                  {days.map((day) => {
                    const hasSlots = day.slots.length > 0;
                    const isSelected = day.date === selectedDate;
                    return (
                      <button
                        key={day.date}
                        type="button"
                        data-testid={`booking-day-${day.date}`}
                        data-has-slots={hasSlots ? 'true' : 'false'}
                        aria-pressed={isSelected}
                        disabled={!hasSlots}
                        onClick={() => {
                          setSelectedDate(day.date);
                          setSelectedSlot(null);
                        }}
                        className={`inline-flex min-h-14 shrink-0 snap-start flex-col items-center justify-center rounded-2xl px-4 py-2 text-xs font-bold transition-colors ${
                          isSelected
                            ? 'bg-primary text-primary-foreground'
                            : hasSlots
                              ? 'bg-canvas text-ink ring-1 ring-border/30'
                              : 'bg-surface-muted text-ink-muted disabled:cursor-not-allowed'
                        }`}
                      >
                        <span className="capitalize">{dayLabelFormatter.format(day.date)}</span>
                        {!hasSlots ? (
                          <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide">
                            {copy.closedDayLabel}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {selectedDay && selectedDay.slots.length > 0 ? (
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {selectedDay.slots.map((slot) => {
                      const isSelected = selectedSlot?.startsAt === slot.startsAt;
                      return (
                        <button
                          key={slot.startsAt}
                          type="button"
                          data-testid={`booking-slot-${slot.startsAt}`}
                          aria-pressed={isSelected}
                          onClick={() => selectSlot(slot)}
                          className={`inline-flex min-h-12 items-center justify-center rounded-pill px-2 py-2.5 text-sm font-semibold transition-colors ${
                            isSelected
                              ? 'bg-accent text-accent-foreground'
                              : 'bg-canvas text-ink ring-1 ring-border/30'
                          }`}
                        >
                          {getZonedTimeLabel(slot.startsAt, timeZone)}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3 rounded-2xl bg-canvas p-5 text-center ring-1 ring-border/25">
                    <p className="text-base font-bold text-ink">{copy.emptySlotsTitle}</p>
                    <p className="mt-1 text-sm text-ink-muted">{copy.emptySlotsHint}</p>
                  </div>
                )}

                <p id="schedule-continue-hint" className="mt-3 text-sm font-medium text-ink-muted">
                  {selectedSlot ? (
                    <span className="font-bold text-ink">
                      {copy.selectedSlotLabel}: {getZonedTimeLabel(selectedSlot.startsAt, timeZone)}
                    </span>
                  ) : (
                    copy.chooseSlotHint
                  )}
                </p>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    disabled={!selectedSlot}
                    aria-describedby={!selectedSlot ? 'schedule-continue-hint' : undefined}
                    onClick={continueFromSchedule}
                    className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {copy.continueAction}
                  </button>
                  <button
                    type="button"
                    onClick={() => goToStep(0)}
                    className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/25"
                  >
                    {copy.backAction}
                  </button>
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        {step === 2 ? (
          <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
            <h2 className="text-lg font-bold text-ink">{copy.stepCustomerTitle}</h2>

            {selectedSlot ? (
              <div className="mt-3 rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
                <p className="text-sm font-bold text-ink">
                  {dayLabelFormatter.format(
                    getZonedDateLabel(selectedSlot.startsAt, timeZone),
                  )}{' '}
                  · {getZonedTimeLabel(selectedSlot.startsAt, timeZone)}
                </p>
                <p className="mt-1 text-sm text-ink-muted">
                  {selectedServices.map((service) => service.name).join(' · ')} —{' '}
                  {formatCop(totalPriceCop)} · {totalDurationMin} {copy.minutesShortUnit}
                </p>
              </div>
            ) : null}

            <form className="mt-4 space-y-3" onSubmit={submitBooking} noValidate>
              <div>
                <label htmlFor="booking-name" className="block text-sm font-semibold text-ink">
                  {copy.nameLabel}
                </label>
                <input
                  id="booking-name"
                  name="name"
                  type="text"
                  required
                  autoComplete="name"
                  maxLength={80}
                  placeholder={copy.namePlaceholder}
                  value={customerName}
                  aria-invalid={nameInvalid || undefined}
                  onChange={(event) => {
                    setCustomerName(event.target.value);
                    if (nameInvalid) {
                      setNameInvalid(false);
                    }
                  }}
                  className="mt-1 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35 placeholder:text-ink-muted"
                />
              </div>

              <div>
                <label htmlFor="booking-phone" className="block text-sm font-semibold text-ink">
                  {copy.phoneLabel}
                </label>
                <input
                  id="booking-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  autoComplete="tel"
                  maxLength={24}
                  value={phone}
                  aria-invalid={phoneInvalid || undefined}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    if (phoneInvalid) {
                      setPhoneInvalid(false);
                    }
                  }}
                  className="mt-1 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35 placeholder:text-ink-muted"
                />
                <p className="mt-1 text-xs text-ink-muted">{copy.phoneHint}</p>
              </div>

              <div className="rounded-2xl bg-canvas px-4 py-2 ring-1 ring-border/25">
                <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={dataPolicyAccepted}
                    onChange={(event) => {
                      setDataPolicyAccepted(event.target.checked);
                      if (event.target.checked) {
                        setPolicyError(false);
                      }
                    }}
                    aria-invalid={policyError || undefined}
                    aria-describedby={policyError ? 'policy-error' : undefined}
                    className="h-5 w-5 shrink-0 accent-primary"
                  />
                  <span>{copy.dataPolicyLabel}</span>
                </label>
                <Link
                  href="/privacy"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center text-sm font-semibold text-accent underline underline-offset-4"
                >
                  {copy.dataPolicyLinkLabel}
                </Link>
              </div>
              {policyError ? (
                <p id="policy-error" role="alert" className="text-sm font-semibold text-status-late-ink">
                  {copy.dataPolicyRequiredError}
                </p>
              ) : null}

              <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-canvas px-4 py-2 text-sm text-ink ring-1 ring-border/25">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  onChange={(event) => setWhatsappOptIn(event.target.checked)}
                  className="h-5 w-5 shrink-0 accent-primary"
                />
                <span>
                  {copy.whatsappOptInLabel}
                  <span className="mt-0.5 block text-xs font-normal text-ink-muted">
                    {copy.whatsappOptInHint}
                  </span>
                </span>
              </label>

              <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden">
                <label htmlFor="booking-website">{copy.honeypotLabel}</label>
                <input
                  id="booking-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </div>

              {errorMessage ? (
                <p role="alert" className="rounded-2xl bg-status-late px-4 py-3 text-sm font-semibold text-status-late-ink">
                  {errorMessage}
                </p>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? copy.submittingLabel : copy.confirmBookingCta}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => goToStep(1)}
                  className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/25"
                >
                  {copy.backAction}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <footer className="px-2 pb-4 text-center text-xs text-ink-muted">
          {businessName} · {BRAND.name}
        </footer>
      </div>
    </main>
  );
}
