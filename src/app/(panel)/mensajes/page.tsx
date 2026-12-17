import { notFound } from 'next/navigation';
import { SystemClock } from '@/adapters/clock/system-clock';
import { loadProfessionalMessagingCenter } from '@/adapters/messaging/professional-messaging';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { formatMessageDateTimeLabel } from '@/core';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';
import { MessagingTester } from './messaging-tester';

export default async function MessagesPanelPage() {
  const user = await requireOnboardedProfessionalUser('/mensajes');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const copy = vertical.copy.messaging;
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }
  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const clock = new SystemClock();
  const center = await loadProfessionalMessagingCenter(supabase, clock, {
    businessId: owned.businessId,
    timeZone: owned.timezone,
  });

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{copy.title}</h1>
        <p className="mt-1 text-sm text-ink-muted">{copy.subtitle}</p>
      </section>

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25">
        <p className="text-xs font-bold uppercase tracking-wide text-accent">{copy.usageTitle}</p>
        <p className="mt-2 text-3xl font-extrabold text-ink">
          {center.monthlyUsed}
          <span className="text-base font-semibold text-ink-muted"> / {center.monthlyLimit}</span>
        </p>
        <p className="mt-1 text-xs text-ink-muted">
          {center.billingMonth} · {copy.usageHint}
        </p>
        {center.limitReached ? (
          <p
            role="alert"
            className="mt-3 rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
          >
            {copy.limitReachedNotice}
          </p>
        ) : null}
      </section>

      <MessagingTester customers={center.customers} copy={copy} />

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25">
        <h2 className="text-lg font-bold tracking-tight text-ink">{copy.inboxTitle}</h2>
        {center.entries.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">{copy.inboxEmpty}</p>
        ) : (
          <ul className="mt-3 divide-y divide-border/15">
            {center.entries.map((entry) => {
              const blocked =
                entry.status.startsWith('blocked_') || entry.status === 'failed';
              return (
                <li key={entry.id} className="space-y-1.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{entry.customerName}</p>
                      <p className="text-xs text-ink-muted">
                        {copy.templateLabels[entry.templateKey]} ·{' '}
                        {copy.providerNames[entry.provider]}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-pill px-2.5 py-1 text-xs font-bold ${
                        blocked
                          ? 'bg-status-late text-status-late-ink'
                          : 'bg-status-done text-status-done-ink'
                      }`}
                    >
                      {copy.statusLabels[entry.status]}
                    </span>
                  </div>
                  <p className="text-xs leading-5 text-ink-muted">{entry.renderedBody}</p>
                  <p className="text-[11px] text-ink-muted">
                    {formatMessageDateTimeLabel(entry.sentAt ?? entry.createdAt, owned.timezone)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
