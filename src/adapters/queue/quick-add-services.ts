import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

export interface QuickAddService {
  readonly uuid: string;
  readonly name: string;
  readonly durationMin: number;
}

const rowsSchema = z.array(
  z.object({
    uuid: z.string().uuid(),
    name: z.string().min(1).max(120),
    duration_min: z.number().int().min(5).max(480),
  }),
);

/** Active services of the professional, in catalog order, for the (+) quick-add sheet. */
export async function loadQuickAddServices(
  supabase: SupabaseClient,
  professionalId: number,
): Promise<QuickAddService[]> {
  const { data, error } = await supabase
    .from('services')
    .select('uuid, name, duration_min')
    .eq('professional_id', professionalId)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

  const parsed = error ? null : rowsSchema.safeParse(data);
  if (!parsed?.success) {
    return [];
  }
  return parsed.data.map((row) => ({
    uuid: row.uuid,
    name: row.name,
    durationMin: row.duration_min,
  }));
}
