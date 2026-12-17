'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ProfessionalReceiptView } from '@/adapters/session/professional-session';
import {
  computeTotalPaidCop,
  formatElapsedDuration,
  QUICK_TIP_OPTIONS_COP,
  resolveDefaultPaymentMethodCode,
} from '@/core';
import type { VerticalActiveSessionCopy } from '@/verticals/types';
import {
  confirmPaymentAction,
  sendReceiptSummaryAction,
} from '../../../_lib/session-actions';

interface ReceiptPaymentCardProps {
  readonly receipt: ProfessionalReceiptView;
  readonly minutesShortUnit: string;
  readonly copy: VerticalActiveSessionCopy;
}

const MAX_AMOUNT_COP = 100_000_000;
const MAX_TIP_COP = 50_000_000;

function formatCop(amountCop: number): string {
  return `$ ${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(amountCop)}`;
}

function sanitizeCopDigitsInput(raw: string, maxCop: number): string {
  const digitsOnly = raw.replace(/[^\d]/g, '');
  if (digitsOnly.length === 0) {
    return '';
  }
  const parsed = Number.parseInt(digitsOnly, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return '0';
  }
  return String(Math.min(maxCop, parsed));
}

function parseNonNegativeCopInput(raw: string, maxCop: number): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return 0;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return Math.min(maxCop, parsed);
}

export function ReceiptPaymentCard({
  receipt,
  minutesShortUnit,
  copy,
}: ReceiptPaymentCardProps) {
  const router = useRouter();
  const [selectedMethodCode, setSelectedMethodCode] = useState<string>(
    () => resolveDefaultPaymentMethodCode(receipt.paymentMethods) ?? '',
  );
  const [amountInput, setAmountInput] = useState<string>(() => String(receipt.subtotalCop));
  const [tipInput, setTipInput] = useState<string>('0');
  const [isPending, startTransition] = useTransition();
  const [isSendingReceipt, startReceiptTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receiptMessage, setReceiptMessage] = useState<{
    readonly tone: 'ok' | 'error';
    readonly text: string;
  } | null>(null);

  const amountCop = parseNonNegativeCopInput(amountInput, MAX_AMOUNT_COP);
  const tipCop = parseNonNegativeCopInput(tipInput, MAX_TIP_COP);
  const totalPaidCop = computeTotalPaidCop(amountCop, tipCop);

  function handleConfirmPayment() {
    if (isPending || !selectedMethodCode) {
      return;
    }

    setErrorMessage(null);
    startTransition(async () => {
      try {
        const result = await confirmPaymentAction({
          receiptUuid: receipt.uuid,
          paymentMethodCode: selectedMethodCode,
          amountCop,
          tipCop,
        });

        if (!result.ok) {
          setErrorMessage(
            result.code === 'payment_already_confirmed'
              ? copy.paymentAlreadyConfirmedError
              : copy.actionErrorNotice,
          );
          router.refresh();
          return;
        }

        router.push('/hoy');
        router.refresh();
      } catch {
        setErrorMessage(copy.actionErrorNotice);
        router.refresh();
      }
    });
  }

  function handleSendReceipt() {
    if (isSendingReceipt) {
      return;
    }
    setReceiptMessage(null);
    startReceiptTransition(async () => {
      try {
        const result = await sendReceiptSummaryAction({ receiptUuid: receipt.uuid });
        if (!result.ok) {
          setReceiptMessage({ tone: 'error', text: copy.sendReceiptError });
          return;
        }
        if (result.status === 'blocked_opt_out') {
          setReceiptMessage({ tone: 'error', text: copy.sendReceiptBlockedOptOut });
        } else if (result.status === 'blocked_limit') {
          setReceiptMessage({ tone: 'error', text: copy.sendReceiptBlockedLimit });
        } else if (result.status === 'blocked_quiet_hours') {
          setReceiptMessage({ tone: 'error', text: copy.sendReceiptBlockedQuietHours });
        } else if (result.status === 'failed') {
          setReceiptMessage({ tone: 'error', text: copy.sendReceiptError });
        } else {
          setReceiptMessage({ tone: 'ok', text: copy.sendReceiptSuccess });
        }
        router.refresh();
      } catch {
        setReceiptMessage({ tone: 'error', text: copy.sendReceiptError });
      }
    });
  }

  return (
    <div className="space-y-4">
      <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-accent">
              {copy.receiptTitle}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
              {receipt.customerName}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">{copy.receiptSubtitle}</p>
          </div>
          {receipt.durationSec !== null ? (
            <span className="rounded-pill bg-surface-muted px-3 py-1 font-mono text-sm font-bold text-ink">
              {formatElapsedDuration(receipt.durationSec)}
            </span>
          ) : null}
        </div>

        <ul className="mt-5 divide-y divide-border/15">
          {receipt.items.map((item) => (
            <li
              key={`${item.index}-${item.serviceName}`}
              className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
            >
              <span className="font-medium text-ink">
                {item.serviceName}
                {item.isExtra ? (
                  <span className="ml-1.5 inline-block rounded-pill bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">
                    {copy.extraBadge}
                  </span>
                ) : null}
                <span className="ml-1.5 text-xs text-ink-muted">
                  {item.plannedDurationMin} {minutesShortUnit}
                </span>
              </span>
              <span className="font-bold text-ink">
                {formatCop(item.unitPriceCop * item.quantity)}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex items-baseline justify-between border-t border-border/20 pt-4">
          <span className="text-sm font-medium text-ink-muted">{copy.subtotalLabel}</span>
          <span data-testid="receipt-subtotal-display" className="text-3xl font-extrabold text-ink">
            {formatCop(receipt.subtotalCop)}
          </span>
        </div>
      </section>

      <section className="rounded-card bg-surface p-5 ring-1 ring-border/25">
        <button
          type="button"
          disabled={isSendingReceipt}
          onClick={handleSendReceipt}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-surface-muted px-5 py-2.5 text-sm font-semibold text-ink ring-1 ring-border/30 disabled:opacity-60"
        >
          {isSendingReceipt ? copy.confirmingPaymentLabel : copy.sendReceiptWhatsappCta}
        </button>
        {receiptMessage ? (
          <p
            role="status"
            className={`mt-3 rounded-2xl px-4 py-2.5 text-sm font-medium ${
              receiptMessage.tone === 'ok'
                ? 'bg-status-done text-status-done-ink'
                : 'bg-status-late text-status-late-ink'
            }`}
          >
            {receiptMessage.text}
          </p>
        ) : null}
      </section>

      {receipt.status === 'confirmado_recibido' && receipt.payment ? (
        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <span className="inline-flex items-center rounded-pill bg-status-done px-3 py-1 text-xs font-bold text-status-done-ink">
            ✓ {copy.paymentConfirmedBadge}
          </span>
          <p className="mt-2 text-sm text-ink-muted">{copy.paymentConfirmedHint}</p>

          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">{copy.paymentMethodsLabel}</dt>
              <dd className="font-semibold text-ink">{receipt.payment.paymentMethodLabel}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">{copy.amountReceivedLabel}</dt>
              <dd className="font-semibold text-ink">{formatCop(receipt.payment.amountCop)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">{copy.tipLabel}</dt>
              <dd className="font-semibold text-ink">{formatCop(receipt.payment.tipCop)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t border-border/20 pt-2 text-base">
              <dt className="font-bold text-ink">{copy.totalWithTipLabel}</dt>
              <dd className="font-extrabold text-ink">
                {formatCop(receipt.payment.totalPaidCop)}
              </dd>
            </div>
          </dl>

          <Link
            href="/hoy"
            className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-base font-semibold text-primary-foreground"
          >
            {copy.backToTodayCta}
          </Link>
        </section>
      ) : (
        <section className="rounded-card bg-surface p-6 ring-1 ring-border/25">
          <div>
            <p className="text-sm font-semibold text-ink">{copy.paymentMethodsLabel}</p>
            {receipt.paymentMethods.length === 0 ? (
              <div className="mt-2 space-y-3 rounded-2xl bg-canvas p-4 ring-1 ring-border/25">
                <p className="text-sm text-ink-muted">{copy.noPaymentMethodsHint}</p>
                <Link
                  href="/perfil"
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground"
                >
                  {copy.managePaymentMethodsCta}
                </Link>
              </div>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {receipt.paymentMethods.map((method) => {
                  const active = selectedMethodCode === method.code;
                  return (
                    <button
                      key={method.code}
                      type="button"
                      aria-pressed={active}
                      disabled={isPending}
                      onClick={() => setSelectedMethodCode(method.code)}
                      className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-surface-muted text-ink ring-1 ring-border/30'
                      }`}
                    >
                      {active ? `✓ ${method.label}` : method.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-4">
            <label htmlFor="receipt-amount-cop" className="block text-sm font-semibold text-ink">
              {copy.amountReceivedLabel}
            </label>
            <input
              id="receipt-amount-cop"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={amountInput}
              disabled={isPending}
              onChange={(event) =>
                setAmountInput(sanitizeCopDigitsInput(event.target.value, MAX_AMOUNT_COP))
              }
              className="mt-1.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-lg font-bold text-ink ring-1 ring-border/35"
            />
          </div>

          <div className="mt-4">
            <label htmlFor="receipt-tip-cop" className="block text-sm font-semibold text-ink">
              {copy.tipLabel}
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {QUICK_TIP_OPTIONS_COP.map((quickTip) => {
                const active = tipCop === quickTip;
                return (
                  <button
                    key={quickTip}
                    type="button"
                    aria-pressed={active}
                    disabled={isPending}
                    onClick={() => setTipInput(String(quickTip))}
                    className={`inline-flex min-h-12 items-center rounded-pill px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60 ${
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-muted text-ink ring-1 ring-border/30'
                    }`}
                  >
                    {active ? `✓ ${formatCop(quickTip)}` : formatCop(quickTip)}
                  </button>
                );
              })}
            </div>
            <input
              id="receipt-tip-cop"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={tipInput}
              disabled={isPending}
              onChange={(event) =>
                setTipInput(sanitizeCopDigitsInput(event.target.value, MAX_TIP_COP))
              }
              className="mt-2.5 block min-h-12 w-full rounded-2xl bg-canvas px-4 py-3 text-base font-semibold text-ink ring-1 ring-border/35"
            />
          </div>

          <div className="mt-4 flex items-baseline justify-between border-t border-border/20 pt-4">
            <span className="text-sm font-medium text-ink-muted">{copy.totalWithTipLabel}</span>
            <span data-testid="receipt-total-paid-display" className="text-2xl font-extrabold text-ink">
              {formatCop(totalPaidCop)}
            </span>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="mt-4 rounded-2xl bg-status-late px-4 py-3 text-sm font-medium text-status-late-ink"
            >
              {errorMessage}
            </p>
          ) : null}

          <button
            type="button"
            disabled={isPending || selectedMethodCode.length === 0}
            onClick={handleConfirmPayment}
            className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-accent px-6 py-3 text-base font-semibold text-accent-foreground disabled:opacity-60"
          >
            {isPending
              ? copy.confirmingPaymentLabel
              : `${copy.confirmPaymentCta} · ${formatCop(totalPaidCop)}`}
          </button>
        </section>
      )}
    </div>
  );
}
