import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FakeClock } from '@/adapters/clock/fake-clock';
import {
  notifyFirstWaitingSlotAvailable,
  notifyQueueTurnNear,
  sendBookingConfirmationForAppointment,
} from '@/adapters/messaging/notification-triggers';
import {
  readLocalSupabaseStatus,
  type LocalSupabaseStatusJson,
} from '@/adapters/supabase/local-supabase-status';
import { WhatsAppCloudMessageProvider } from '@/adapters/messaging/whatsapp-cloud-message-provider';
import { processWhatsAppWebhook } from '@/adapters/messaging/whatsapp-webhook';

const BOGOTA = 'America/Bogota';
const NOW = '2026-12-17T15:00:00.000Z';

describe('Local Supabase integration: WhatsApp Cloud provider, webhook and triggers (T-037)', () => {
  let status: LocalSupabaseStatusJson;
  let adminClient: SupabaseClient;
  const createdUserIds: string[] = [];
  const createdBusinessIds: number[] = [];

  beforeAll(async () => {
    status = readLocalSupabaseStatus();
    adminClient = createClient(status.API_URL, status.SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  });

  afterAll(async () => {
    for (const businessId of createdBusinessIds) {
      await adminClient.from('queue_entries').delete().eq('business_id', businessId);
      await adminClient.from('message_log').delete().eq('business_id', businessId);
      await adminClient.from('appointments').delete().eq('business_id', businessId);
      await adminClient.from('customers').delete().eq('business_id', businessId);
      await adminClient.from('services').delete().eq('business_id', businessId);
      await adminClient.from('professionals').delete().eq('business_id', businessId);
      await adminClient.from('businesses').delete().eq('id', businessId);
    }
    for (const userId of createdUserIds) {
      await adminClient.auth.admin.deleteUser(userId);
    }
  });

  it('sends all automatic triggers, persists wamid and reconciles webhook BAJA/failed statuses', async () => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    const email = `whatsapp-${suffix}@test.local`;
    const password = `Pass-${suffix}-Strong!`;
    const phoneSeed = String(Date.now()).slice(-7) + String(Math.floor(Math.random() * 100)).padStart(2, '0');
    const bookingPhone = `+573${phoneSeed}1`;
    const nearPhone = `+573${phoneSeed}2`;
    const farPhone = `+573${phoneSeed}3`;
    const currentQueuePhone = `+573${phoneSeed}4`;

    const createdUser = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (createdUser.error || !createdUser.data.user) {
      throw new Error(`Failed creating auth user: ${createdUser.error?.message}`);
    }
    createdUserIds.push(createdUser.data.user.id);

    const { data: business, error: businessError } = await adminClient
      .from('businesses')
      .insert({
        slug: `whatsapp-${suffix}`.toLowerCase(),
        name: 'Estudio WhatsApp',
        vertical: 'demo_minimal',
        timezone: BOGOTA,
        address: 'Calle 20 # 8-30, Bogotá',
        is_onboarding_complete: true,
      })
      .select('id')
      .single<{ id: number }>();
    if (businessError || !business) {
      throw new Error(`Failed creating business: ${businessError?.message}`);
    }
    createdBusinessIds.push(business.id);

    const { data: professional, error: professionalError } = await adminClient
      .from('professionals')
      .insert({
        business_id: business.id,
        user_id: createdUser.data.user.id,
        display_name: 'Profesional WhatsApp',
      })
      .select('id')
      .single<{ id: number }>();
    if (professionalError || !professional) {
      throw new Error(`Failed creating professional: ${professionalError?.message}`);
    }

    const { data: service, error: serviceError } = await adminClient
      .from('services')
      .insert({
        business_id: business.id,
        professional_id: professional.id,
        name: 'Corte de prueba',
        price_cop: 35000,
        duration_min: 30,
        is_active: true,
        sort_order: 0,
      })
      .select('id')
      .single<{ id: number }>();
    if (serviceError || !service) {
      throw new Error(`Failed creating service: ${serviceError?.message}`);
    }

    async function createCustomer(fullName: string, phone: string) {
      const { data, error } = await adminClient
        .from('customers')
        .insert({
          business_id: business!.id,
          full_name: fullName,
          phone_e164: phone,
          whatsapp_opt_in: true,
          whatsapp_opt_in_at: NOW,
          data_policy_accepted_at: NOW,
        })
        .select('id')
        .single<{ id: number }>();
      if (error || !data) {
        throw new Error(`Failed creating customer ${phone}: ${error?.message}`);
      }
      return data.id;
    }

    const bookingCustomerId = await createCustomer('Cliente Reserva', bookingPhone);
    const nearCustomerId = await createCustomer('Cliente Cerca', nearPhone);
    const farCustomerId = await createCustomer('Cliente Lejos', farPhone);
    const firstWaitingId = await createCustomer('Cliente Primero', currentQueuePhone);

    const { data: appointment, error: appointmentError } = await adminClient
      .from('appointments')
      .insert({
        business_id: business.id,
        professional_id: professional.id,
        customer_id: bookingCustomerId,
        starts_at: '2026-12-17T16:00:00.000Z',
        ends_at: '2026-12-17T16:30:00.000Z',
        total_price_cop: 35000,
        total_duration_min: 30,
        status: 'programada',
        origin: 'public_web',
      })
      .select('id, uuid, access_token')
      .single<{ id: number; uuid: string; access_token: string }>();
    if (appointmentError || !appointment) {
      throw new Error(`Failed creating appointment: ${appointmentError?.message}`);
    }
    const { error: appointmentServiceError } = await adminClient
      .from('appointment_services')
      .insert({
        appointment_id: appointment.id,
        service_id: service.id,
        service_name_snapshot: 'Corte de prueba',
        price_cop_snapshot: 35000,
        duration_min_snapshot: 30,
      });
    expect(appointmentServiceError).toBeNull();

    const queueRows = await adminClient
      .from('queue_entries')
      .insert([
        {
          business_id: business.id,
          professional_id: professional.id,
          customer_id: firstWaitingId,
          queue_date: '2026-12-17',
          position: 1,
          status: 'esperando',
          origin: 'manual',
        },
        {
          business_id: business.id,
          professional_id: professional.id,
          customer_id: nearCustomerId,
          queue_date: '2026-12-17',
          position: 2,
          status: 'esperando',
          origin: 'manual',
        },
        {
          business_id: business.id,
          professional_id: professional.id,
          customer_id: farCustomerId,
          queue_date: '2026-12-17',
          position: 3,
          status: 'esperando',
          origin: 'manual',
        },
      ])
      .select('id, customer_id');
    expect(queueRows.error).toBeNull();
    expect(queueRows.data).toHaveLength(3);
    const firstEntry = queueRows.data?.find((row) => row.customer_id === firstWaitingId);
    const nearEntry = queueRows.data?.find((row) => row.customer_id === nearCustomerId);
    if (!firstEntry || !nearEntry) {
      throw new Error('Queue fixture missing entries');
    }

    const client = createClient(status.API_URL, status.ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    if (signInError) {
      throw new Error(`Failed signing in tenant: ${signInError.message}`);
    }

    const clock = new FakeClock(NOW);

    // 1. booking_confirmation inmediato al crear cita (una sola vez por cita).
    const bookingFirst = await sendBookingConfirmationForAppointment(
      client,
      clock,
      appointment.uuid,
    );
    expect(bookingFirst).toMatchObject({
      provider: 'simulator',
      status: 'simulated',
      deduplicated: false,
    });
    const bookingRetry = await sendBookingConfirmationForAppointment(
      client,
      clock,
      appointment.uuid,
    );
    expect(bookingRetry).toMatchObject({ status: 'simulated', deduplicated: true });

    // 2. queue_turn_near solo para posiciones <= 2.
    const nearResults = await notifyQueueTurnNear(client, clock, {
      businessId: business.id,
      professionalId: professional.id,
      timeZone: BOGOTA,
    });
    expect(nearResults.map((result) => result.deduplicated)).toEqual([false, false]);

    // 3. slot_available al primer turno en espera.
    const slotResult = await notifyFirstWaitingSlotAvailable(client, clock, {
      businessId: business.id,
      professionalId: professional.id,
      timeZone: BOGOTA,
      slotTimeLabel: '10:30',
    });
    expect(slotResult).toMatchObject({ status: 'simulated', deduplicated: false });

    const { data: triggeredRows, error: triggeredRowsError } = await client
      .from('message_log')
      .select('template_key, status, dedupe_key, rendered_body')
      .eq('business_id', business.id)
      .order('id', { ascending: true });
    expect(triggeredRowsError).toBeNull();
    expect(triggeredRows).toHaveLength(4);
    expect(triggeredRows?.map((row) => row.template_key)).toEqual([
      'booking_confirmation',
      'queue_turn_near',
      'queue_turn_near',
      'slot_available',
    ]);
    expect(triggeredRows?.map((row) => row.dedupe_key)).toEqual([
      `booking_confirmation:${appointment.id}`,
      `turn_near:${firstEntry.id}`,
      `turn_near:${nearEntry.id}`,
      expect.stringMatching(new RegExp(`^slot_offer:${firstEntry.id}:\\d{12}$`)),
    ]);
    expect(triggeredRows?.[0]?.rendered_body).toContain('Corte de prueba');
    expect(triggeredRows?.[0]?.rendered_body).toContain('/t/');
    expect(triggeredRows?.[3]?.rendered_body).toContain('10:30');

    // 4. Proveedor real con fetch simulado + webhook de Meta (admin sin sesión).
    const wamid = `wamid.INTEGRATION-${suffix}`;
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ messages: [{ id: wamid }] }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;
    const provider = new WhatsAppCloudMessageProvider({
      clock,
      supabase: adminClient,
      accessToken: 'integration-token',
      phoneNumberId: '999000111',
      fetchImpl,
    });
    const cloudResult = await provider.send({
      businessId: business.id,
      customerId: nearCustomerId,
      recipientPhoneE164: nearPhone,
      templateKey: 'queue_turn_near',
      renderedBody: 'Hola Cliente Cerca, ya casi pasas. Responde BAJA para no recibir más mensajes.',
      templateParameters: [
        'Cliente Cerca',
        'Estudio de prueba',
        '2',
        `https://onzitas.vercel.app/t/0123456789abcdef0123456789abcdef`,
      ],
      dedupeKey: `turn_near:${nearEntry.id}:integration-cloud`,
      billingMonth: '2026-12',
    });
    expect(cloudResult).toEqual({
      provider: 'whatsapp_cloud',
      status: 'sent',
      sentAt: new Date(NOW),
      deduplicated: false,
      externalMessageId: wamid,
    });

    const summary = await processWhatsAppWebhook(
      adminClient,
      {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from: nearPhone.replace('+', ''),
                      type: 'text',
                      text: { body: 'BAJA' },
                    },
                  ],
                  statuses: [
                    {
                      id: wamid,
                      status: 'failed',
                      errors: [{ code: 131026, message: 'Message undeliverable' }],
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      clock.now(),
    );
    expect(summary).toEqual({ optOuts: 1, failedStatuses: 1 });

    const { data: failedRow, error: failedRowError } = await adminClient
      .from('message_log')
      .select('status, error_message, external_message_id')
      .eq('external_message_id', wamid)
      .single<{ status: string; error_message: string | null; external_message_id: string }>();
    expect(failedRowError).toBeNull();
    expect(failedRow).toMatchObject({
      status: 'failed',
      external_message_id: wamid,
    });
    expect(failedRow?.error_message).toContain('131026');

    const { data: optedOutCustomer, error: optedOutError } = await adminClient
      .from('customers')
      .select('whatsapp_opt_in, whatsapp_opted_out_at')
      .eq('id', nearCustomerId)
      .single<{ whatsapp_opt_in: boolean; whatsapp_opted_out_at: string | null }>();
    expect(optedOutError).toBeNull();
    expect(optedOutCustomer?.whatsapp_opt_in).toBe(false);
    expect(optedOutCustomer?.whatsapp_opted_out_at).not.toBeNull();
  });
});
