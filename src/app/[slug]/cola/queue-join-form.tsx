'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type CSSProperties, type FormEvent } from 'react';
import type { PublicBusinessService } from '@/app/_lib/public-business';
import { BRAND } from '@/config/brand';
import { normalizePhoneToE164 } from '@/core';
import type { VerticalQueueCopy } from '@/verticals/types';
import { resolveStoredQueueToken } from './actions';

interface QueueJoinFormProps {
  readonly slug: string;
  readonly businessName: string;
  readonly services: readonly PublicBusinessService[];
  readonly entryOrigin?: 'public_web' | 'qr';
  readonly copy: VerticalQueueCopy;
  readonly verticalKey: string;
  readonly themeVariables: CSSProperties;
}

const STORAGE_KEY = `${BRAND.slug}:queue-tokens`;

function readStoredQueueTokens(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function rememberQueueToken(token: string): void {
  try {
    const previous = readStoredQueueTokens();
    const next = [token, ...previous.filter((item) => item !== token)].slice(0, 10);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private-mode or quota failures must never block the queue redirect.
  }
}

async function findStoredActiveToken(slug: string): Promise<string | null> {
  for (const token of readStoredQueueTokens()) {
    try {
      const resolution = await resolveStoredQueueToken(token);
      if (resolution.ok && resolution.active && resolution.businessSlug === slug) {
        return token;
      }
    } catch {
      // Ignore invalid or stale tokens and keep looking.
    }
  }
  return null;
}

function errorMessageFor(code: string | null, copy: VerticalQueueCopy): string {
  switch (code) {
    case 'rate_limited':
      return copy.errors.rateLimited;
    case 'service_not_available':
      return copy.errors.serviceUnavailable;
    case 'business_closed':
      return copy.errors.businessClosed;
    case 'business_not_found':
    case 'unavailable':
    case 'upstream_error':
      return copy.errors.businessUnavailable;
    case 'invalid_input':
    case 'request_rejected':
    case 'data_policy_required':
      return copy.errors.invalidData;
    default:
      return copy.errors.generic;
  }
}

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

export function QueueJoinForm({
  slug,
  businessName,
  services,
  entryOrigin = 'public_web',
  copy,
  verticalKey,
  themeVariables,
}: QueueJoinFormProps) {
  const router = useRouter();
  const [selectedServiceUuid, setSelectedServiceUuid] = useState(services[0]?.uuid ?? '');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState(`${BRAND.defaultCountryCallingCode} `);
  const [dataPolicyAccepted, setDataPolicyAccepted] = useState(false);
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState(false);
  const [nameInvalid, setNameInvalid] = useState(false);
  const [phoneInvalid, setPhoneInvalid] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const trimmedName = customerName.trim();
    const isNameInvalid = trimmedName.length < 2 || trimmedName.length > 80;
    const isPhoneInvalid =
      normalizePhoneToE164(phone.trim(), BRAND.defaultCountryCallingCode) === null;
    const isServiceMissing = selectedServiceUuid.length === 0;
    setNameInvalid(isNameInvalid);
    setPhoneInvalid(isPhoneInvalid);
    if (isNameInvalid || isPhoneInvalid || isServiceMissing) {
      setErrorMessage(copy.errors.invalidData);
      return;
    }
    if (!dataPolicyAccepted) {
      setPolicyError(true);
      return;
    }
    setPolicyError(false);
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch(`/api/public/businesses/${encodeURIComponent(slug)}/queue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceUuid: selectedServiceUuid,
          customerName: trimmedName,
          phone: phone.trim(),
          dataPolicyAccepted,
          whatsappOptIn,
          origin: entryOrigin,
          website,
        }),
      });
      const payload: unknown = await response.json();
      if (
        response.ok &&
        typeof payload === 'object' &&
        payload !== null &&
        (payload as { ok?: unknown }).ok === true &&
        typeof (payload as { accessToken?: unknown }).accessToken === 'string' &&
        (payload as { accessToken: string }).accessToken.length > 0
      ) {
        const accessToken = (payload as { accessToken: string }).accessToken;
        rememberQueueToken(accessToken);
        router.push(`/t/${accessToken}`);
        return;
      }

      const code =
        typeof payload === 'object' && payload !== null
          ? ((payload as { code?: unknown }).code as string | undefined) ?? null
          : null;

      if (code === 'data_policy_required') {
        setPolicyError(true);
        setErrorMessage(copy.dataPolicyRequiredError);
        setSubmitting(false);
        return;
      }

      if (code === 'already_in_queue') {
        const storedToken = await findStoredActiveToken(slug);
        if (storedToken) {
          router.push(`/t/${storedToken}`);
          return;
        }
        setErrorMessage(copy.alreadyInQueueMessage);
        setSubmitting(false);
        return;
      }

      setErrorMessage(errorMessageFor(code, copy));
      setSubmitting(false);
    } catch {
      setErrorMessage(copy.errors.generic);
      setSubmitting(false);
    }
  }

  return (
    <main
      data-vertical={verticalKey}
      style={themeVariables}
      className="min-h-dvh bg-canvas px-4 py-6 text-ink sm:py-10"
    >
      <div className="mx-auto w-full max-w-[560px] space-y-4">
        <header className="space-y-3">
          <Link
            href={`/${slug}`}
            className="inline-flex min-h-12 items-center text-sm font-semibold text-ink-muted underline-offset-4 hover:underline"
          >
            ← {businessName}
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {copy.publicTitle}
            </h1>
            <p className="mt-1 text-sm leading-6 text-ink-muted">{copy.publicSubtitle}</p>
          </div>
        </header>

        <form
          className="space-y-4 rounded-card bg-surface p-5 ring-1 ring-border/25 sm:p-6"
          onSubmit={handleSubmit}
          noValidate
        >
          <fieldset>
            <legend className="text-sm font-semibold text-ink">{copy.servicesLabel}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {services.map((service) => {
                const isSelected = selectedServiceUuid === service.uuid;
                return (
                  <button
                    key={service.uuid}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={submitting}
                    onClick={() => {
                      setSelectedServiceUuid(service.uuid);
                      setErrorMessage(null);
                    }}
                    className={`inline-flex min-h-12 flex-col items-start justify-center rounded-2xl px-4 py-2 text-left text-sm font-semibold transition-colors ${
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-canvas text-ink ring-1 ring-border/30'
                    }`}
                  >
                    <span>{service.name}</span>
                    <span
                      className={`text-xs font-medium ${
                        isSelected ? 'text-primary-foreground' : 'text-ink-muted'
                      }`}
                    >
                      {service.duration_min} {copy.minutesShortUnit} · {formatCop(service.price_cop)}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="block text-sm font-semibold text-ink">
            {copy.nameLabel}
            <input
              autoComplete="name"
              aria-invalid={nameInvalid || undefined}
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              disabled={submitting}
              maxLength={80}
              minLength={2}
              placeholder={copy.namePlaceholder}
              value={customerName}
              onChange={(event) => {
                setCustomerName(event.currentTarget.value);
                if (nameInvalid) {
                  setNameInvalid(false);
                }
                setErrorMessage(null);
              }}
              required
            />
          </label>

          <label className="block text-sm font-semibold text-ink">
            {copy.phoneLabel}
            <input
              autoComplete="tel"
              aria-invalid={phoneInvalid || undefined}
              className="mt-2 min-h-12 w-full rounded-2xl border border-border bg-surface px-4 text-base font-normal text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
              disabled={submitting}
              inputMode="tel"
              maxLength={24}
              type="tel"
              value={phone}
              onChange={(event) => {
                setPhone(event.currentTarget.value);
                if (phoneInvalid) {
                  setPhoneInvalid(false);
                }
                setErrorMessage(null);
              }}
              required
            />
            <span className="mt-1 block text-xs font-normal text-ink-muted">{copy.phoneHint}</span>
          </label>

          <div className="space-y-2">
            <label className="flex min-h-12 items-start gap-3 rounded-2xl bg-canvas p-3 text-sm text-ink ring-1 ring-border/20">
              <input
                checked={dataPolicyAccepted}
                className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                disabled={submitting}
                onChange={(event) => {
                  setDataPolicyAccepted(event.currentTarget.checked);
                  if (event.currentTarget.checked) {
                    setPolicyError(false);
                  }
                  setErrorMessage(null);
                }}
                type="checkbox"
              />
              <span>
                {copy.dataPolicyLabel}{' '}
                <Link
                  className="font-semibold text-accent underline underline-offset-4"
                  href="/privacy"
                  target="_blank"
                  rel="noreferrer"
                >
                  {copy.dataPolicyLinkLabel}
                </Link>
              </span>
            </label>
            {policyError ? (
              <p role="alert" className="text-sm font-medium text-status-late-ink">
                {copy.dataPolicyRequiredError}
              </p>
            ) : null}

            <label className="flex min-h-12 items-start gap-3 rounded-2xl bg-canvas p-3 text-sm text-ink ring-1 ring-border/20">
              <input
                checked={whatsappOptIn}
                className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                disabled={submitting}
                onChange={(event) => setWhatsappOptIn(event.currentTarget.checked)}
                type="checkbox"
              />
              <span>
                {copy.whatsappOptInLabel}
                <span className="mt-0.5 block text-xs text-ink-muted">{copy.whatsappOptInHint}</span>
              </span>
            </label>
          </div>

          <div className="sr-only" aria-hidden="true">
            <label>
              {copy.honeypotLabel}
              <input
                autoComplete="off"
                disabled={submitting}
                tabIndex={-1}
                value={website}
                onChange={(event) => setWebsite(event.currentTarget.value)}
              />
            </label>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-2xl bg-status-late px-4 py-3 text-sm font-semibold text-status-late-ink"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? copy.submittingLabel : copy.joinCta}
          </button>
        </form>

        <footer className="px-2 pb-4 text-center text-xs text-ink-muted">
          {businessName} · {BRAND.name}
        </footer>
      </div>
    </main>
  );
}
