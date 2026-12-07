import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { getVertical } from '@/verticals';

export default async function ServicesPanelPage() {
  const user = await requireOnboardedProfessionalUser('/servicios');
  const vertical = getVertical(user.vertical);

  return (
    <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.services}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Administra tu catálogo de servicios, precios enteros en COP y duraciones en minutos.
      </p>
    </section>
  );
}
