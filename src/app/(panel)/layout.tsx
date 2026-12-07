import type { ReactNode } from 'react';
import { PanelShell } from '@/app/_components/panel-shell';
import { SignOutButton } from '@/app/_components/sign-out-button';
import { requireAuthenticatedProfessionalUser } from '@/adapters/supabase/auth';
import { resolveVerticalOrDefault } from '@/verticals';

export default async function AuthenticatedPanelLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  await requireAuthenticatedProfessionalUser('/hoy');
  const vertical = resolveVerticalOrDefault();

  return (
    <PanelShell vertical={vertical} headerAction={<SignOutButton />}>
      {children}
    </PanelShell>
  );
}
