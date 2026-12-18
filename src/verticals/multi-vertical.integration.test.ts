import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { getPublicBookingAvailability } from '@/adapters/booking/public-booking';
import { loadProfessionalQueueDay } from '@/adapters/queue/professional-queue';
import { getPublicLiveStatus } from '@/adapters/queue/public-live-status';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';
import {
  DEFAULT_VERTICAL_KEY,
  getVertical,
  resolveVerticalOrDefault,
  themeToCssVariables,
} from '@/verticals';

const BOGOTA = 'America/Bogota';

describe('Local Supabase integration: multi-vertical isolation primaria <-> demo_minimal (T-038)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
  const slug = `multi-vertical-${suffix}`.toLowerCase();
  const email = `multi-vertical-${suffix}@test.local`;
  let authUserId: string | null = null;
  let businessId: number | null = null;
  let professionalId: number | null = null;
  let serviceUuid = '';

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anonClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const createdUser = await adminClient.auth.admin.createUser({
      email,
      password: `Pass-${suffix}-Strong!`,
      email_confirm: true,
    });
    if (createdUser.error || !createdUser.data.user) {
      throw new Error(`Failed creating auth user: ${createdUser.error?.message}`);
    }
    authUserId = createdUser.data.user.id;

    const { data: businessRow, error: businessError } = await adminClient
      .from('businesses')
      .insert({
        slug,
        name: 'Estudio Multi Vertical',
        vertical: DEFAULT_VERTICAL_KEY,
        timezone: BOGOTA,
        address: 'Calle 10 # 5-20, Bogotá',
        is_onboarding_complete: true,
      })
      .select('id')
      .single<{ id: number }>();
    if (businessError || !businessRow) {
      throw new Error(`Failed creating business: ${businessError?.message}`);
    }
    businessId = businessRow.id;

    const { data: professionalRow, error: professionalError } = await adminClient
      .from('professionals')
      .insert({
        business_id: businessId,
        user_id: authUserId,
        display_name: 'Profesional Multi Vertical',
        is_active: true,
      })
      .select('id')
      .single<{ id: number }>();
    if (professionalError || !professionalRow) {
      throw new Error(`Failed creating professional: ${professionalError?.message}`);
    }
    professionalId = professionalRow.id;

    const scheduleRows = Array.from({ length: 7 }, (_, dayOfWeek) => ({
      business_id: businessId,
      professional_id: professionalId,
      day_of_week: dayOfWeek,
      is_working: true,
      start_time: '09:00',
      end_time: '19:00',
      break_start: null,
      break_end: null,
    }));
    const { error: scheduleError } = await adminClient.from('working_hours').insert(scheduleRows);
    if (scheduleError) {
      throw new Error(`Failed creating working hours: ${scheduleError.message}`);
    }

    const { data: serviceRow, error: serviceError } = await adminClient
      .from('services')
      .insert({
        business_id: businessId,
        professional_id: professionalId,
        name: 'Servicio Multi Vertical',
        price_cop: 35000,
        duration_min: 30,
        is_active: true,
        sort_order: 0,
      })
      .select('uuid')
      .single<{ uuid: string }>();
    if (serviceError || !serviceRow) {
      throw new Error(`Failed creating service: ${serviceError?.message}`);
    }
    serviceUuid = serviceRow.uuid;
  });

  afterAll(async () => {
    if (businessId !== null) {
      await adminClient.from('queue_entries').delete().eq('business_id', businessId);
      await adminClient.from('message_log').delete().eq('business_id', businessId);
      await adminClient.from('appointments').delete().eq('business_id', businessId);
      await adminClient.from('customers').delete().eq('business_id', businessId);
      await adminClient.from('working_hours').delete().eq('business_id', businessId);
      await adminClient.from('services').delete().eq('business_id', businessId);
      await adminClient.from('professionals').delete().eq('business_id', businessId);
      await adminClient.from('businesses').delete().eq('id', businessId);
    }
    if (authUserId !== null) {
      await adminClient.auth.admin.deleteUser(authUserId);
    }
    const { data: remainingBusinesses } = await adminClient
      .from('businesses')
      .select('id')
      .eq('slug', slug);
    expect(remainingBusinesses ?? []).toEqual([]);
  });

  function assertVerticalSnapshot(
    verticalKey: string,
    publicBusiness: { readonly vertical: string; readonly slug: string },
    tenantVertical: string,
  ) {
    const vertical = resolveVerticalOrDefault(verticalKey);
    const cssVars = themeToCssVariables(vertical.theme);
    expect(publicBusiness.vertical).toBe(verticalKey);
    expect(tenantVertical).toBe(verticalKey);
    expect(vertical.manifest.key).toBe(verticalKey);
    expect(cssVars['--color-accent']).toBe(getVertical(verticalKey).theme.colors.accent);
    expect(vertical.copy.publicLanding.bookPrimaryCta.length).toBeGreaterThan(0);
    expect(vertical.copy.booking.title.length).toBeGreaterThan(0);
    expect(vertical.copy.queue.publicTitle.length).toBeGreaterThan(0);
    expect(vertical.copy.today.title.length).toBeGreaterThan(0);
  }

  it('switches landing, booking, queue and panel contracts cleanly when businesses.vertical toggles', async () => {
    const tenantClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await tenantClient.auth.signInWithPassword({
      email,
      password: `Pass-${suffix}-Strong!`,
    });
    if (signInError) {
      throw new Error(`Failed signing in tenant: ${signInError.message}`);
    }

    const observed: Record<string, string> = {};

    for (const verticalKey of [DEFAULT_VERTICAL_KEY, 'demo_minimal', DEFAULT_VERTICAL_KEY] as const) {
      const { error: updateError } = await adminClient
        .from('businesses')
        .update({ vertical: verticalKey })
        .eq('id', businessId!);
      expect(updateError).toBeNull();

      // Landing (`get_public_business`, anon) + panel (`businesses` under tenant RLS).
      const { data: publicData, error: publicError } = await anonClient.rpc(
        'get_public_business',
        { p_slug: slug },
      );
      expect(publicError).toBeNull();
      expect(publicData).not.toBeNull();
      const publicBusiness = publicData as { vertical: string; slug: string };

      const { data: tenantBusiness, error: tenantError } = await tenantClient
        .from('businesses')
        .select('vertical')
        .eq('id', businessId!)
        .single<{ vertical: string }>();
      expect(tenantError).toBeNull();

      // Booking context + availability (anon).
      const availability = await getPublicBookingAvailability(
        { slug, serviceUuids: [serviceUuid] },
        { supabase: anonClient },
      );
      expect(availability.ok).toBe(true);
      if (availability.ok) {
        expect(availability.slug).toBe(slug);
        expect(availability.totalPriceCop).toBe(35000);
        expect(availability.totalDurationMin).toBe(30);
      }

      // Queue / live status public context (anon) and panel queue day (tenant).
      const liveStatus = await getPublicLiveStatus(slug, { supabase: anonClient });
      expect(liveStatus.ok).toBe(true);
      const queueDay = await loadProfessionalQueueDay(
        tenantClient,
        { now: () => new Date() },
        {
          businessId: businessId!,
          professionalId: professionalId!,
          timeZone: BOGOTA,
        },
      );
      expect(queueDay.entries).toEqual([]);

      assertVerticalSnapshot(
        verticalKey,
        publicBusiness,
        tenantBusiness?.vertical ?? '',
      );
      const vertical = resolveVerticalOrDefault(verticalKey);
      expect(vertical.manifest.key).toBe(verticalKey);
      observed[verticalKey] = `${themeToCssVariables(vertical.theme)['--color-accent']}|${vertical.copy.terms.professionalSingular}|${vertical.copy.booking.title}`;
    }

    const primarySnapshot = observed[DEFAULT_VERTICAL_KEY];
    expect(primarySnapshot).toBeDefined();
    expect(primarySnapshot).not.toBe(observed.demo_minimal);
    expect(primarySnapshot).toBe(
      `${'#9A4B16'}|${getVertical(DEFAULT_VERTICAL_KEY).copy.terms.professionalSingular}|${getVertical(DEFAULT_VERTICAL_KEY).copy.booking.title}`,
    );
  });
});
