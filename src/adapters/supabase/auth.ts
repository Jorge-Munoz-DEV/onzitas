import 'server-only';

import { redirect } from 'next/navigation';
import { DEFAULT_PRIVATE_PATH, LOGIN_PATH } from '@/core';
import { createSupabaseServerClient } from './server';

export interface AuthenticatedProfessionalUser {
  readonly id: string;
  readonly email: string | null;
}

export interface OnboardedProfessionalUser extends AuthenticatedProfessionalUser {
  readonly vertical: string;
}

export async function getAuthenticatedProfessionalUser(): Promise<AuthenticatedProfessionalUser | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  return {
    id: user.id,
    email: user.email ?? null,
  };
}

export async function requireAuthenticatedProfessionalUser(
  currentPath: string = DEFAULT_PRIVATE_PATH,
): Promise<AuthenticatedProfessionalUser> {
  const user = await getAuthenticatedProfessionalUser();
  if (!user) {
    redirect(`${LOGIN_PATH}?next=${encodeURIComponent(currentPath)}`);
  }
  return user;
}

export async function getProfessionalWorkspaceStatus(
  userId: string,
): Promise<{ readonly status: 'needs_onboarding' | 'complete'; readonly vertical?: string }> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    throw new Error('Supabase no está configurado para consultar el espacio profesional.');
  }

  const { data: professional, error: professionalError } = await supabase
    .from('professionals')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (professionalError) throw new Error('No se pudo consultar el perfil profesional.');
  if (!professional) return { status: 'needs_onboarding' };

  const { data: business, error: businessError } = await supabase
    .from('businesses')
    .select('is_onboarding_complete, vertical')
    .eq('id', professional.business_id)
    .maybeSingle();

  if (businessError) throw new Error('No se pudo consultar el estado del negocio.');
  if (!business?.is_onboarding_complete) return { status: 'needs_onboarding' };
  return { status: 'complete', vertical: business.vertical };
}

export async function requireOnboardedProfessionalUser(
  currentPath: string = DEFAULT_PRIVATE_PATH,
): Promise<OnboardedProfessionalUser> {
  const user = await getAuthenticatedProfessionalUser();
  if (!user) redirect(`${LOGIN_PATH}?next=${encodeURIComponent(currentPath)}`);

  const status = await getProfessionalWorkspaceStatus(user.id);
  if (status.status !== 'complete' || !status.vertical) redirect('/onboarding');
  return { ...user, vertical: status.vertical };
}
