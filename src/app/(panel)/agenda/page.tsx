import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function AgendaPanelPage() {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const vertical = resolveVerticalOrDefault(user.vertical);

  return (
    <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.agenda}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Aquí verás los bloques horarios del día, tus {vertical.copy.terms.appointmentSingular.toLowerCase()}s y descansos programados.
      </p>
    </section>
  );
}
