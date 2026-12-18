'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { BRAND } from '@/config/brand';
import { isValidBusinessSlug, sortWorkingHoursForDisplay, suggestBusinessSlug } from '@/core';
import { themeToCssVariables, type VerticalDefinition } from '@/verticals';
import { completeOnboardingAction } from './actions';
import {
  INITIAL_ONBOARDING_ACTION_STATE,
  onboardingScheduleSchema,
  type OnboardingActionState,
} from './schema';

interface OnboardingWizardProps {
  readonly verticals: readonly VerticalDefinition[];
  readonly initialVerticalKey: string;
  readonly publicAppUrl: string;
}

interface ScheduleDay {
  readonly dayOfWeek: number;
  readonly isWorking: boolean;
  readonly startTime: string;
  readonly endTime: string;
  readonly breakStart: string | null;
  readonly breakEnd: string | null;
}

function createDefaultSchedule(): ScheduleDay[] {
  return Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek,
    isWorking: dayOfWeek !== 0,
    startTime: '09:00',
    endTime: '19:00',
    breakStart: '13:00',
    breakEnd: '14:00',
  }));
}

function getErrorMessage(state: OnboardingActionState, vertical: VerticalDefinition): string | null {
  if (state.status !== 'error') return null;
  return vertical.copy.onboarding.errors[state.code === 'try_again' ? 'tryAgain' : state.code === 'already_completed' ? 'alreadyCompleted' : state.code === 'slug_unavailable' ? 'slugUnavailable' : 'invalidData'];
}

export function OnboardingWizard({ verticals, initialVerticalKey, publicAppUrl }: OnboardingWizardProps) {
  const initialVertical = verticals.find((item) => item.manifest.key === initialVerticalKey) ?? verticals[0];
  const [verticalKey, setVerticalKey] = useState(initialVertical?.manifest.key ?? '');
  const [step, setStep] = useState(0);
  const [businessName, setBusinessName] = useState('');
  const [professionalName, setProfessionalName] = useState('');
  const [slug, setSlug] = useState('mi-negocio');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugAvailability, setSlugAvailability] = useState<
    'idle' | 'invalid' | 'checking' | 'available' | 'taken'
  >('checking');
  const [slugCheckAttempt, setSlugCheckAttempt] = useState(0);
  const [schedule, setSchedule] = useState(createDefaultSchedule);
  const [serviceName, setServiceName] = useState(initialVertical?.manifest.suggestedServices[0]?.name ?? '');
  const [servicePriceCop, setServicePriceCop] = useState(String(initialVertical?.manifest.suggestedServices[0]?.suggestedPriceCop ?? 0));
  const [serviceDurationMin, setServiceDurationMin] = useState(String(initialVertical?.manifest.suggestedServices[0]?.durationMin ?? 45));
  const [localError, setLocalError] = useState<'invalid_data' | 'slug_taken' | null>(null);
  const finishRequested = useRef(false);
  const [actionState, formAction, isPending] = useActionState(
    completeOnboardingAction,
    INITIAL_ONBOARDING_ACTION_STATE,
  );

  useEffect(() => {
    if (!isValidBusinessSlug(slug)) {
      setSlugAvailability('invalid');
      return;
    }

    const controller = new AbortController();
    setSlugAvailability('checking');

    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/public/slugs/${encodeURIComponent(slug)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) {
          if (!controller.signal.aborted) setSlugAvailability('idle');
          return;
        }
        const payload = (await response.json()) as { available?: unknown };
        if (!controller.signal.aborted) {
          setSlugAvailability(payload.available === true ? 'available' : 'taken');
        }
      } catch {
        if (!controller.signal.aborted) setSlugAvailability('idle');
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [slug, slugCheckAttempt]);

  useEffect(() => {
    if (slugAvailability !== 'idle') {
      return;
    }
    const retry = () => setSlugCheckAttempt((current) => current + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [slugAvailability]);

  const vertical = verticals.find((item) => item.manifest.key === verticalKey) ?? initialVertical;
  if (!vertical) return null;
  const copy = vertical.copy.onboarding;
  const errorMessage =
    localError === 'slug_taken'
      ? copy.errors.slugUnavailable
      : localError === 'invalid_data'
        ? copy.errors.invalidData
        : getErrorMessage(actionState, vertical);
  const appHost = new URL(publicAppUrl).host;
  const cssVariables = themeToCssVariables(vertical.theme) as CSSProperties;

  function updateSchedule(dayOfWeek: number, changes: Partial<ScheduleDay>) {
    setSchedule((current) =>
      current.map((day) => (day.dayOfWeek === dayOfWeek ? { ...day, ...changes } : day)),
    );
  }

  function updateVertical(nextKey: string) {
    const nextVertical = verticals.find((item) => item.manifest.key === nextKey);
    if (!nextVertical) return;
    const suggestedService = nextVertical.manifest.suggestedServices[0];
    setVerticalKey(nextKey);
    if (suggestedService) {
      setServiceName(suggestedService.name);
      setServicePriceCop(String(suggestedService.suggestedPriceCop));
      setServiceDurationMin(String(suggestedService.durationMin));
    }
  }

  function continueStep() {
    setLocalError(null);
    if (step === 0) {
      if (
        businessName.trim().length < 2 ||
        professionalName.trim().length < 2 ||
        !isValidBusinessSlug(slug)
      ) {
        setLocalError('invalid_data');
        return;
      }
      if (slugAvailability === 'taken') {
        setLocalError('slug_taken');
        return;
      }
      if (slugAvailability !== 'available') {
        return;
      }
    }
    if (step === 1 && !onboardingScheduleSchema.safeParse(schedule).success) {
      setLocalError('invalid_data');
      return;
    }
    setStep((current) => Math.min(current + 1, 2));
  }

  return (
    <div
      data-vertical={vertical.manifest.key}
      style={cssVariables}
      className="min-h-dvh bg-canvas text-ink"
    >
      <main className="mx-auto flex min-h-dvh w-full max-w-[520px] flex-col px-4 pb-8 pt-6 sm:px-6 sm:pt-10">
        <header className="mb-7">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{BRAND.name} · {copy.eyebrow}</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">{copy.title}</h1>
          <p className="mt-2 text-sm leading-6 text-ink-muted">{copy.description}</p>
        </header>

        <ol aria-label={copy.stepsAriaLabel} className="mb-6 grid grid-cols-3 gap-2">
          {copy.stepLabels.map((label, index) => (
            <li key={label} aria-current={step === index ? 'step' : undefined}>
              <div className={`h-1.5 rounded-pill ${index <= step ? 'bg-accent' : 'bg-border/30'}`} />
              <p className={`mt-2 text-xs font-medium ${index === step ? 'text-ink' : 'text-ink-muted'}`}>
                <span className="sr-only">{copy.stepLabelPrefix} {index + 1}: </span>{label}
              </p>
            </li>
          ))}
        </ol>

        <form
          action={formAction}
          className="flex flex-1 flex-col"
          onSubmit={(event) => {
            if (!finishRequested.current) {
              event.preventDefault();
              return;
            }
            finishRequested.current = false;
          }}
        >
          <section aria-labelledby="step-heading" className="flex-1 rounded-card bg-surface p-5 shadow-sm ring-1 ring-border/25 sm:p-6">
            {step === 0 && (
              <div className="space-y-5">
                <div>
                  <h2 id="step-heading" className="text-xl font-bold text-ink">{copy.identityTitle}</h2>
                  <p className="mt-1 text-sm text-ink-muted">{copy.identityHint}</p>
                </div>
                <div className="space-y-4">
                  <label className="block text-sm font-semibold text-ink">
                    {copy.businessNameLabel}
                    <input
                      autoComplete="organization"
                      className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      maxLength={80}
                      onChange={(event) => {
                        const nextName = event.currentTarget.value;
                        setBusinessName(nextName);
                        if (!slugTouched) setSlug(suggestBusinessSlug(nextName));
                      }}
                      required
                      value={businessName}
                    />
                  </label>
                  <label className="block text-sm font-semibold text-ink">
                    {copy.professionalNameLabel}
                    <input
                      autoComplete="name"
                      className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      maxLength={80}
                      onChange={(event) => setProfessionalName(event.currentTarget.value)}
                      required
                      value={professionalName}
                    />
                  </label>
                  <label className="block text-sm font-semibold text-ink">
                    {copy.slugLabel}
                    <div className="mt-2 flex min-h-12 items-center rounded-2xl border border-border bg-surface px-4 focus-within:ring-2 focus-within:ring-accent">
                      <span aria-hidden="true" className="text-sm text-ink-muted">{appHost}/</span>
                      <input
                        autoCapitalize="none"
                        autoComplete="off"
                        className="min-h-12 min-w-0 flex-1 bg-transparent pl-1 text-base font-normal text-ink outline-none"
                        maxLength={40}
                        onChange={(event) => {
                          setSlugTouched(true);
                          setSlug(event.currentTarget.value.toLowerCase());
                        }}
                        onFocus={() => {
                          if (slugAvailability === 'idle') {
                            setSlugCheckAttempt((current) => current + 1);
                          }
                        }}
                        required
                        spellCheck={false}
                        value={slug}
                      />
                    </div>
                    <span className="mt-1 block text-xs font-normal text-ink-muted">{copy.slugHint}</span>
                    {slugAvailability !== 'idle' || isValidBusinessSlug(slug) ? (
                      <span
                        aria-live="polite"
                        className={`mt-1 block text-xs font-medium ${
                          slugAvailability === 'available'
                            ? 'text-status-done-ink'
                            : slugAvailability === 'taken' ||
                                slugAvailability === 'invalid' ||
                                slugAvailability === 'idle'
                              ? 'text-status-late-ink'
                              : 'text-ink-muted'
                        }`}
                      >
                        {slugAvailability === 'checking'
                          ? copy.slugCheckingHint
                          : slugAvailability === 'available'
                            ? copy.slugAvailableHint
                            : slugAvailability === 'taken'
                              ? copy.slugTakenHint
                              : slugAvailability === 'invalid'
                                ? copy.slugInvalidHint
                                : copy.slugCheckFailedHint}
                      </span>
                    ) : null}
                  </label>
                  <label className="block text-sm font-semibold text-ink">
                    {copy.verticalLabel}
                    <select
                      className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      onChange={(event) => updateVertical(event.currentTarget.value)}
                      value={verticalKey}
                    >
                      {verticals.map((item) => (
                        <option key={item.manifest.key} value={item.manifest.key}>{item.manifest.displayName}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-5">
                <div>
                  <h2 id="step-heading" className="text-xl font-bold text-ink">{copy.scheduleTitle}</h2>
                  <p className="mt-1 text-sm leading-6 text-ink-muted">{copy.scheduleHint}</p>
                </div>
                <div className="space-y-3">
                  {sortWorkingHoursForDisplay(schedule).map((day) => (
                    <fieldset key={day.dayOfWeek} className="rounded-2xl border border-border/40 p-3">
                      <legend className="sr-only">{copy.weekdays[day.dayOfWeek]}</legend>
                      <label className="flex min-h-12 items-center gap-3 font-semibold text-ink">
                        <input
                          checked={day.isWorking}
                          className="h-5 w-5 accent-accent"
                          onChange={(event) => updateSchedule(day.dayOfWeek, { isWorking: event.currentTarget.checked })}
                          type="checkbox"
                        />
                        <span>{copy.weekdays[day.dayOfWeek]}</span>
                        <span className="ml-auto text-xs font-normal text-ink-muted">{day.isWorking ? copy.openStatusLabel : copy.closedStatusLabel}</span>
                      </label>
                      {day.isWorking && (
                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <label className="text-xs font-semibold text-ink-muted">
                            {copy.startTimeLabel}
                            <input
                              className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              onChange={(event) => updateSchedule(day.dayOfWeek, { startTime: event.currentTarget.value })}
                              required
                              type="time"
                              value={day.startTime}
                            />
                          </label>
                          <label className="text-xs font-semibold text-ink-muted">
                            {copy.endTimeLabel}
                            <input
                              className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              onChange={(event) => updateSchedule(day.dayOfWeek, { endTime: event.currentTarget.value })}
                              required
                              type="time"
                              value={day.endTime}
                            />
                          </label>
                          <label className="text-xs font-semibold text-ink-muted">
                            {copy.breakStartLabel}
                            <input
                              className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              onChange={(event) => updateSchedule(day.dayOfWeek, { breakStart: event.currentTarget.value || null })}
                              type="time"
                              value={day.breakStart ?? ''}
                            />
                          </label>
                          <label className="text-xs font-semibold text-ink-muted">
                            {copy.breakEndLabel}
                            <input
                              className="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 text-base text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              onChange={(event) => updateSchedule(day.dayOfWeek, { breakEnd: event.currentTarget.value || null })}
                              type="time"
                              value={day.breakEnd ?? ''}
                            />
                          </label>
                        </div>
                      )}
                    </fieldset>
                  ))}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                <div>
                  <h2 id="step-heading" className="text-xl font-bold text-ink">{copy.serviceTitle}</h2>
                  <p className="mt-1 text-sm text-ink-muted">{copy.serviceHint}</p>
                </div>
                <div className="space-y-4">
                  <label className="block text-sm font-semibold text-ink">
                    {copy.serviceNameLabel}
                    <input
                      className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      maxLength={80}
                      onChange={(event) => setServiceName(event.currentTarget.value)}
                      required
                      value={serviceName}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-sm font-semibold text-ink">
                      {copy.priceLabel}
                      <input
                        className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        inputMode="numeric"
                        max="999999999"
                        min="0"
                        onChange={(event) => setServicePriceCop(event.currentTarget.value)}
                        required
                        type="number"
                        value={servicePriceCop}
                      />
                    </label>
                    <label className="block text-sm font-semibold text-ink">
                      {copy.durationLabel}
                      <input
                        className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        max="480"
                        min="5"
                        onChange={(event) => setServiceDurationMin(event.currentTarget.value)}
                        required
                        type="number"
                        value={serviceDurationMin}
                      />
                    </label>
                  </div>
                </div>
                <p className="rounded-2xl bg-accent-soft px-4 py-3 text-sm leading-6 text-ink">
                  {copy.paymentMethodsSummary}
                </p>
                <input name="businessName" type="hidden" value={businessName} />
                <input name="professionalName" type="hidden" value={professionalName} />
                <input name="slug" type="hidden" value={slug} />
                <input name="vertical" type="hidden" value={verticalKey} />
                <input name="schedule" type="hidden" value={JSON.stringify(schedule)} />
                <input name="serviceName" type="hidden" value={serviceName} />
                <input name="servicePriceCop" type="hidden" value={servicePriceCop} />
                <input name="serviceDurationMin" type="hidden" value={serviceDurationMin} />
              </div>
            )}
          </section>

          <div className="mt-5 space-y-3">
            {errorMessage && <p className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink" role="alert">{errorMessage}</p>}
            <div className="flex gap-3">
              {step > 0 && (
                <button
                  className="min-h-12 flex-1 rounded-pill border border-border bg-surface px-5 text-sm font-semibold text-ink hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  onClick={() => { setLocalError(null); setStep((current) => Math.max(current - 1, 0)); }}
                  type="button"
                >
                  {copy.backAction}
                </button>
              )}
              {step < 2 ? (
                <button
                  className="min-h-12 flex-1 rounded-pill bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  disabled={step === 0 && slugAvailability !== 'available'}
                  onClick={continueStep}
                  type="button"
                >
                  {copy.continueAction}
                </button>
              ) : (
                <button
                  className="min-h-12 flex-1 rounded-pill bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  disabled={isPending}
                  onClick={() => { finishRequested.current = true; }}
                  type="submit"
                >
                  {isPending ? copy.savingLabel : copy.finishAction}
                </button>
              )}
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}
