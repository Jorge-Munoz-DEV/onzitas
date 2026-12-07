import { requireAuthenticatedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function ProfilePanelPage() {
  await requireAuthenticatedProfessionalUser('/perfil');
  const vertical = resolveVerticalOrDefault();

  return (
    <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.profile}</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Configura los datos públicos de tu {vertical.copy.terms.businessSingular.toLowerCase()}, métodos de pago y código QR.
      </p>
    </section>
  );
}
