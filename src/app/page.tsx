import Link from 'next/link';
import { BRAND } from '@/config/brand';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col justify-between px-6 py-12">
      <header className="space-y-4">
        <p className="inline-flex items-center rounded-pill bg-surface px-4 py-2 text-sm font-medium text-ink-muted ring-1 ring-border/30">
          Plataforma de turnos y agenda
        </p>
        <h1 className="text-4xl font-bold tracking-tight text-ink">
          <span>{BRAND.prefix}</span>
          <span className="text-accent">{BRAND.suffix}</span>
        </h1>
        <p className="text-base leading-relaxed text-ink-muted">{BRAND.description}</p>
      </header>

      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h2 className="text-lg font-semibold text-ink">Tu agenda y fila del día en un solo lugar</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          Comparte tu enlace público, recibe reservas sin choques de horario y atiende la cola en
          vivo desde el celular.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link
            href="/hoy"
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground transition-colors"
          >
            Abrir panel profesional
          </Link>
          <Link
            href="/admin/maquetas"
            className="inline-flex min-h-12 items-center justify-center rounded-pill bg-surface-muted px-6 py-3 text-sm font-semibold text-ink ring-1 ring-border/30 transition-colors"
          >
            Explorar maquetas interactivas
          </Link>
        </div>
      </section>
    </main>
  );
}
