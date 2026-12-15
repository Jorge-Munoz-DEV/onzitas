'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { BRAND } from '@/config/brand';
import type { ProfessionalQueueResult } from '@/core';
import type { QuickAddService } from '@/adapters/queue/quick-add-services';
import type { VerticalQueueCopy } from '@/verticals/types';

export type QuickAddSubmit = (input: {
  readonly serviceUuid: string;
  readonly customerName: string;
  readonly phone: string;
}) => Promise<ProfessionalQueueResult>;

interface QuickAddQueueSheetProps {
  readonly services: readonly QuickAddService[];
  readonly submit: QuickAddSubmit;
  readonly copy: VerticalQueueCopy;
  readonly customerLabel: string;
  readonly onClose: () => void;
}

function messageForFailure(
  code: Extract<ProfessionalQueueResult, { ok: false }>['code'],
  copy: VerticalQueueCopy,
): string {
  switch (code) {
    case 'already_in_queue':
      return copy.quickAddDuplicateNotice;
    case 'invalid_input':
      return copy.errors.invalidData;
    case 'service_not_available':
      return copy.errors.serviceUnavailable;
    default:
      return copy.errors.generic;
  }
}

/** Two-field in-person queue entry (T-025): name + phone, main service preselected. */
export function QuickAddQueueSheet({
  services,
  submit,
  copy,
  customerLabel,
  onClose,
}: QuickAddQueueSheetProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serviceUuid, setServiceUuid] = useState(services[0]?.uuid ?? '');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState<string>(BRAND.defaultCountryCallingCode);
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const hasServices = services.length > 0;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || !serviceUuid) {
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const result = await submit({ serviceUuid, customerName, phone });
      if (!result.ok) {
        setNotice({ tone: 'error', text: messageForFailure(result.code, copy) });
        return;
      }
      router.refresh();
      onClose();
    });
  }

  return (
    <div className="w-full max-w-[448px] rounded-card bg-surface p-6 text-ink shadow-2xl ring-1 ring-border/25">
      <div className="flex items-center justify-between gap-3">
        <h2 id="quick-add-sheet-title" className="text-lg font-bold text-ink">
          {copy.quickAddTitle}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-pill bg-surface-muted px-4 text-sm font-semibold text-ink"
        >
          {copy.quickAddCloseCta}
        </button>
      </div>

      {!hasServices ? (
        <p role="status" className="mt-4 rounded-2xl bg-surface-muted px-4 py-3 text-sm text-ink">
          {copy.quickAddNoServicesNotice}
        </p>
      ) : (
        <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
          <div>
            <label htmlFor="quick-customer-name" className="block text-sm font-medium text-ink">
              {customerLabel}
            </label>
            <input
              id="quick-customer-name"
              name="fullName"
              type="text"
              required
              autoComplete="off"
              minLength={2}
              maxLength={80}
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              placeholder={copy.namePlaceholder}
              className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
            />
          </div>

          <div>
            <label htmlFor="quick-customer-phone" className="block text-sm font-medium text-ink">
              {copy.phoneLabel}
            </label>
            <input
              id="quick-customer-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              required
              autoComplete="off"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base text-ink ring-1 ring-border/35"
            />
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-ink">{copy.servicesLabel}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {services.map((service) => {
                const active = service.uuid === serviceUuid;
                return (
                  <button
                    key={service.uuid}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setServiceUuid(service.uuid)}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/25'
                    }`}
                  >
                    {service.name} · {service.durationMin} {copy.minutesShortUnit}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {notice ? (
            <p
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className="rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
            >
              {notice.text}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={isPending}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground disabled:opacity-60"
          >
            {isPending ? copy.quickAddSavingLabel : copy.quickAddSubmitCta}
          </button>
        </form>
      )}
    </div>
  );
}
