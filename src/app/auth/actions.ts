'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { LOGIN_PATH } from '@/core';

export async function signOutAction(): Promise<never> {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  redirect(LOGIN_PATH);
}
