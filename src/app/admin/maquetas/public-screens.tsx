'use client';

import { useState, type CSSProperties } from 'react';
import { BRAND } from '@/config/brand';
import { themeToCssVariables, type VerticalDefinition } from '@/verticals';
import { formatCop } from './format-cop';
import type { MockupViewState } from './panel-screens';

interface PublicScreenProps {
  readonly vertical: VerticalDefinition;
  readonly viewState: MockupViewState;
  readonly onNavigateScreen: (screen: 'today' | 'queue' | 'session' | 'landing' | 'booking') => void;
}

function PublicSkeleton() {
  return (
    <div
      role="status"
      aria-label="Cargando vista pública"
      className="mx-auto max-w-3xl animate-pulse space-y-4 px-4 py-6"
    >
      <div className="h-32 rounded-card bg-surface p-6 ring-1 ring-border/20" />
      <div className="h-56 rounded-card bg-surface p-6 ring-1 ring-border/20" />
    </div>
  );
}

export function PublicLandingMockup({
  vertical,
  viewState,
  onNavigateScreen,
}: PublicScreenProps) {
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  if (viewState === 'loading') {
    return (
      <div data-vertical={vertical.manifest.key} style={cssVariables} className="bg-canvas text-ink">
        <PublicSkeleton />
      </div>
    );
  }

  return (
    <div
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-[calc(100dvh-7rem)] bg-canvas pb-32 text-ink"
    >
      <div className="mx-auto grid max-w-4xl gap-5 px-4 py-6 md:grid-cols-2">
        <section className="space-y-4 rounded-card bg-surface p-6 ring-1 ring-border/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex rounded-pill bg-status-done px-3.5 py-1.5 text-xs font-bold text-status-done-ink">
              {vertical.copy.publicLanding.liveAvailableBadge}
            </span>
            <span className="rounded-pill bg-status-waiting px-3 py-1 text-xs font-bold text-status-waiting-ink">
              {vertical.copy.publicLanding.liveQueueBadge}: 2 · ~25 min
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-bold text-primary-foreground">
              EN
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                {vertical.copy.terms.businessSingular} Central
              </h1>
              <p className="text-sm text-ink-muted">{vertical.manifest.description}</p>
            </div>
          </div>

          <div className="rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
            <p className="text-sm font-semibold text-ink">Chapinero Alto · Calle 67 # 7-42</p>
            <p className="mt-0.5 text-xs text-ink-muted">Bogotá, Colombia · Lun a Sáb 9:00 a 19:00</p>
            <a
              href="https://www.google.com/maps/search/?api=1&query=4.653,-74.058"
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-border/35"
            >
              {vertical.copy.publicLanding.directionsCta}
            </a>
          </div>

          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-ink-muted">
              {vertical.copy.publicLanding.scheduleTitle}
            </h2>
            <p className="mt-1 text-sm font-medium text-ink">
              Lunes a sábado · 9:00 a. m. – 7:00 p. m. (descanso 1:00 – 2:00 p. m.)
            </p>
          </div>
        </section>

        <section className="space-y-4 rounded-card bg-surface p-6 ring-1 ring-border/25">
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {vertical.copy.publicLanding.servicesTitle}
          </h2>

          {viewState === 'empty' ? (
            <div className="rounded-2xl bg-canvas p-6 text-center ring-1 ring-border/20">
              <p className="text-base font-bold text-ink">
                {vertical.copy.publicLanding.emptyServicesTitle}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                {vertical.copy.publicLanding.emptyServicesHint}
              </p>
              <button
                type="button"
                onClick={() => onNavigateScreen('queue')}
                className="mt-4 inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
              >
                {vertical.copy.publicLanding.joinTodayQueueCta}
              </button>
            </div>
          ) : (
            <ul className="space-y-3">
              {vertical.manifest.suggestedServices.map((service) => (
                <li
                  key={service.name}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-canvas p-4 ring-1 ring-border/25"
                >
                  <div>
                    <p className="text-base font-bold text-ink">{service.name}</p>
                    <p className="text-xs text-ink-muted">{service.durationMin} min</p>
                  </div>
                  <span className="text-base font-extrabold text-ink">
                    {formatCop(service.suggestedPriceCop)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-ink-muted">
              {vertical.copy.publicLanding.galleryTitle}
            </h3>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {['Muestra 1', 'Muestra 2', 'Muestra 3'].map((label) => (
                <div
                  key={label}
                  className="flex h-20 items-center justify-center rounded-2xl bg-surface-muted text-xs font-semibold text-ink-muted"
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/25 bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onNavigateScreen('booking')}
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
          >
            {vertical.copy.publicLanding.bookPrimaryCta}
          </button>
          <button
            type="button"
            onClick={() => onNavigateScreen('queue')}
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink"
          >
            {vertical.copy.publicLanding.joinTodayQueueCta}
          </button>
        </div>
      </div>
    </div>
  );
}

const SAMPLE_DATES = [
  { id: 'hoy', label: 'Hoy · 6 dic' },
  { id: 'manana', label: 'Mañana · 7 dic' },
  { id: 'lun', label: 'Lun · 8 dic' },
] as const;

const SAMPLE_SLOTS = ['10:00 a. m.', '11:30 a. m.', '3:00 p. m.', '4:30 p. m.'] as const;

export function BookingMockup({ vertical, viewState, onNavigateScreen }: PublicScreenProps) {
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;
  const services = vertical.manifest.suggestedServices;
  const firstServiceName = services[0]?.name ?? '';

  const [selectedServiceNames, setSelectedServiceNames] = useState<readonly string[]>(
    firstServiceName ? [firstServiceName] : [],
  );
  const [selectedDate, setSelectedDate] = useState<string>('hoy');
  const [selectedSlot, setSelectedSlot] = useState<string>('11:30 a. m.');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [bookingConfirmed, setBookingConfirmed] = useState(false);

  if (viewState === 'loading') {
    return (
      <div data-vertical={vertical.manifest.key} style={cssVariables} className="bg-canvas text-ink">
        <PublicSkeleton />
      </div>
    );
  }

  function toggleService(name: string) {
    setSelectedServiceNames((prev) =>
      prev.includes(name)
        ? prev.length > 1
          ? prev.filter((item) => item !== name)
          : prev
        : [...prev, name],
    );
  }

  const chosenServices = services.filter((s) => selectedServiceNames.includes(s.name));
  const activeServices = chosenServices.length > 0 ? chosenServices : services.slice(0, 1);
  const totalCop = activeServices.reduce((acc, s) => acc + s.suggestedPriceCop, 0);
  const totalDurationMin = activeServices.reduce((acc, s) => acc + s.durationMin, 0);

  return (
    <div
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-[calc(100dvh-7rem)] bg-canvas px-4 py-6 text-ink"
    >
      <div className="mx-auto max-w-[480px] space-y-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            {vertical.copy.booking.title}
          </h1>
          <button
            type="button"
            onClick={() => onNavigateScreen('landing')}
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-4 py-2 text-sm font-semibold text-ink ring-1 ring-border/30"
          >
            ← Volver
          </button>
        </header>

        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <h2 className="text-base font-bold text-ink">
            {vertical.copy.booking.stepServicesTitle}
          </h2>
          <div className="mt-3 space-y-2">
            {services.map((service) => {
              const checked = activeServices.some((item) => item.name === service.name);
              return (
                <button
                  key={service.name}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleService(service.name)}
                  className={`flex min-h-12 w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors ${
                    checked
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-canvas text-ink ring-1 ring-border/30'
                  }`}
                >
                  <span>
                    {service.name} · {service.durationMin} min
                  </span>
                  <span>{formatCop(service.suggestedPriceCop)}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-sm font-semibold text-ink-muted">
            Total seleccionado: <span className="text-ink">{formatCop(totalCop)}</span> ·{' '}
            {totalDurationMin} min
          </p>
        </section>

        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <h2 className="text-base font-bold text-ink">
            {vertical.copy.booking.stepDateTimeTitle}
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {SAMPLE_DATES.map((day) => (
              <button
                key={day.id}
                type="button"
                onClick={() => setSelectedDate(day.id)}
                className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold ${
                  selectedDate === day.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-muted text-ink ring-1 ring-border/25'
                }`}
              >
                {day.label}
              </button>
            ))}
          </div>

          {viewState === 'empty' ? (
            <div className="mt-4 rounded-2xl bg-canvas p-5 text-center ring-1 ring-border/25">
              <p className="text-base font-bold text-ink">
                {vertical.copy.booking.emptySlotsTitle}
              </p>
              <p className="mt-1 text-sm text-ink-muted">{vertical.copy.booking.emptySlotsHint}</p>
              <button
                type="button"
                onClick={() => onNavigateScreen('queue')}
                className="mt-4 inline-flex min-h-12 items-center justify-center rounded-pill bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground"
              >
                {vertical.copy.publicLanding.joinTodayQueueCta}
              </button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2">
              {SAMPLE_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={selectedSlot === slot}
                  onClick={() => setSelectedSlot(slot)}
                  className={`inline-flex min-h-12 items-center justify-center rounded-pill px-4 py-2.5 text-sm font-semibold ${
                    selectedSlot === slot
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-canvas text-ink ring-1 ring-border/30'
                  }`}
                >
                  {slot}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <h2 className="text-base font-bold text-ink">
            {vertical.copy.booking.stepCustomerTitle}
          </h2>
          <form
            className="mt-3 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setBookingConfirmed(true);
            }}
          >
            <div>
              <label htmlFor="booking-name" className="block text-sm font-medium text-ink">
                Nombre completo
              </label>
              <input
                id="booking-name"
                type="text"
                defaultValue="Laura Martínez"
                className="mt-1 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
              />
            </div>

            <div>
              <label htmlFor="booking-phone" className="block text-sm font-medium text-ink">
                Celular ({BRAND.defaultCountryCallingCode})
              </label>
              <input
                id="booking-phone"
                type="tel"
                defaultValue={`${BRAND.defaultCountryCallingCode}3109876543`}
                className="mt-1 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
              />
            </div>

            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-canvas px-4 py-2 text-sm text-ink ring-1 ring-border/25">
              <input
                type="checkbox"
                checked={acceptedPolicy}
                onChange={(event) => setAcceptedPolicy(event.target.checked)}
                className="h-5 w-5 accent-primary"
              />
              <span>{vertical.copy.booking.dataPolicyLabel}</span>
            </label>

            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-canvas px-4 py-2 text-sm text-ink ring-1 ring-border/25">
              <input
                type="checkbox"
                checked={whatsappOptIn}
                onChange={(event) => setWhatsappOptIn(event.target.checked)}
                className="h-5 w-5 accent-primary"
              />
              <span>{vertical.copy.booking.whatsappOptInLabel}</span>
            </label>

            <button
              type="submit"
              className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
            >
              {vertical.copy.booking.confirmBookingCta}
            </button>

            {bookingConfirmed ? (
              <p
                role="status"
                className="rounded-2xl bg-status-done px-4 py-3 text-sm font-semibold text-status-done-ink"
              >
                Vista previa confirmada para {selectedSlot} · enlace privado /t/token generado.
              </p>
            ) : null}
          </form>
        </section>
      </div>
    </div>
  );
}
