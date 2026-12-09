import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function TodayPanelPage() {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const vertical = resolveVerticalOrDefault(user.vertical);

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">
          {vertical.copy.today.nextTurnBadge}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
          {vertical.copy.today.title}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">{vertical.copy.today.subtitle}</p>
        <p className="mt-4 rounded-2xl bg-surface-muted px-4 py-3 text-sm text-ink">
          <span className="font-semibold">Sesión activa:</span>{' '}
          <span>{user.email ?? user.id}</span>
        </p>
      </section>

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="text-lg font-semibold text-ink">{vertical.copy.today.emptyQueueTitle}</h2>
        <p className="mt-1 text-sm text-ink-muted">{vertical.copy.today.emptyQueueHint}</p>
      </section>
    </div>
  );
}
