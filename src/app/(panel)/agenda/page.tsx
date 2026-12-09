import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireOnboardedProfessionalUser } from '@/adapters/supabase/auth';
import { createSupabaseServerClient } from '@/adapters/supabase/server';
import { getZonedDateLabel } from '@/core';
import { resolveVerticalOrDefault } from '@/verticals';
import { TimeOffManager } from './time-off-manager';

const professionalRowSchema = z.object({
  id: z.number().int().positive(),
  business_id: z.number().int().positive(),
});

const businessRowSchema = z.object({
  timezone: z.string().min(1),
});

const timeOffRowsSchema = z.array(
  z.object({
    uuid: z.string().uuid(),
    starts_at: z.string(),
    ends_at: z.string(),
    reason: z.string().nullable(),
  }),
);

export default async function AgendaPanelPage() {
  const user = await requireOnboardedProfessionalUser('/agenda');
  const vertical = resolveVerticalOrDefault(user.vertical);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    notFound();
  }

  const { data: professionalData, error: professionalError } = await supabase
    .from('professionals')
    .select('id, business_id')
    .eq('user_id', user.id)
    .maybeSingle();
  const professional = professionalError ? null : professionalRowSchema.safeParse(professionalData);
  if (!professional?.success) {
    throw new Error('No se pudo cargar el espacio profesional.');
  }

  const { data: businessData, error: businessError } = await supabase
    .from('businesses')
    .select('timezone')
    .eq('id', professional.data.business_id)
    .maybeSingle();
  const business = businessError ? null : businessRowSchema.safeParse(businessData);
  if (!business?.success) {
    throw new Error('No se pudo cargar la configuración del negocio.');
  }

  const nowIso = new Date().toISOString();
  const { data: blocksData, error: blocksError } = await supabase
    .from('time_off')
    .select('uuid, starts_at, ends_at, reason')
    .eq('professional_id', professional.data.id)
    .gte('ends_at', nowIso)
    .order('starts_at', { ascending: true })
    .limit(20);
  const blocks = blocksError ? null : timeOffRowsSchema.safeParse(blocksData);
  if (!blocks?.success) {
    throw new Error('No se pudieron cargar los bloqueos puntuales.');
  }

  return (
    <section className="space-y-5">
      <header className="rounded-card bg-surface p-6 ring-1 ring-border/25">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{vertical.copy.nav.agenda}</h1>
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          {vertical.copy.schedule.timeOff.hint}
        </p>
      </header>

      <TimeOffManager
        copy={vertical.copy.schedule.timeOff}
        initialBlocks={blocks.data.map((block) => ({
          uuid: block.uuid,
          startsAt: block.starts_at,
          endsAt: block.ends_at,
          reason: block.reason,
        }))}
        timeZone={business.data.timezone}
        today={getZonedDateLabel(nowIso, business.data.timezone)}
      />
    </section>
  );
}
