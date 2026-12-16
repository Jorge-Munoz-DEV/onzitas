import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadProfessionalReceipt } from '@/adapters/session/professional-session';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from '../../../_lib/owned-business';
import { ReceiptPaymentCard } from './receipt-payment-card';

export default async function ReceiptPaymentPage({
  params,
}: Readonly<{
  params: Promise<{ uuid: string }>;
}>) {
  const { uuid } = await params;
  const user = await requireOnboardedProfessionalUser(`/hoy/recibo/${uuid}`);
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const owned = await resolveOwnedBusinessContext(supabase, user.id);
  if (!owned) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const receipt = await loadProfessionalReceipt(
    supabase,
    {
      businessId: owned.businessId,
      professionalId: owned.professionalId,
    },
    uuid,
  );

  if (!receipt) {
    return (
      <section className="rounded-card bg-surface p-6 text-center ring-1 ring-border/25">
        <h1 className="text-xl font-bold tracking-tight text-ink">
          {vertical.copy.activeSession.receiptNotFoundTitle}
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          {vertical.copy.activeSession.receiptNotFoundHint}
        </p>
        <Link
          href="/hoy"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-pill bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground"
        >
          {vertical.copy.activeSession.backToTodayCta}
        </Link>
      </section>
    );
  }

  return (
    <ReceiptPaymentCard
      receipt={receipt}
      minutesShortUnit={vertical.copy.queue.minutesShortUnit}
      copy={vertical.copy.activeSession}
    />
  );
}
