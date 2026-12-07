'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { BRAND } from '@/config/brand';
import { themeToCssVariables, type VerticalDefinition } from '@/verticals';

export interface PanelNavTargets {
  readonly today: string;
  readonly agenda: string;
  readonly services: string;
  readonly profile: string;
}

const DEFAULT_NAV_TARGETS: PanelNavTargets = {
  today: '/hoy',
  agenda: '/agenda',
  services: '/servicios',
  profile: '/perfil',
};

interface PanelShellProps {
  readonly vertical: VerticalDefinition;
  readonly headerAction?: ReactNode;
  readonly activeTabOverride?: keyof PanelNavTargets;
  readonly navTargets?: PanelNavTargets;
  readonly children: ReactNode;
}

function TodayIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
    </svg>
  );
}

function AgendaIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
      <rect x="3" y="4" width="18" height="17" rx="3" />
      <path strokeLinecap="round" d="M8 2v4M16 2v4M3 10h18" />
    </svg>
  );
}

function ServicesIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
      <rect x="4" y="4" width="7" height="7" rx="2" />
      <rect x="13" y="4" width="7" height="7" rx="2" />
      <rect x="4" y="13" width="7" height="7" rx="2" />
      <rect x="13" y="13" width="7" height="7" rx="2" />
    </svg>
  );
}

function ProfileIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
      <circle cx="12" cy="8" r="4" />
      <path strokeLinecap="round" d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

export function PanelShell({
  vertical,
  headerAction,
  activeTabOverride,
  navTargets = DEFAULT_NAV_TARGETS,
  children,
}: PanelShellProps) {
  const pathname = usePathname();
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [selectedServiceIndex, setSelectedServiceIndex] = useState(0);

  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  function isTabActive(tab: keyof PanelNavTargets, href: string): boolean {
    if (activeTabOverride) {
      return activeTabOverride === tab;
    }
    const baseHref = href.split('?')[0] ?? href;
    return pathname === baseHref || pathname.startsWith(`${baseHref}/`);
  }

  return (
    <div
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-dvh bg-canvas text-ink"
    >
      <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col px-4 pb-32 pt-5">
        <header className="mb-5 flex items-center justify-between gap-3 px-1">
          <Link
            href={navTargets.today}
            className="inline-flex min-h-12 items-center gap-2 text-lg font-bold tracking-tight text-ink"
          >
            <span>
              {BRAND.prefix}
              <span className="text-accent">{BRAND.suffix}</span>
            </span>
            <span className="rounded-pill bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted ring-1 ring-border/25">
              {vertical.copy.terms.professionalSingular}
            </span>
          </Link>
          {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
        </header>

        <main className="flex-1 space-y-5">{children}</main>
      </div>

      <nav
        aria-label="Navegación principal del panel"
        data-vertical={vertical.manifest.key}
        style={cssVariables}
        className="pointer-events-none fixed inset-x-0 bottom-4 z-40 px-4"
      >
        <div className="pointer-events-auto mx-auto grid max-w-[448px] grid-cols-5 items-center gap-1 rounded-pill bg-primary px-2 py-2 text-primary-foreground shadow-xl ring-1 ring-primary-foreground/10">
          <NavTabLink
            href={navTargets.today}
            label={vertical.copy.nav.today}
            active={isTabActive('today', navTargets.today)}
            icon={<TodayIcon />}
          />
          <NavTabLink
            href={navTargets.agenda}
            label={vertical.copy.nav.agenda}
            active={isTabActive('agenda', navTargets.agenda)}
            icon={<AgendaIcon />}
          />

          <div className="flex justify-center">
            <button
              type="button"
              aria-label={vertical.copy.nav.quickAddLabel}
              aria-expanded={isQuickAddOpen}
              onClick={() => setIsQuickAddOpen(true)}
              className="inline-flex h-14 w-14 -translate-y-2 items-center justify-center rounded-pill bg-accent text-2xl font-bold text-accent-foreground shadow-lg ring-4 ring-canvas transition-transform active:scale-95"
            >
              +
            </button>
          </div>

          <NavTabLink
            href={navTargets.services}
            label={vertical.copy.nav.services}
            active={isTabActive('services', navTargets.services)}
            icon={<ServicesIcon />}
          />
          <NavTabLink
            href={navTargets.profile}
            label={vertical.copy.nav.profile}
            active={isTabActive('profile', navTargets.profile)}
            icon={<ProfileIcon />}
          />
        </div>
      </nav>

      {isQuickAddOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-add-sheet-title"
          data-vertical={vertical.manifest.key}
          style={cssVariables}
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-4"
        >
          <div className="w-full max-w-[448px] rounded-card bg-surface p-6 text-ink shadow-2xl ring-1 ring-border/25">
            <div className="flex items-center justify-between gap-3">
              <h2 id="quick-add-sheet-title" className="text-lg font-bold text-ink">
                {vertical.copy.queue.quickAddTitle}
              </h2>
              <button
                type="button"
                onClick={() => setIsQuickAddOpen(false)}
                className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface-muted px-4 text-sm font-semibold text-ink"
              >
                Cerrar
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                setIsQuickAddOpen(false);
              }}
            >
              <div>
                <label htmlFor="quick-customer-name" className="block text-sm font-medium text-ink">
                  Nombre del {vertical.copy.terms.customerSingular.toLowerCase()}
                </label>
                <input
                  id="quick-customer-name"
                  name="fullName"
                  type="text"
                  required
                  placeholder="Ej. Andrés Gómez"
                  className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
                />
              </div>

              <div>
                <label
                  htmlFor="quick-customer-phone"
                  className="block text-sm font-medium text-ink"
                >
                  Celular
                </label>
                <input
                  id="quick-customer-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  defaultValue={BRAND.defaultCountryCallingCode}
                  className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
                />
              </div>

              <div>
                <p className="text-sm font-medium text-ink">{vertical.copy.nav.services}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {vertical.manifest.suggestedServices.map((service, idx) => {
                    const active = idx === selectedServiceIndex;
                    return (
                      <button
                        key={service.name}
                        type="button"
                        onClick={() => setSelectedServiceIndex(idx)}
                        className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold transition-colors ${
                          active
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-surface-muted text-ink ring-1 ring-border/25'
                        }`}
                      >
                        {service.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground"
              >
                {vertical.copy.queue.quickAddSubmitCta}
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface NavTabLinkProps {
  readonly href: string;
  readonly label: string;
  readonly active: boolean;
  readonly icon: ReactNode;
}

function NavTabLink({ href, label, active, icon }: NavTabLinkProps) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-pill px-2 py-1.5 text-[11px] font-semibold transition-colors ${
        active
          ? 'bg-primary-foreground text-primary'
          : 'text-primary-foreground/85 hover:text-primary-foreground'
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </Link>
  );
}
