import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Clock, MessageProvider } from '@/core';
import { parseServerEnv, type ServerEnv } from '@/config/server-env';
import { SimulatorMessageProvider } from './simulator-message-provider';
import {
  DEFAULT_WHATSAPP_API_VERSION,
  WhatsAppCloudMessageProvider,
} from './whatsapp-cloud-message-provider';

export interface CreateMessageProviderOptions {
  readonly clock: Clock;
  readonly supabase?: SupabaseClient;
  readonly env?: ServerEnv;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Selects the configured `MessageProvider` (`MESSAGE_PROVIDER`, default
 * `simulator`) without leaking server secrets to the client bundle.
 */
export function createMessageProvider(options: CreateMessageProviderOptions): MessageProvider {
  const env = options.env ?? parseServerEnv();
  if (env.MESSAGE_PROVIDER === 'whatsapp_cloud') {
    if (!options.supabase) {
      throw new Error(
        'MESSAGE_PROVIDER=whatsapp_cloud requiere un cliente Supabase para registrar message_log.',
      );
    }
    if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
      throw new Error(
        'MESSAGE_PROVIDER=whatsapp_cloud requiere WHATSAPP_ACCESS_TOKEN y WHATSAPP_PHONE_NUMBER_ID.',
      );
    }
    return new WhatsAppCloudMessageProvider({
      clock: options.clock,
      supabase: options.supabase,
      accessToken: env.WHATSAPP_ACCESS_TOKEN,
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      apiVersion: env.WHATSAPP_API_VERSION ?? DEFAULT_WHATSAPP_API_VERSION,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
  }
  return new SimulatorMessageProvider({
    clock: options.clock,
    ...(options.supabase ? { supabase: options.supabase } : {}),
  });
}
