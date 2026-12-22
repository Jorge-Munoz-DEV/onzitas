'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { MessagingCustomerOption } from '@/adapters/messaging/professional-messaging';
import type { VerticalMessagingCopy } from '@/verticals/types';
import { sendTestMessageAction, simulateCustomerOptOutAction } from './actions';

interface MessagingTesterProps {
  readonly customers: readonly MessagingCustomerOption[];
  readonly copy: VerticalMessagingCopy;
}

const BUTTON_BASE =
  'inline-flex min-h-12 items-center justify-center rounded-pill px-4 text-sm font-semibold disabled:opacity-60';

export function MessagingTester({ customers, copy }: MessagingTesterProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ readonly tone: 'ok' | 'error'; readonly text: string } | null>(null);

  function runOptOut(customer: MessagingCustomerOption) {
    if (isPending) return;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await simulateCustomerOptOutAction({ customerId: customer.id });
        if (!result.ok) {
          setFeedback({ tone: 'error', text: copy.actionErrorNotice });
        } else {
          setFeedback({
            tone: 'ok',
            text: result.alreadyOptedOut ? copy.simulateOptOutAlready : copy.simulateOptOutDone,
          });
        }
        router.refresh();
      } catch {
        setFeedback({ tone: 'error', text: copy.actionErrorNotice });
      }
    });
  }

  function runTestSend(customer: MessagingCustomerOption) {
    if (isPending) return;
    setFeedback(null);
    startTransition(async () => {
      try {
        const result = await sendTestMessageAction({ customerId: customer.id });
        if (!result.ok || !result.status) {
          setFeedback({
            tone: 'error',
            text: result.errorMessage
              ? `${customer.fullName}: ${result.errorMessage}`
              : copy.actionErrorNotice,
          });
        } else {
          const statusKey = result.status as keyof typeof copy.statusLabels;
          const label = copy.statusLabels[statusKey] ?? result.status;
          const succeeded = result.status === 'sent' || result.status === 'simulated';
          setFeedback({
            tone: succeeded ? 'ok' : 'error',
            text: result.errorMessage
              ? `${customer.fullName}: ${label} — ${result.errorMessage}`
              : `${customer.fullName}: ${label}`,
          });
        }
        router.refresh();
      } catch {
        setFeedback({ tone: 'error', text: copy.actionErrorNotice });
      }
    });
  }

  return (
    <section className="rounded-card bg-surface p-5 ring-1 ring-border/25">
      <h2 className="text-lg font-bold tracking-tight text-ink">{copy.testActionsTitle}</h2>
      <p className="mt-1 text-sm text-ink-muted">{copy.testActionsHint}</p>

      {feedback ? (
        <p
          role="status"
          className={`mt-3 rounded-2xl px-4 py-2.5 text-sm font-medium ${
            feedback.tone === 'ok'
              ? 'bg-status-done text-status-done-ink'
              : 'bg-status-late text-status-late-ink'
          }`}
        >
          {feedback.text}
        </p>
      ) : null}

      {customers.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">{copy.inboxEmpty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border/15">
          {customers.map((customer) => {
            const optedOut = !customer.whatsappOptIn || customer.whatsappOptedOutAt !== null;
            return (
              <li key={customer.id} className="space-y-2 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">{customer.fullName}</p>
                    <p className="text-xs text-ink-muted">{customer.phoneE164}</p>
                  </div>
                  <span
                    className={`rounded-pill px-2.5 py-1 text-xs font-bold ${
                      optedOut
                        ? 'bg-status-late text-status-late-ink'
                        : 'bg-status-done text-status-done-ink'
                    }`}
                  >
                    {optedOut ? copy.optedOutBadge : copy.optInBadge}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isPending || optedOut}
                    onClick={() => runOptOut(customer)}
                    className={`${BUTTON_BASE} bg-surface-muted text-ink ring-1 ring-border/30`}
                  >
                    {copy.simulateOptOutCta}
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => runTestSend(customer)}
                    className={`${BUTTON_BASE} bg-accent text-accent-foreground`}
                  >
                    {copy.testSendCta}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
