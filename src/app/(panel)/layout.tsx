import type { ReactNode } from 'react';
import { PanelShell } from '@/app/_components/panel-shell';
import { SignOutButton } from '@/app/_components/sign-out-button';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function AuthenticatedPanelLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const user = await requireOnboardedProfessionalUser('/hoy');
  const vertical = resolveVerticalOrDefault(user.vertical);

  return (
    <PanelShell vertical={vertical} headerAction={<SignOutButton />}>
      {children}
    </PanelShell>
  );
}
