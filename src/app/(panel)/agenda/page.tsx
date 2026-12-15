import { notFound } from 'next/navigation';
import { loadProfessionalDailyAgenda } from '@/adapters/agenda/daily-agenda';
import { SystemClock } from '@/adapters/clock/system-clock';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from '../_lib/owned-business';
import { DailyAgendaView } from './daily-agenda-view';
import { TimeOffManager } from './time-off-manager';

interface AgendaPanelPageProps {
  readonly searchParams?: Promise<{
    readonly date?: string | readonly string[];
  }>;
}

export default async function AgendaPanelPage({ searchParams }: AgendaPanelPageProps) {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const resolvedParams = searchParams ? await searchParams : undefined;
  const rawDate = Array.isArray(resolvedParams?.date)
    ? resolvedParams?.date[0]
    : resolvedParams?.date;

  const agendaData = await loadProfessionalDailyAgenda(
    supabase,
    new SystemClock(),
    {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
      slug: owned.slug,
      timeZone: owned.timezone,
    },
    typeof rawDate === 'string' ? rawDate : null,
  );

  return (
    <section className="space-y-5">
      <header className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.agenda}</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{vertical.copy.agenda.subtitle}</p>
      </header>

      <DailyAgendaView
        activeServices={agendaData.activeServices}
        copy={vertical.copy.agenda}
        nowIso={agendaData.nowIso}
        selectedDate={agendaData.selectedDate}
        timeZone={agendaData.timeZone}
        timeline={agendaData.timeline}
        todayDate={agendaData.todayDate}
      />

      <TimeOffManager
        copy={vertical.copy.schedule.timeOff}
        initialBlocks={agendaData.upcomingTimeOff}
        timeZone={agendaData.timeZone}
        today={agendaData.todayDate}
      />
    </section>
  );
}
