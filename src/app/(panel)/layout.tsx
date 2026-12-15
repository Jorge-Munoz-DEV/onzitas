import type { ReactNode } from 'react';
import { PanelShell } from '@/app/_components/panel-shell';
import { SignOutButton } from '@/app/_components/sign-out-button';
import { loadQuickAddServices } from '@/adapters/queue/quick-add-services';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { resolveVerticalOrDefault } from '@/verticals';
import { resolveOwnedBusinessContext } from './_lib/owned-business';
import { addManualQueueEntryAction } from './_lib/queue-actions';

export default async function AuthenticatedPanelLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const vertical = resolveVerticalOrDefault(user.vertical);

  const supabase = await createSupabaseServerClient();
  const owned = supabase ? await resolveOwnedBusinessContext(supabase, user.id) : null;
  const services =
    supabase && owned ? await loadQuickAddServices(supabase, owned.professionalId) : [];

  return (
    <PanelShell
      vertical={vertical}
      headerAction={<SignOutButton />}
      quickAdd={owned ? { services, submit: addManualQueueEntryAction } : undefined}
    >
      {children}
    </PanelShell>
  );
}
