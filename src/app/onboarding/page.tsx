import { redirect } from 'next/navigation';
import {
  getProfessionalWorkspaceStatus,
  requireAuthenticatedProfessionalUser,
} from '@/adapters/supabase/auth';
import { getPublicEnv } from '@/config/env';
import { DEFAULT_VERTICAL_KEY, listVerticals } from '@/verticals';
import { OnboardingWizard } from './onboarding-wizard';

export const dynamic = 'force-dynamic';

export default async function OnboardingPage() {
  const user = await requireAuthenticatedProfessionalUser('/onboarding');
  const workspaceStatus = await getProfessionalWorkspaceStatus(user.id);
  if (workspaceStatus.status === 'complete') redirect('/hoy');

  return (
    <OnboardingWizard
      initialVerticalKey={DEFAULT_VERTICAL_KEY}
      publicAppUrl={getPublicEnv().NEXT_PUBLIC_APP_URL}
      verticals={listVerticals()}
    />
  );
}
