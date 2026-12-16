import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache, type CSSProperties } from 'react';
import { getPublicTokenStatus } from '@/adapters/booking/appointment-token';
import { resolveTrustedClientIp } from '@/adapters/http/client-ip';
import { getPublicQueueStatus } from '@/adapters/queue/public-queue';
import { SystemClock } from '@/adapters/clock/system-clock';
import {
  canConfirmAppointmentAttendance,
  canCustomerCancelAppointment,
  formatZonedDateTimeRange,
  type AppointmentStatus,
} from '@/core';
import { BRAND } from '@/config/brand';
import { resolveVerticalOrDefault, themeToCssVariables } from '@/verticals';
import { AppointmentActions } from './appointment-actions';
import { QueueLiveStatus } from './queue-live-status';

export const dynamic = 'force-dynamic';

const loadTokenStatus = cache((token: string) => getPublicTokenStatus(token));

export async function generateMetadata({
  params,
}: Readonly<{
  params: Promise<{ token: string }>;
}>): Promise<Metadata> {
  const { token } = await params;
  const result = await loadTokenStatus(token);
  if (!result.ok) {
    return {
      title: BRAND.name,
      robots: { index: false, follow: false, nocache: true },
    };
  }
  const verticalKey =
    result.view.type === 'appointment' ? result.view.business.vertical : result.view.vertical;
  const businessName =
    result.view.type === 'appointment' ? result.view.business.name : result.view.businessName;
  const vertical = resolveVerticalOrDefault(verticalKey);
  return {
    title: `${vertical.copy.token.eyebrow} · ${businessName}`,
    description: vertical.copy.token.subtitle,
    robots: { index: false, follow: false, nocache: true },
  };
}

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

function statusTone(status: AppointmentStatus): string {
  switch (status) {
    case 'programada':
      return 'bg-status-waiting text-status-waiting-ink';
    case 'confirmada':
    case 'en_curso':
      return 'bg-status-active text-status-active-ink';
    case 'completada':
      return 'bg-status-done text-status-done-ink';
    case 'cancelada':
    case 'no_asistio':
      return 'bg-status-late text-status-late-ink';
  }
}

export default async function AppointmentTokenPage({
  params,
}: Readonly<{
  params: Promise<{ token: string }>;
}>) {
  const { token } = await params;
  const result = await loadTokenStatus(token);

  if (!result.ok) {
    if (result.code === 'invalid_token' || result.code === 'not_found') {
      notFound();
    }
    throw new Error('No pudimos cargar el turno privado.');
  }

  const { view } = result;

  if (view.type === 'queue') {
    const vertical = resolveVerticalOrDefault(view.vertical);
    const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;
    const clientIp = resolveTrustedClientIp(await headers());
    const queueResult = await getPublicQueueStatus(token, {
      clock: new SystemClock(),
      clientIp,
    });
    if (!queueResult.ok) {
      if (queueResult.code === 'not_found' || queueResult.code === 'invalid_token') {
        notFound();
      }
      if (queueResult.code === 'rate_limited') {
        return (
          <main
            data-vertical={vertical.manifest.key}
            style={cssVariables}
            className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10 text-ink"
          >
            <div className="w-full max-w-[480px] space-y-4 rounded-card bg-surface p-7 ring-1 ring-border/25">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
                {vertical.copy.token.eyebrow}
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                {view.businessName}
              </h1>
              <p className="text-sm leading-6 text-ink-muted">
                {vertical.copy.token.queueRefreshError}
              </p>
              <Link
                href={`/${view.businessSlug}`}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
              >
                {vertical.copy.token.backToBusinessCta}
              </Link>
            </div>
          </main>
        );
      }
      throw new Error('No pudimos cargar tu turno en la fila.');
    }
    const queueView = queueResult.view;
    return (
      <main
        data-vertical={vertical.manifest.key}
        style={cssVariables}
        className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10 text-ink"
      >
        <div className="w-full max-w-[480px] space-y-4">
          <div className="rounded-card bg-surface p-7 ring-1 ring-border/25">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
              {vertical.copy.token.eyebrow}
            </p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">
              {vertical.copy.token.queuePendingTitle}
            </h1>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              {vertical.copy.token.queuePendingHint}
            </p>
            <p className="mt-4 text-sm font-semibold text-ink">{queueView.businessName}</p>
          </div>

          <QueueLiveStatus
            token={token}
            uuid={queueView.uuid}
            initialStatus={queueView.status}
            initialPosition={queueView.position}
            initialEstimatedStartAt={queueView.estimatedStartAt}
            initialEstimatedEndAt={queueView.estimatedEndAt}
            initialExceedsShift={queueView.exceedsShift}
            timezone={queueView.timezone}
            copy={vertical.copy.token}
            queueCopy={vertical.copy.queue}
          />

          <Link
            href={`/${queueView.businessSlug}`}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
          >
            {vertical.copy.token.backToBusinessCta}
          </Link>
        </div>
      </main>
    );
  }

  const vertical = resolveVerticalOrDefault(view.business.vertical);
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;
  const copy = vertical.copy.token;
  const clock = new SystemClock();
  const isCancelled = view.status === 'cancelada';
  const isActive = view.status === 'programada' || view.status === 'confirmada';
  const isUpcoming = Date.parse(view.startsAt) > clock.now().getTime();
  const canCancel = isActive && canCustomerCancelAppointment(clock, view.startsAt);
  const canConfirm = canConfirmAppointmentAttendance(clock, view.status, view.startsAt);

  const mapQuery =
    view.business.lat !== null && view.business.lng !== null
      ? `${view.business.lat},${view.business.lng}`
      : view.business.address;
  const mapUrl = mapQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`
    : null;

  return (
    <main
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-dvh bg-canvas px-4 py-6 text-ink sm:py-10"
    >
      <div className="mx-auto w-full max-w-[480px] space-y-4">
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
            {copy.eyebrow} · {BRAND.name}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {view.business.name}
          </h1>
          <p className="text-sm font-medium text-ink-muted">{view.professionalDisplayName}</p>
          <p className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex rounded-pill px-3.5 py-1.5 text-xs font-bold ${statusTone(view.status)}`}
            >
              {copy.statusLabels[view.status]}
            </span>
            <span className="text-xs font-medium text-ink-muted">{copy.tokenCaption}</span>
          </p>
        </header>

        <section className="rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-muted">
            {copy.dateTimeLabel}
          </h2>
          <p className="mt-1 text-xl font-extrabold text-ink">
            {formatZonedDateTimeRange(view.startsAt, view.endsAt, view.business.timezone)}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {view.customerName} · {view.totalDurationMin} {copy.minutesShortUnit}
          </p>

          <h2 className="mt-5 text-sm font-bold uppercase tracking-wide text-ink-muted">
            {copy.servicesTitle}
          </h2>
          <ul className="mt-2 divide-y divide-border/15">
            {view.services.map((service) => (
              <li
                key={`${service.name}-${service.durationMin}`}
                className="flex items-baseline justify-between gap-3 py-2 text-sm"
              >
                <span className="font-semibold text-ink">
                  {service.name}
                  <span className="ml-1 text-xs font-medium text-ink-muted">
                    {service.durationMin} {copy.minutesShortUnit}
                  </span>
                </span>
                <span className="font-bold text-ink">{formatCop(service.priceCop)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-baseline justify-between border-t border-border/15 pt-3 text-base font-extrabold text-ink">
            <span>{copy.totalLabel}</span>
            <span>{formatCop(view.totalPriceCop)}</span>
          </p>

          {view.business.address || mapUrl ? (
            <div className="mt-5 rounded-2xl bg-canvas p-4 ring-1 ring-border/20">
              <h2 className="text-sm font-bold uppercase tracking-wide text-ink-muted">
                {copy.addressLabel}
              </h2>
              {view.business.address ? (
                <p className="mt-1 text-sm font-semibold text-ink">{view.business.address}</p>
              ) : null}
              {mapUrl ? (
                <a
                  href={mapUrl}
                  rel="noreferrer"
                  target="_blank"
                  className="mt-3 inline-flex min-h-12 items-center justify-center rounded-pill bg-surface px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-border/35"
                >
                  {copy.directionsCta}
                </a>
              ) : null}
            </div>
          ) : null}

          <div className="mt-5">
            <AppointmentActions
              token={token}
              copy={copy}
              calendar={{
                uuid: view.uuid,
                startsAt: view.startsAt,
                endsAt: view.endsAt,
                businessName: view.business.name,
                servicesLabel: view.services.map((service) => service.name).join(', '),
                location: view.business.address,
              }}
              canConfirm={canConfirm}
              canCancel={canCancel}
              showCancellationWindowClosed={!canCancel && isActive && isUpcoming}
              isCancelled={isCancelled}
            />
          </div>
        </section>

        <div className="space-y-2 px-1 text-center">
          <p className="text-xs text-ink-muted">{copy.linkReservedNotice}</p>
          <Link
            href={`/${view.business.slug}`}
            className="inline-flex min-h-12 items-center justify-center text-sm font-semibold text-accent underline underline-offset-4"
          >
            {copy.backToBusinessCta}
          </Link>
        </div>
      </div>
    </main>
  );
}
