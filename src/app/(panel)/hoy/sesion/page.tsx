import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SystemClock } from '@/adapters/clock/system-clock';
import { loadActiveProfessionalSession } from '@/adapters/session/professional-session';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { computeSessionTimer } from '@/core';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from '../../_lib/owned-business';
import { ActiveSessionTimer } from './active-session-timer';

export default async function ActiveSessionPage() {
  const user = await requireOnboardedProfessionalUser('/hoy/sesion');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const session = await loadActiveProfessionalSession(supabase, {
    businessId: owned.businessId,
    professionalId: owned.professionalId,
  });

  if (!session) {
    return (
      <section className="rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
        <h1 className="text-xl font-bold tracking-tight text-ink">
          {vertical.copy.activeSession.emptySessionTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          {vertical.copy.activeSession.emptySessionHint}
        </p>
        <Link
          href="/hoy"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
        >
          {vertical.copy.activeSession.backToTodayCta}
        </Link>
      </section>
    );
  }

  const initialSnapshot = computeSessionTimer(
    new SystemClock(),
    session.startedAt,
    session.targetDurationMin,
  );

  return (
    <ActiveSessionTimer
      session={session}
      initialSnapshot={initialSnapshot}
      minutesShortUnit={vertical.copy.queue.minutesShortUnit}
      copy={vertical.copy.activeSession}
    />
  );
}
