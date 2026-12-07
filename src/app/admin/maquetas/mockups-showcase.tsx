'use client';

import Link from 'next/link';
import { useState, type CSSProperties } from 'react';
import { PanelShell, type PanelNavTargets } from '@/app/_components/panel-shell';
import { BRAND } from '@/config/brand';
import {
  listVerticals,
  resolveVerticalOrDefault,
  themeToCssVariables,
} from '@/verticals';
import {
  ActiveSessionMockup,
  QueueMockup,
  TodayMockup,
  type MockupViewState,
} from './panel-screens';
import { BookingMockup, PublicLandingMockup } from './public-screens';

export type MockupScreenId = 'today' | 'queue' | 'session' | 'landing' | 'booking';

const SCREEN_OPTIONS: ReadonlyArray<{ readonly id: MockupScreenId; readonly label: string }> = [
  { id: 'today', label: '1. Hoy' },
  { id: 'queue', label: '2. Cola' },
  { id: 'session', label: '3. Atención en curso' },
  { id: 'landing', label: '4. Landing pública' },
  { id: 'booking', label: '5. Reservar' },
];

const STATE_OPTIONS: ReadonlyArray<{ readonly id: MockupViewState; readonly label: string }> = [
  { id: 'populated', label: 'Con datos' },
  { id: 'empty', label: 'Vacío' },
  { id: 'loading', label: 'Skeleton' },
];

interface MockupsShowcaseProps {
  readonly initialVerticalKey: string;
  readonly initialScreen: MockupScreenId;
  readonly initialState: MockupViewState;
}

export function MockupsShowcase({
  initialVerticalKey,
  initialScreen,
  initialState,
}: MockupsShowcaseProps) {
  const registeredVerticals = listVerticals();
  const [verticalKey, setVerticalKey] = useState(initialVerticalKey);
  const [activeScreen, setActiveScreen] = useState<MockupScreenId>(initialScreen);
  const [viewState, setViewState] = useState<MockupViewState>(initialState);

  const vertical = resolveVerticalOrDefault(verticalKey);
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  const previewNavTargets: PanelNavTargets = {
    today: `/admin/maquetas?screen=today&vertical=${vertical.manifest.key}`,
    agenda: `/admin/maquetas?screen=booking&vertical=${vertical.manifest.key}`,
    services: `/admin/maquetas?screen=landing&vertical=${vertical.manifest.key}`,
    profile: `/admin/maquetas?screen=queue&vertical=${vertical.manifest.key}`,
  };

  const isPanelScreen =
    activeScreen === 'today' || activeScreen === 'queue' || activeScreen === 'session';

  return (
    <div
      data-testid="mockups-root"
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-dvh bg-canvas text-ink"
    >
      <section
        aria-label="Controles de maquetas"
        className="border-b border-border/25 bg-surface px-4 py-3"
      >
        <div className="mx-auto max-w-4xl space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/"
              className="inline-flex min-h-12 items-center rounded-pill bg-surface-muted px-4 py-2 text-xs font-bold text-ink"
            >
              ← {BRAND.name}
            </Link>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Selector de vertical">
              {registeredVerticals.map((item) => {
                const selected = item.manifest.key === vertical.manifest.key;
                return (
                  <button
                    key={item.manifest.key}
                    type="button"
                    data-vertical-option={item.manifest.key}
                    aria-pressed={selected}
                    onClick={() => setVerticalKey(item.manifest.key)}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-xs font-bold transition-colors ${
                      selected
                        ? 'bg-accent text-accent-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/25'
                    }`}
                  >
                    {item.manifest.displayName}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estado de interfaz">
              {STATE_OPTIONS.map((option) => {
                const selected = option.id === viewState;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setViewState(option.id)}
                    className={`inline-flex min-h-12 items-center rounded-pill px-3.5 py-2 text-xs font-bold ${
                      selected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/25'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="flex flex-wrap gap-1.5"
            role="tablist"
            aria-label="Las 5 pantallas clave"
          >
            {SCREEN_OPTIONS.map((screen) => {
              const selected = screen.id === activeScreen;
              return (
                <button
                  key={screen.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveScreen(screen.id)}
                  className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-xs font-bold ${
                    selected
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-canvas text-ink ring-1 ring-border/30'
                  }`}
                >
                  {screen.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {isPanelScreen ? (
        <PanelShell
          vertical={vertical}
          activeTabOverride="today"
          navTargets={previewNavTargets}
        >
          {activeScreen === 'today' ? (
            <TodayMockup
              vertical={vertical}
              viewState={viewState}
              onNavigateScreen={setActiveScreen}
            />
          ) : null}
          {activeScreen === 'queue' ? (
            <QueueMockup
              vertical={vertical}
              viewState={viewState}
              onNavigateScreen={setActiveScreen}
            />
          ) : null}
          {activeScreen === 'session' ? (
            <ActiveSessionMockup
              vertical={vertical}
              viewState={viewState}
              onNavigateScreen={setActiveScreen}
            />
          ) : null}
        </PanelShell>
      ) : null}

      {activeScreen === 'landing' ? (
        <PublicLandingMockup
          vertical={vertical}
          viewState={viewState}
          onNavigateScreen={setActiveScreen}
        />
      ) : null}

      {activeScreen === 'booking' ? (
        <BookingMockup
          vertical={vertical}
          viewState={viewState}
          onNavigateScreen={setActiveScreen}
        />
      ) : null}
    </div>
  );
}
