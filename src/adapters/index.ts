/**
 * Infrastructure adapters layer (`src/adapters/`).
 * Concrete implementations for persistence, storage, clock, and messaging live here.
 */
export const ADAPTERS_LAYER_READY = true;

export { createSupabaseBrowserClient } from './supabase/browser';
