import { notFound } from 'next/navigation';
import { loadProfessionalQueueDay } from '@/adapters/queue/professional-queue';
import { loadLatestPendingReceiptBanner } from '@/adapters/session/professional-session';
import { SystemClock } from '@/adapters/clock/system-clock';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { computeSessionTimer } from '@/core';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';
import { FreedGapPrompt, LateAppointmentsPanel } from './queue-controls';
import {
  ActiveSessionBanner,
  NextTurnCard,
  PendingReceiptBanner,
} from './session-controls';
import { TodayQueue } from './today-queue';

export default async function TodayPanelPage() {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const clock = new SystemClock();
  const [queueDay, pendingReceipt] = await Promise.all([
    loadProfessionalQueueDay(supabase, clock, {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
      timeZone: owned.timezone,
    }),
    loadLatestPendingReceiptBanner(supabase, {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
    }),
  ]);

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          {vertical.copy.today.title}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">{vertical.copy.today.subtitle}</p>
      </section>

      {pendingReceipt ? (
        <PendingReceiptBanner receipt={pendingReceipt} copy={vertical.copy.today} />
      ) : null}

      {queueDay.activeSession ? (
        <ActiveSessionBanner
          session={queueDay.activeSession}
          initialSnapshot={computeSessionTimer(
            clock,
            queueDay.activeSession.startedAt,
            queueDay.activeSession.targetDurationMin,
          )}
          copy={vertical.copy.today}
          activeSessionCopy={vertical.copy.activeSession}
        />
      ) : queueDay.nextTurn ? (
        <NextTurnCard
          turn={queueDay.nextTurn}
          timeZone={queueDay.timeZone}
          todayCopy={vertical.copy.today}
          activeSessionCopy={vertical.copy.activeSession}
        />
      ) : null}

      <LateAppointmentsPanel
        appointments={queueDay.lateAppointments}
        copy={vertical.copy.today}
      />
      <FreedGapPrompt gap={queueDay.freedGap} copy={vertical.copy.today} />

      <TodayQueue
        professionalId={owned.professionalId}
        timeZone={queueDay.timeZone}
        entries={queueDay.entries}
        workingToday={queueDay.workingToday}
        hasActiveSession={queueDay.activeSession !== null}
        sessionAlreadyActiveError={vertical.copy.activeSession.sessionAlreadyActiveError}
        copy={vertical.copy.today}
      />
    </div>
  );
}
