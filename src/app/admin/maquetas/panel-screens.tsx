'use client';

import { useState } from 'react';
import { BRAND } from '@/config/brand';
import type { VerticalDefinition } from '@/verticals';
import { formatCop } from './format-cop';

export type MockupViewState = 'populated' | 'empty' | 'loading';

interface ScreenCommonProps {
  readonly vertical: VerticalDefinition;
  readonly viewState: MockupViewState;
  readonly onNavigateScreen: (screen: 'today' | 'queue' | 'session' | 'landing' | 'booking') => void;
}

function CardSkeleton({ lines = 3 }: { readonly lines?: number }) {
  return (
    <div
      role="status"
      aria-label="Cargando contenido"
      className="animate-pulse space-y-3 rounded-card bg-surface p-6 ring-1 ring-border/20"
    >
      <div className="h-4 w-28 rounded-pill bg-surface-muted" />
      <div className="h-7 w-48 rounded-2xl bg-surface-muted" />
      {Array.from({ length: lines }).map((_, idx) => (
        <div key={idx} className="h-12 w-full rounded-2xl bg-surface-muted" />
      ))}
    </div>
  );
}

export function TodayMockup({ vertical, viewState, onNavigateScreen }: ScreenCommonProps) {
  const [offsetMin, setOffsetMin] = useState(0);
  const primaryService = vertical.manifest.suggestedServices[0] ?? {
    name: 'Servicio principal',
    durationMin: 40,
    suggestedPriceCop: 30000,
  };
  const secondService = vertical.manifest.suggestedServices[1] ?? primaryService;

  if (viewState === 'loading') {
    return (
      <div className="space-y-4">
        <CardSkeleton lines={2} />
        <CardSkeleton lines={3} />
      </div>
    );
  }

  const firstEstimatedMin = 20 + offsetMin;
  const secondEstimatedMin = 60 + offsetMin;

  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between gap-3 rounded-card bg-status-active p-4 text-status-active-ink">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide">
            {vertical.copy.today.activeSessionBanner}
          </p>
          <p className="text-sm font-semibold">Mateo R. · 18:42 transcurridos</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateScreen('session')}
          className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-pill bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
        >
          {vertical.copy.today.resumeSessionCta}
        </button>
      </section>

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex rounded-pill bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
              {vertical.copy.today.nextTurnBadge}
            </span>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink"> Santiago M.</h1>
            <p className="mt-0.5 text-sm text-ink-muted">
              {primaryService.name} · {primaryService.durationMin} min ·{' '}
              {formatCop(primaryService.suggestedPriceCop)}
            </p>
          </div>
          <span className="rounded-2xl bg-surface-muted px-3 py-2 text-right text-sm font-bold text-ink">
            3:30 p. m.
          </span>
        </div>

        <button
          type="button"
          onClick={() => onNavigateScreen('session')}
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
        >
          {vertical.copy.today.startSessionCta}
        </button>
      </section>

      {viewState === 'empty' ? (
        <section className="rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
          <h2 className="text-lg font-bold text-ink">{vertical.copy.today.emptyQueueTitle}</h2>
          <p className="mt-1 text-sm text-ink-muted">{vertical.copy.today.emptyQueueHint}</p>
          <button
            type="button"
            onClick={() => onNavigateScreen('queue')}
            className="mt-4 inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
          >
            {vertical.copy.today.showQrCta}
          </button>
        </section>
      ) : (
        <>
          <section className="rounded-card bg-status-late p-5 text-status-late-ink">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide">
                {vertical.copy.today.lateBadge} · +12 min
              </span>
              <span className="text-xs font-semibold">3:00 p. m.</span>
            </div>
            <p className="mt-1 text-base font-bold">Julián P. · {secondService.name}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-4 py-2 text-xs font-bold text-ink"
              >
                {vertical.copy.today.waitTenMinCta}
              </button>
              <button
                type="button"
                className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-4 py-2 text-xs font-bold text-ink"
              >
                {vertical.copy.today.moveToQueueCta}
              </button>
              <button
                type="button"
                className="inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
              >
                {vertical.copy.today.noShowCta}
              </button>
            </div>
          </section>

          <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-ink">
                {vertical.copy.today.queueSectionTitle}
              </h2>
              <span className="rounded-pill bg-status-waiting px-3 py-1 text-xs font-bold text-status-waiting-ink">
                2 en espera
              </span>
            </div>

            <div className="mt-3 rounded-2xl bg-accent-soft p-3.5 text-sm font-medium text-ink">
              <p>{vertical.copy.today.freeSlotPrompt}</p>
            </div>

            <ul className="mt-4 space-y-3">
              {[
                { pos: 1, name: 'Carlos V.', service: primaryService.name, etaMin: firstEstimatedMin },
                { pos: 2, name: 'Daniela L.', service: secondService.name, etaMin: secondEstimatedMin },
              ].map((entry) => (
                <li
                  key={entry.pos}
                  className="rounded-2xl bg-canvas p-4 ring-1 ring-border/25"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-base font-bold text-ink">
                        #{entry.pos} · {entry.name}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {entry.service} · aprox. en {Math.max(5, entry.etaMin)} min
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                    >
                      {vertical.copy.today.callCta}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOffsetMin((prev) => prev - 5)}
                      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface px-3.5 py-2 text-xs font-bold text-ink ring-1 ring-border/30"
                    >
                      -5 min
                    </button>
                    <button
                      type="button"
                      onClick={() => setOffsetMin((prev) => prev + 5)}
                      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface px-3.5 py-2 text-xs font-bold text-ink ring-1 ring-border/30"
                    >
                      +5 min
                    </button>
                    <button
                      type="button"
                      className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-4 py-2 text-xs font-semibold text-ink"
                    >
                      {vertical.copy.today.markAbsentCta}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

export function QueueMockup({ vertical, viewState }: ScreenCommonProps) {
  const [selectedServiceIdx, setSelectedServiceIdx] = useState(0);
  const [joinedPreview, setJoinedPreview] = useState(false);

  if (viewState === 'loading') {
    return (
      <div className="space-y-4">
        <CardSkeleton lines={3} />
        <CardSkeleton lines={2} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {viewState === 'empty' ? (
        <section className="rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
          <span className="inline-flex rounded-pill bg-status-done px-3 py-1 text-xs font-bold text-status-done-ink">
            0 en espera
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">
            {vertical.copy.queue.emptyPublicQueueTitle}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{vertical.copy.queue.emptyPublicQueueHint}</p>
          <button
            type="button"
            onClick={() => setJoinedPreview(true)}
            className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
          >
            {vertical.copy.queue.joinCta}
          </button>
        </section>
      ) : (
        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <p className="text-xs font-bold uppercase tracking-wide text-accent">
            Vista privada /t/token
          </p>
          <div className="mt-3 flex items-baseline justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-ink-muted">
                {vertical.copy.queue.positionLabel}
              </p>
              <p className="text-4xl font-extrabold tracking-tight text-ink">#2</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-ink-muted">
                {vertical.copy.queue.estimatedStartLabel}
              </p>
              <p className="text-xl font-bold text-ink">aprox. 3:40 p. m.</p>
            </div>
          </div>

          <button
            type="button"
            className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/30"
          >
            {vertical.copy.queue.leaveQueueCta}
          </button>
        </section>
      )}

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="text-xl font-bold tracking-tight text-ink">
          {vertical.copy.queue.publicTitle}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{vertical.copy.queue.publicSubtitle}</p>

        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setJoinedPreview(true);
          }}
        >
          <div>
            <label htmlFor="queue-name" className="block text-sm font-medium text-ink">
              Tu nombre
            </label>
            <input
              id="queue-name"
              type="text"
              defaultValue="Camila Torres"
              className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
            />
          </div>

          <div>
            <label htmlFor="queue-phone" className="block text-sm font-medium text-ink">
              Celular
            </label>
            <input
              id="queue-phone"
              type="tel"
              defaultValue={`${BRAND.defaultCountryCallingCode}3004567890`}
              className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
            />
          </div>

          <div>
            <p className="text-sm font-medium text-ink">{vertical.copy.nav.services}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {vertical.manifest.suggestedServices.map((service, idx) => {
                const selected = idx === selectedServiceIdx;
                return (
                  <button
                    key={service.name}
                    type="button"
                    onClick={() => setSelectedServiceIdx(idx)}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/25'
                    }`}
                  >
                    {service.name} · {formatCop(service.suggestedPriceCop)}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-canvas px-4 py-2 text-sm text-ink ring-1 ring-border/25">
            <input type="checkbox" defaultChecked className="h-5 w-5 accent-primary" />
            <span>{vertical.copy.booking.dataPolicyLabel}</span>
          </label>

          <button
            type="submit"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
          >
            {vertical.copy.queue.joinCta}
          </button>

          {joinedPreview ? (
            <p
              role="status"
              className="rounded-2xl bg-status-done px-4 py-3 text-sm font-semibold text-status-done-ink"
            >
              Turno registrado en vista previa · enlace privado /t/token listo.
            </p>
          ) : null}
        </form>
      </section>
    </div>
  );
}

const PAYMENT_METHODS = [
  { code: 'cash', label: 'Efectivo' },
  { code: 'nequi', label: 'Nequi' },
  { code: 'daviplata', label: 'Daviplata' },
  { code: 'bancolombia', label: 'Bancolombia' },
  { code: 'bre_b', label: 'Llave Bre-B' },
] as const;

export function ActiveSessionMockup({ vertical, viewState }: ScreenCommonProps) {
  const services = vertical.manifest.suggestedServices;
  const baseService = services[0] ?? {
    name: 'Servicio base',
    durationMin: 45,
    suggestedPriceCop: 30000,
  };
  const extraCatalog = services.slice(1);

  const [isOverTarget, setIsOverTarget] = useState(false);
  const [selectedExtras, setSelectedExtras] = useState<readonly string[]>([]);
  const [selectedPaymentCode, setSelectedPaymentCode] = useState<string>('nequi');
  const [tipCop, setTipCop] = useState(0);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);

  if (viewState === 'loading') {
    return (
      <div className="space-y-4">
        <CardSkeleton lines={2} />
        <CardSkeleton lines={3} />
      </div>
    );
  }

  function toggleExtra(serviceName: string) {
    setSelectedExtras((prev) =>
      prev.includes(serviceName)
        ? prev.filter((item) => item !== serviceName)
        : [...prev, serviceName],
    );
  }

  const extrasTotal = extraCatalog
    .filter((item) => selectedExtras.includes(item.name))
    .reduce((acc, item) => acc + item.suggestedPriceCop, 0);

  const subtotalCop = baseService.suggestedPriceCop + extrasTotal;

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-ink">{vertical.copy.activeSession.title}</h1>
          <button
            type="button"
            onClick={() => setIsOverTarget((prev) => !prev)}
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-4 py-2 text-xs font-semibold text-ink"
          >
            {isOverTarget ? 'Ver < 45 min' : 'Simular > 45 min'}
          </button>
        </div>

        <div
          className={`mt-4 rounded-card p-6 text-center ${
            isOverTarget
              ? 'bg-status-waiting text-status-waiting-ink'
              : 'bg-canvas text-ink ring-1 ring-border/25'
          }`}
        >
          <p className="font-mono text-5xl font-extrabold tracking-tight">
            {isOverTarget ? '47:18' : '18:42'}
          </p>
          <p className="mt-2 text-sm font-semibold">
            {isOverTarget
              ? vertical.copy.activeSession.overTargetHint
              : vertical.copy.activeSession.targetHint}
          </p>
        </div>

        <div className="mt-5">
          <p className="text-sm font-semibold text-ink">
            {vertical.copy.activeSession.extrasTitle}
          </p>
          {viewState === 'empty' || extraCatalog.length === 0 ? (
            <p className="mt-2 rounded-2xl bg-canvas p-4 text-sm text-ink-muted ring-1 ring-border/20">
              {vertical.copy.activeSession.emptyExtrasHint}
            </p>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {extraCatalog.map((extra) => {
                const active = selectedExtras.includes(extra.name);
                return (
                  <button
                    key={extra.name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleExtra(extra.name)}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2.5 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-accent text-accent-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/25'
                    }`}
                  >
                    + {extra.name} ({formatCop(extra.suggestedPriceCop)})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-5 flex items-baseline justify-between border-t border-border/20 pt-4">
          <span className="text-sm font-medium text-ink-muted">
            {vertical.copy.activeSession.subtotalLabel}
          </span>
          <span className="text-3xl font-extrabold text-ink">{formatCop(subtotalCop)}</span>
        </div>
      </section>

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="text-lg font-bold text-ink">{vertical.copy.activeSession.receiptTitle}</h2>

        <p className="mt-3 text-sm font-medium text-ink">
          {vertical.copy.activeSession.paymentMethodsLabel}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((method) => {
            const active = selectedPaymentCode === method.code;
            return (
              <button
                key={method.code}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedPaymentCode(method.code)}
                className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold ${
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-muted text-ink ring-1 ring-border/25'
                }`}
              >
                {method.label}
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-sm font-medium text-ink">{vertical.copy.activeSession.tipLabel}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {[0, 3000, 5000].map((amount) => (
            <button
              key={amount}
              type="button"
              onClick={() => setTipCop(amount)}
              className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold ${
                tipCop === amount
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-surface-muted text-ink ring-1 ring-border/25'
              }`}
            >
              {formatCop(amount)}
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => setPaymentConfirmed(true)}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
          >
            {vertical.copy.activeSession.confirmPaymentCta} · {formatCop(subtotalCop + tipCop)}
          </button>
          <button
            type="button"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink"
          >
            {vertical.copy.activeSession.sendReceiptWhatsappCta}
          </button>
        </div>

        {paymentConfirmed ? (
          <p
            role="status"
            className="mt-4 rounded-2xl bg-status-done px-4 py-3 text-sm font-semibold text-status-done-ink"
          >
            Pago registrado por el {vertical.copy.terms.professionalSingular.toLowerCase()}.
          </p>
        ) : null}
      </section>
    </div>
  );
}
