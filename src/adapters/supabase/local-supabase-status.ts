import { execFileSync } from 'node:child_process';

export interface LocalSupabaseStatusJson {
  readonly API_URL: string;
  readonly ANON_KEY: string;
  readonly SERVICE_ROLE_KEY: string;
}

/**
 * Reads the local Supabase CLI status so integration tests can talk to the
 * stack started by `pnpm dlx supabase start`.
 */
export function readLocalSupabaseStatus(): LocalSupabaseStatusJson {
  const raw = execFileSync('pnpm', ['dlx', 'supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      SUPABASE_TELEMETRY_DISABLED: '1',
    },
  });
  const startIdx = raw.indexOf('{');
  const endIdx = raw.lastIndexOf('}');

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`Could not parse supabase status JSON output: ${raw}`);
  }
  return JSON.parse(raw.slice(startIdx, endIdx + 1)) as LocalSupabaseStatusJson;
}
