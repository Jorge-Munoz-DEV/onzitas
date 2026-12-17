import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Clock, MessageProvider } from '@/core';
import { parseServerEnv, type ServerEnv } from '@/config/server-env';
import { SimulatorMessageProvider } from './simulator-message-provider';

export interface CreateMessageProviderOptions {
  readonly clock: Clock;
  readonly supabase?: SupabaseClient;
  readonly env?: ServerEnv;
}

/**
 * Selects the configured `MessageProvider` (`MESSAGE_PROVIDER`, default
 * `simulator`) without leaking server secrets to the client bundle.
 */
export function createMessageProvider(options: CreateMessageProviderOptions): MessageProvider {
  const env = options.env ?? parseServerEnv();
  if (env.MESSAGE_PROVIDER === 'whatsapp_cloud') {
    throw new Error(
      'MESSAGE_PROVIDER=whatsapp_cloud requiere WHATSAPP_ACCESS_TOKEN y WHATSAPP_PHONE_NUMBER_ID; el proveedor se habilita en T-037.',
    );
  }
  return new SimulatorMessageProvider({
    clock: options.clock,
    ...(options.supabase ? { supabase: options.supabase } : {}),
  });
}
