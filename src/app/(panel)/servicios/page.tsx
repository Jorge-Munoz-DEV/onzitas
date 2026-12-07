import { requireAuthenticatedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function ServicesPanelPage() {
  await requireAuthenticatedProfessionalUser('/servicios');
  const vertical = resolveVerticalOrDefault();

  return (
    <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.services}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Administra tu catálogo de servicios, precios enteros en COP y duraciones en minutos.
      </p>
    </section>
  );
}
