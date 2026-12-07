import { SignOutButton } from '@/app/_components/sign-out-button';
import { requireAuthenticatedProfessionalUser } from '@/adapters/supabase/auth';
import { BRAND } from '@/config/brand';

export default async function TodayPanelPage() {
  const user = await requireAuthenticatedProfessionalUser('/hoy');

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-6 px-6 py-8">
      <header className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {BRAND.name}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Hoy</h1>
        </div>
        <SignOutButton />
      </header>

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <p className="text-sm font-medium text-ink">Sesión activa</p>
        <p className="mt-1 text-sm text-ink-muted">
          Conectado como <span className="font-semibold text-ink">{user.email ?? user.id}</span>
        </p>
      </section>
    </main>
  );
}
