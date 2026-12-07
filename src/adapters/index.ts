/**
 * Infrastructure adapters layer (`src/adapters/`).
 * Concrete implementations for persistence, storage, clock, and messaging live here.
 */
export const ADAPTERS_LAYER_READY = true;

export { createSupabaseBrowserClient } from './supabase/browser';
export { SystemClock } from './clock/system-clock';
export { FakeClock } from './clock/fake-clock';
export {
  PUBLIC_MEDIA_BUCKET,
  SupabaseFileStorage,
  type SupabaseFileStorageOptions,
} from './storage/supabase-file-storage';
export { InMemoryFileStorage } from './storage/in-memory-file-storage';
export {
  SimulatorMessageProvider,
  type SimulatedMessageRecord,
  type SimulatorMessageProviderOptions,
} from './messaging/simulator-message-provider';
