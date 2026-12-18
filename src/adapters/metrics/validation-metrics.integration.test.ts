import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readLocalSupabaseStatus, type LocalSupabaseStatusJson } from '../supabase/local-supabase-status';

interface MetricsTenantFixture {
  readonly userId: string;
  readonly businessId: number;
  readonly businessUuid: string;
  readonly professionalId: number;
  readonly professionalUuid: string;
  readonly serviceUuid: string;
  readonly customerId: number;
  readonly client: SupabaseClient;
}

describe('Local Supabase integration: usage_events and 5 validation SQL views (T-032)', () => {
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let status: LocalSupabaseStatusJson;
  let tenantA: MetricsTenantFixture;
  let tenantB: MetricsTenantFixture;

  async function createMetricsTenant(suffix: string): Promise<MetricsTenantFixture> {
    const unique = `${suffix}-${Date.now()}`;
    const email = `metrics-${unique}@test.local`;
    const password = `Pass-${Date.now()}-Strong!`;

    const { data: createdUser, error: userErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (userErr || !createdUser.user) {
      throw new Error(`Failed creating test user: ${userErr?.message}`);
    }

    const { data: biz, error: bizErr } = await adminClient
      .from('businesses')
      .insert({
        slug: `metricas-${unique.toLowerCase()}`,
        name: `Estudio Métricas ${suffix}`,
        timezone: 'America/Bogota',
        is_onboarding_complete: true,
      })
      .select('id, uuid')
      .single<{ id: number; uuid: string }>();
    if (bizErr || !biz) {
      throw new Error(`Failed creating business: ${bizErr?.message}`);
    }

    const { data: prof, error: profErr } = await adminClient
      .from('professionals')
      .insert({
        business_id: biz.id,
        user_id: createdUser.user.id,
        display_name: `Especialista ${suffix}`,
      })
      .select('id, uuid')
      .single<{ id: number; uuid: string }>();
    if (profErr || !prof) {
      throw new Error(`Failed creating professional: ${profErr?.message}`);
    }

    const workingHoursRows = Array.from({ length: 7 }, (_, day) => ({
      business_id: biz.id,
      professional_id: prof.id,
      day_of_week: day,
      is_working: true,
      start_time: '00:00',
      end_time: '23:59',
    }));
    const { error: whErr } = await adminClient.from('working_hours').insert(workingHoursRows);
    if (whErr) {
      throw new Error(`Failed creating working hours: ${whErr.message}`);
    }

    const { data: service, error: svcErr } = await adminClient
      .from('services')
      .insert({
        business_id: biz.id,
        professional_id: prof.id,
        name: `Servicio ${suffix}`,
        price_cop: 30000,
        duration_min: 30,
        is_active: true,
        sort_order: 0,
      })
      .select('uuid')
      .single<{ uuid: string }>();
    if (svcErr || !service) {
      throw new Error(`Failed creating service: ${svcErr?.message}`);
    }

    const { data: customer, error: custErr } = await adminClient
      .from('customers')
      .insert({
        business_id: biz.id,
        full_name: `Cliente ${suffix}`,
        phone_e164: suffix === 'a' ? '+573005550901' : '+573005550902',
        data_policy_accepted_at: new Date().toISOString(),
      })
      .select('id')
      .single<{ id: number }>();
    if (custErr || !customer) {
      throw new Error(`Failed creating customer: ${custErr?.message}`);
    }

    const client = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
    if (signInErr) {
      throw new Error(`Failed signing in tenant: ${signInErr.message}`);
    }

    return {
      userId: createdUser.user.id,
      businessId: biz.id,
      businessUuid: biz.uuid,
      professionalId: prof.id,
      professionalUuid: prof.uuid,
      serviceUuid: service.uuid,
      customerId: customer.id,
      client,
    };
  }

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anonClient = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    tenantA = await createMetricsTenant('a');
    tenantB = await createMetricsTenant('b');
  });

  afterAll(async () => {
    // Sessions go first so receipt/payment immutability triggers allow the
    // cascade; then the remaining tenant rows and finally the business/user.
    const tenantTables = [
      'sessions',
      'message_log',
      'usage_events',
      'appointments',
      'queue_entries',
      'customers',
      'services',
      'working_hours',
      'time_off',
      'payment_methods',
    ] as const;
    for (const tenant of [tenantA, tenantB]) {
      if (!tenant) continue;
      for (const table of tenantTables) {
        const { error } = await adminClient
          .from(table)
          .delete()
          .eq('business_id', tenant.businessId);
        expect(error).toBeNull();
      }
      const { error: professionalError } = await adminClient
        .from('professionals')
        .delete()
        .eq('business_id', tenant.businessId);
      expect(professionalError).toBeNull();
      const { error: businessError } = await adminClient
        .from('businesses')
        .delete()
        .eq('id', tenant.businessId);
      expect(businessError).toBeNull();
      const { error: userError } = await adminClient.auth.admin.deleteUser(tenant.userId);
      expect(userError).toBeNull();
    }
  });

  it('computes all 5 validation views accurately, instruments qr origin, and isolates tenants under RLS', async () => {
    // 1. Anon cannot query any of the 5 validation views.
    for (const viewName of [
      'v_weekly_active_professionals',
      'v_weekly_completed_sessions',
      'v_self_service_ratio',
      'v_no_show_rate',
      'v_retention_week_4',
    ]) {
      const { error } = await anonClient.from(viewName).select('*').limit(1);
      expect(error).not.toBeNull();
    }

    // 2. QR public queue join instruments origin='qr' into queue_entries and usage_events.
    const qrJoinRes = await anonClient.rpc('create_public_queue_entry', {
      p_slug: (
        await adminClient
          .from('businesses')
          .select('slug')
          .eq('id', tenantA.businessId)
          .single<{ slug: string }>()
      ).data!.slug,
      p_service_uuid: tenantA.serviceUuid,
      p_customer_name: 'Visitante QR',
      p_phone_e164: '+573005550911',
      p_data_policy_accepted: true,
      p_whatsapp_opt_in: false,
      p_client_ip_hash: null,
      p_origin: 'qr',
    });
    expect(qrJoinRes.error).toBeNull();
    expect(qrJoinRes.data).toMatchObject({ ok: true, position: 1 });

    // Mark that QR entry as completado so it counts in called_queue_entries_count.
    await adminClient
      .from('queue_entries')
      .update({ status: 'completado' })
      .eq('business_id', tenantA.businessId)
      .eq('origin', 'qr');

    // 3. Seed completed sessions in Week 0 and Week 4 (+30 days) for Tenant A, and Week 0 only for Tenant B.
    const { error: sessionsErr } = await adminClient.from('sessions').insert([
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        started_at: '2026-10-05T14:30:00.000Z',
        ended_at: '2026-10-05T15:00:00.000Z',
        target_duration_min: 45,
        duration_sec: 1800,
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        started_at: '2026-10-06T14:30:00.000Z',
        ended_at: '2026-10-06T15:20:00.000Z',
        target_duration_min: 45,
        duration_sec: 3000,
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        started_at: '2026-11-04T14:30:00.000Z',
        ended_at: '2026-11-04T15:10:00.000Z',
        target_duration_min: 45,
        duration_sec: 2400,
      },
      {
        business_id: tenantB.businessId,
        professional_id: tenantB.professionalId,
        customer_id: tenantB.customerId,
        started_at: '2026-10-05T14:30:00.000Z',
        ended_at: '2026-10-05T15:00:00.000Z',
        target_duration_min: 45,
        duration_sec: 1800,
      },
    ]);
    expect(sessionsErr).toBeNull();

    // 4. Seed appointments & queue entries for no-show rate on Tenant A:
    //    appointments: 1 completada + 1 no_asistio + 1 cancelada (ignored)
    //    queue: 1 completado (above) + 1 ausente => 2 no-shows / 4 eligible = 50.00%
    const { error: apptErr } = await adminClient.from('appointments').insert([
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        starts_at: '2026-10-05T13:00:00.000Z',
        ends_at: '2026-10-05T13:30:00.000Z',
        total_price_cop: 30000,
        total_duration_min: 30,
        status: 'completada',
        origin: 'public_web',
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        starts_at: '2026-10-06T13:00:00.000Z',
        ends_at: '2026-10-06T13:30:00.000Z',
        total_price_cop: 30000,
        total_duration_min: 30,
        status: 'no_asistio',
        origin: 'manual',
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        customer_id: tenantA.customerId,
        starts_at: '2026-10-07T13:00:00.000Z',
        ends_at: '2026-10-07T13:30:00.000Z',
        total_price_cop: 30000,
        total_duration_min: 30,
        status: 'cancelada',
        origin: 'public_web',
      },
    ]);
    expect(apptErr).toBeNull();

    const { error: queueErr } = await adminClient.from('queue_entries').insert({
      business_id: tenantA.businessId,
      professional_id: tenantA.professionalId,
      customer_id: tenantA.customerId,
      queue_date: '2026-10-05',
      position: 1,
      status: 'ausente',
      origin: 'manual',
    });
    expect(queueErr).toBeNull();

    // 5. Seed turn-creation usage_events so Tenant A has:
    //    1 queue_joined (qr) + 2 booking_created (public_web) + 1 queue_joined (manual) = 3 self-service / 4 = 75.00%
    const { error: eventsErr } = await adminClient.from('usage_events').insert([
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        event_type: 'booking_created',
        origin: 'public_web',
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        event_type: 'booking_created',
        origin: 'public_web',
      },
      {
        business_id: tenantA.businessId,
        professional_id: tenantA.professionalId,
        event_type: 'queue_joined',
        origin: 'manual',
      },
    ]);
    expect(eventsErr).toBeNull();

    // 6. Query all 5 views as Tenant A (verifying RLS isolation + exact numbers).
    const [activeProsRes, weeklySessionsRes, selfServiceRes, noShowRes, retentionRes] =
      await Promise.all([
        tenantA.client.from('v_weekly_active_professionals').select('*'),
        tenantA.client.from('v_weekly_completed_sessions').select('*'),
        tenantA.client.from('v_self_service_ratio').select('*'),
        tenantA.client.from('v_no_show_rate').select('*'),
        tenantA.client.from('v_retention_week_4').select('*'),
      ]);

    expect(activeProsRes.error).toBeNull();
    expect(activeProsRes.data).toHaveLength(2);
    expect(
      activeProsRes.data?.every((row) => row.business_id === tenantA.businessId),
    ).toBe(true);

    expect(weeklySessionsRes.error).toBeNull();
    expect(weeklySessionsRes.data).toHaveLength(2);
    const week0Row = weeklySessionsRes.data?.find((row) => row.week_start === '2026-10-05');
    expect(week0Row).toMatchObject({
      business_id: tenantA.businessId,
      completed_sessions_count: 2,
      unique_customers_count: 1,
      total_duration_sec: 4800,
    });

    expect(selfServiceRes.error).toBeNull();
    expect(selfServiceRes.data).toEqual([
      {
        business_id: tenantA.businessId,
        business_uuid: tenantA.businessUuid,
        self_service_count: 3,
        manual_count: 1,
        total_turns_created: 4,
        self_service_pct: 75,
      },
    ]);

    expect(noShowRes.error).toBeNull();
    expect(noShowRes.data).toEqual([
      {
        business_id: tenantA.businessId,
        business_uuid: tenantA.businessUuid,
        no_show_appointments_count: 1,
        scheduled_appointments_count: 2,
        absent_queue_entries_count: 1,
        called_queue_entries_count: 2,
        no_show_total_count: 2,
        eligible_turns_count: 4,
        no_show_rate_pct: 50,
      },
    ]);

    expect(retentionRes.error).toBeNull();
    expect(retentionRes.data).toHaveLength(1);
    expect(retentionRes.data?.[0]).toMatchObject({
      business_id: tenantA.businessId,
      professional_id: tenantA.professionalId,
      week_4_completed_sessions_count: 1,
      retained_week_4: true,
    });

    // 7. Verify cross-cohort admin view sees Tenant B as non-retained in week 4.
    const { data: adminRetention, error: adminRetErr } = await adminClient
      .from('v_retention_week_4')
      .select('business_id, retained_week_4')
      .in('business_id', [tenantA.businessId, tenantB.businessId]);
    expect(adminRetErr).toBeNull();
    expect(adminRetention).toEqual(
      expect.arrayContaining([
        { business_id: tenantA.businessId, retained_week_4: true },
        { business_id: tenantB.businessId, retained_week_4: false },
      ]),
    );
  });
});
