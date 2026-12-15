import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  getPublicBookingAvailability,
  submitPublicBooking,
} from '@/adapters/booking/public-booking';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';
import { isSlotInAvailabilityWindow, zonedDateTimeToUtcIso } from '@/core';

const BOGOTA = 'America/Bogota';

function futureLocalDateLabel(daysAhead: number): string {
  const bogotaToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [year, month, day] = bogotaToday.split('-').map(Number);
  const target = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1, (day ?? 1) + daysAhead));
  return target.toISOString().slice(0, 10);
}

describe('Local Supabase integration: concurrent public appointment booking (T-018)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;

  const suffix = Date.now().toString().slice(-8);
  const phoneSuffix = suffix.slice(-7);
  const testSlug = `concurrencia-${suffix}`;
  const authEmail = `booking-int-${suffix}@test.local`;
  let authUserId: string | null = null;
  let businessId: number | null = null;
  let serviceUuid = '';
  let preExistingRateLimitKeys = new Set<string>();

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // Operations under test strictly use the public anon client, never service_role.
    anonClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: existingBuckets } = await adminClient
      .from('public_rate_limits')
      .select('bucket_key');
    preExistingRateLimitKeys = new Set(
      (existingBuckets ?? []).map((row) => row.bucket_key as string),
    );

    const createdUser = await adminClient.auth.admin.createUser({
      email: authEmail,
      email_confirm: true,
      password: `Test-${randomUUID()}`,
    });
    if (createdUser.error || !createdUser.data.user) {
      throw new Error(`Failed creating test auth user: ${createdUser.error?.message}`);
    }
    authUserId = createdUser.data.user.id;

    const { data: businessRow, error: businessError } = await adminClient
      .from('businesses')
      .insert({
        slug: testSlug,
        name: 'Estudio Concurrencia',
        vertical: 'demo_minimal',
        timezone: BOGOTA,
        is_onboarding_complete: true,
      })
      .select('id')
      .single();

    if (businessError || !businessRow) {
      throw new Error(`Failed creating test business: ${businessError?.message}`);
    }
    businessId = businessRow.id as number;

    const { data: professionalRow, error: professionalError } = await adminClient
      .from('professionals')
      .insert({
        business_id: businessId,
        user_id: authUserId,
        display_name: 'Especialista Principal',
        is_active: true,
      })
      .select('id')
      .single();

    if (professionalError || !professionalRow) {
      throw new Error(`Failed creating test professional: ${professionalError?.message}`);
    }
    const professionalId = professionalRow.id as number;

    const scheduleRows = Array.from({ length: 7 }, (_, dayOfWeek) => ({
      business_id: businessId,
      professional_id: professionalId,
      day_of_week: dayOfWeek,
      is_working: true,
      start_time: '09:00',
      end_time: '19:00',
      break_start: '13:00',
      break_end: '14:00',
    }));
    const { error: scheduleError } = await adminClient
      .from('working_hours')
      .insert(scheduleRows);
    if (scheduleError) {
      throw new Error(`Failed creating test schedule: ${scheduleError.message}`);
    }

    const { data: serviceRow, error: serviceError } = await adminClient
      .from('services')
      .insert({
        business_id: businessId,
        professional_id: professionalId,
        name: 'Sesión Integral',
        price_cop: 35000,
        duration_min: 30,
        is_active: true,
        sort_order: 0,
      })
      .select('uuid')
      .single();

    if (serviceError || !serviceRow) {
      throw new Error(`Failed creating test service: ${serviceError?.message}`);
    }
    serviceUuid = serviceRow.uuid as string;
  });

  afterAll(async () => {
    if (!adminClient) {
      return;
    }

    if (businessId !== null) {
      await adminClient.from('appointments').delete().eq('business_id', businessId);
      await adminClient.from('customers').delete().eq('business_id', businessId);
      await adminClient.from('businesses').delete().eq('id', businessId);
    }

    if (authUserId !== null) {
      await adminClient.auth.admin.deleteUser(authUserId);
    }

    const { data: currentBuckets } = await adminClient
      .from('public_rate_limits')
      .select('bucket_key');
    const createdKeys = (currentBuckets ?? [])
      .map((row) => row.bucket_key as string)
      .filter((key) => !preExistingRateLimitKeys.has(key));
    if (createdKeys.length > 0) {
      await adminClient.from('public_rate_limits').delete().in('bucket_key', createdKeys);
    }

    // Broad verification that zero test residues remain across all domain and rate-limit tables.
    const [
      remainingBiz,
      remainingPros,
      remainingServices,
      remainingHours,
      remainingTimeOff,
      remainingCustomers,
      remainingAppts,
      remainingEvents,
      remainingBuckets,
    ] = await Promise.all([
      adminClient.from('businesses').select('id').eq('slug', testSlug),
      businessId !== null
        ? adminClient.from('professionals').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('services').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('working_hours').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('time_off').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('customers').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('appointments').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      businessId !== null
        ? adminClient.from('usage_events').select('id').eq('business_id', businessId)
        : Promise.resolve({ data: [] }),
      createdKeys.length > 0
        ? adminClient.from('public_rate_limits').select('bucket_key').in('bucket_key', createdKeys)
        : Promise.resolve({ data: [] }),
    ]);

    expect(remainingBiz.data ?? []).toEqual([]);
    expect(remainingPros.data ?? []).toEqual([]);
    expect(remainingServices.data ?? []).toEqual([]);
    expect(remainingHours.data ?? []).toEqual([]);
    expect(remainingTimeOff.data ?? []).toEqual([]);
    expect(remainingCustomers.data ?? []).toEqual([]);
    expect(remainingAppts.data ?? []).toEqual([]);
    expect(remainingEvents.data ?? []).toEqual([]);
    expect(remainingBuckets.data ?? []).toEqual([]);
  });

  it('confirms exactly one booking and returns slot_taken for the loser when two concurrent requests race for the same slot', async () => {
    const contestedSlotIso = zonedDateTimeToUtcIso(futureLocalDateLabel(2), '10:00', BOGOTA);
    expect(contestedSlotIso).not.toBeNull();
    if (!contestedSlotIso) {
      return;
    }

    const preCheck = await getPublicBookingAvailability(
      { slug: testSlug, serviceUuids: [serviceUuid] },
      { supabase: anonClient },
    );
    expect(preCheck.ok).toBe(true);
    if (preCheck.ok) {
      expect(isSlotInAvailabilityWindow(preCheck.availability, contestedSlotIso)).toBe(true);
    }

    const phoneA = `+57310${phoneSuffix}`;
    const phoneB = `+57311${phoneSuffix}`;

    const [firstOutcome, secondOutcome] = await Promise.all([
      submitPublicBooking(
        testSlug,
        {
          serviceUuids: [serviceUuid],
          startsAt: contestedSlotIso,
          customerName: 'Cliente Concurrente A',
          phone: phoneA,
          dataPolicyAccepted: true,
          whatsappOptIn: true,
          website: '',
        },
        { supabase: anonClient, clientIp: '198.51.100.11' },
      ),
      submitPublicBooking(
        testSlug,
        {
          serviceUuids: [serviceUuid],
          startsAt: contestedSlotIso,
          customerName: 'Cliente Concurrente B',
          phone: phoneB,
          dataPolicyAccepted: true,
          whatsappOptIn: false,
          website: '',
        },
        { supabase: anonClient, clientIp: '198.51.100.12' },
      ),
    ]);

    const confirmed = [firstOutcome, secondOutcome].filter((outcome) => outcome.ok);
    const rejected = [firstOutcome, secondOutcome].filter((outcome) => !outcome.ok);

    expect(confirmed).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winner = confirmed[0];
    const loser = rejected[0];
    expect(winner?.ok).toBe(true);
    if (winner?.ok) {
      expect(winner.appointmentUuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(winner.accessToken).toMatch(/^[0-9a-f]{32,128}$/);
      expect(winner.totalPriceCop).toBe(35000);
      expect(winner.totalDurationMin).toBe(30);

      const tokenStatus = await anonClient.rpc('get_token_status', {
        p_access_token: winner.accessToken,
      });
      expect(tokenStatus.error).toBeNull();
      expect((tokenStatus.data as { uuid?: string } | null)?.uuid).toBe(
        winner.appointmentUuid,
      );
    }

    expect(loser).toEqual({ ok: false, code: 'slot_taken' });

    const postCheck = await getPublicBookingAvailability(
      { slug: testSlug, serviceUuids: [serviceUuid] },
      { supabase: anonClient },
    );
    expect(postCheck.ok).toBe(true);
    if (postCheck.ok) {
      expect(isSlotInAvailabilityWindow(postCheck.availability, contestedSlotIso)).toBe(false);
    }

    const { data: savedRows, error: queryError } = await adminClient
      .from('appointments')
      .select('uuid, status, starts_at')
      .eq('business_id', businessId!)
      .eq('starts_at', contestedSlotIso);

    expect(queryError).toBeNull();
    expect(savedRows).toHaveLength(1);
  });

  it('serializes concurrent bookings from the same phone at the 3-active-appointments boundary', async () => {
    const sharedPhone = `+57312${phoneSuffix}`;
    const slot1 = zonedDateTimeToUtcIso(futureLocalDateLabel(3), '09:00', BOGOTA)!;
    const slot2 = zonedDateTimeToUtcIso(futureLocalDateLabel(3), '10:00', BOGOTA)!;
    const slot3 = zonedDateTimeToUtcIso(futureLocalDateLabel(3), '11:00', BOGOTA)!;
    const slot4 = zonedDateTimeToUtcIso(futureLocalDateLabel(3), '12:00', BOGOTA)!;

    for (const startIso of [slot1, slot2]) {
      const seeded = await submitPublicBooking(
        testSlug,
        {
          serviceUuids: [serviceUuid],
          startsAt: startIso,
          customerName: 'Cliente Tope',
          phone: sharedPhone,
          dataPolicyAccepted: true,
        },
        { supabase: anonClient, clientIp: '198.51.100.21' },
      );
      expect(seeded.ok).toBe(true);
    }

    // With 2 active future appointments already stored, race two distinct free slots simultaneously.
    const [raceA, raceB] = await Promise.all([
      submitPublicBooking(
        testSlug,
        {
          serviceUuids: [serviceUuid],
          startsAt: slot3,
          customerName: 'Cliente Tope',
          phone: sharedPhone,
          dataPolicyAccepted: true,
        },
        { supabase: anonClient, clientIp: '198.51.100.22' },
      ),
      submitPublicBooking(
        testSlug,
        {
          serviceUuids: [serviceUuid],
          startsAt: slot4,
          customerName: 'Cliente Tope',
          phone: sharedPhone,
          dataPolicyAccepted: true,
        },
        { supabase: anonClient, clientIp: '198.51.100.23' },
      ),
    ]);

    const raceConfirmed = [raceA, raceB].filter((item) => item.ok);
    const raceRejected = [raceA, raceB].filter((item) => !item.ok);

    expect(raceConfirmed).toHaveLength(1);
    expect(raceRejected).toEqual([{ ok: false, code: 'customer_appointment_limit' }]);
  });
});
