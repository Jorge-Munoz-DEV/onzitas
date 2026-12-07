import 'server-only';

import { redirect } from 'next/navigation';
import { DEFAULT_PRIVATE_PATH, LOGIN_PATH } from '@/core';
import { createSupabaseServerClient } from './server';

export interface AuthenticatedProfessionalUser {
  readonly id: string;
  readonly email: string | null;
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
