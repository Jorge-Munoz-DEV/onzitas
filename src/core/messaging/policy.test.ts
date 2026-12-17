import { describe, expect, it } from 'vitest';
import {
  applyOptOutTransition,
  buildReactivationDedupeKey,
  buildReminderDedupeKey,
  buildSlotOfferDedupeKey,
  buildTurnNearDedupeKey,
  evaluateMessagePolicy,
  formatCopLabel,
  formatMessageDateTimeLabel,
  getBillingMonth,
  getReactivationCycle,
  getZonedDateTimeParts,
  hasOptOutInstruction,
  hasWhatsappConsent,
  isAppointmentReminderDue,
  isAutomatedMessageTemplate,
  isReactivationEligible,
  isReactivationWindowOpen,
  isWhatsappOptOutCommand,
  isWithinMessagingWindow,
  WHATSAPP_OPT_OUT_INSTRUCTION,
} from './policy';

const BOGOTA = 'America/Bogota';
const CONSENTED = { whatsappOptIn: true, whatsappOptedOutAt: null } as const;

describe('messaging policy: consent, limit and quiet hours', () => {
  it('allows a consented customer under the monthly limit inside the window', () => {
    const now = new Date('2026-12-17T15:00:00.000Z'); // 10:00 Bogotá
    expect(
      evaluateMessagePolicy({
        templateKey: 'appointment_reminder',
        now,
        timeZone: BOGOTA,
        customer: CONSENTED,
        monthlySentCount: 10,
        monthlyLimit: 250,
      }),
    ).toEqual({ allowed: true });
  });

  it('blocks without consent or after opt-out before checking limit or hours', () => {
    const quietNow = new Date('2026-12-18T03:00:00.000Z'); // 22:00 Bogotá
    expect(
      evaluateMessagePolicy({
        templateKey: 'appointment_reminder',
        now: quietNow,
        customer: { whatsappOptIn: false, whatsappOptedOutAt: null },
        monthlySentCount: 999,
        monthlyLimit: 1,
      }),
    ).toMatchObject({ allowed: false, status: 'blocked_opt_out' });

    expect(
      evaluateMessagePolicy({
        templateKey: 'appointment_reminder',
        now: quietNow,
        customer: { whatsappOptIn: true, whatsappOptedOutAt: '2026-12-17T12:00:00.000Z' },
        monthlySentCount: 999,
        monthlyLimit: 1,
      }),
    ).toMatchObject({ allowed: false, status: 'blocked_opt_out' });
  });

  it('blocks at the monthly limit (>= limit) and when the limit is zero', () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    expect(
      evaluateMessagePolicy({
        templateKey: 'receipt_summary',
        now,
        customer: CONSENTED,
        monthlySentCount: 250,
        monthlyLimit: 250,
      }),
    ).toMatchObject({ allowed: false, status: 'blocked_limit' });

    expect(
      evaluateMessagePolicy({
        templateKey: 'receipt_summary',
        now,
        customer: CONSENTED,
        monthlySentCount: 1,
        monthlyLimit: 0,
      }),
    ).toMatchObject({ allowed: false, status: 'blocked_limit' });

    expect(
      evaluateMessagePolicy({
        templateKey: 'receipt_summary',
        now,
        customer: CONSENTED,
        monthlySentCount: 249,
        monthlyLimit: 250,
      }).allowed,
    ).toBe(true);
  });

  it('blocks automated templates outside 07:00–21:00 Bogotá but allows immediate ones', () => {
    // 20:59 Bogotá -> allowed; 21:00 Bogotá -> blocked; 06:59 -> blocked; 07:00 -> allowed.
    const beforeClose = new Date('2026-12-18T01:59:00.000Z');
    const atClose = new Date('2026-12-18T02:00:00.000Z');
    const beforeOpen = new Date('2026-12-17T11:59:00.000Z');
    const atOpen = new Date('2026-12-17T12:00:00.000Z');

    for (const templateKey of [
      'appointment_reminder',
      'queue_turn_near',
      'slot_available',
      'reactivation',
    ] as const) {
      expect(isAutomatedMessageTemplate(templateKey)).toBe(true);
      for (const blockedAt of [atClose, beforeOpen]) {
        expect(
          evaluateMessagePolicy({
            templateKey,
            now: blockedAt,
            timeZone: BOGOTA,
            customer: CONSENTED,
            monthlySentCount: 0,
            monthlyLimit: 10,
          }),
        ).toMatchObject({ allowed: false, status: 'blocked_quiet_hours' });
      }
      for (const allowedAt of [beforeClose, atOpen]) {
        expect(
          evaluateMessagePolicy({
            templateKey,
            now: allowedAt,
            timeZone: BOGOTA,
            customer: CONSENTED,
            monthlySentCount: 0,
            monthlyLimit: 10,
          }).allowed,
        ).toBe(true);
      }
    }

    expect(isAutomatedMessageTemplate('booking_confirmation')).toBe(false);
    expect(isAutomatedMessageTemplate('receipt_summary')).toBe(false);
    for (const templateKey of ['booking_confirmation', 'receipt_summary'] as const) {
      expect(
        evaluateMessagePolicy({
          templateKey,
          now: atClose,
          timeZone: BOGOTA,
          customer: CONSENTED,
          monthlySentCount: 0,
          monthlyLimit: 10,
        }).allowed,
      ).toBe(true);
    }
  });

  it('computes Bogotá billing month across the UTC month boundary', () => {
    // 2026-01-01T03:00Z is still 2025-12-31 22:00 in Bogotá.
    expect(getBillingMonth(new Date('2026-01-01T03:00:00.000Z'), BOGOTA)).toBe('2025-12');
    expect(getBillingMonth(new Date('2026-01-01T05:00:00.000Z'), BOGOTA)).toBe('2026-01');
    expect(getBillingMonth(new Date('2026-12-17T15:00:00.000Z'), BOGOTA)).toBe('2026-12');
  });

  it('parses local parts robustly at midnight', () => {
    const parts = getZonedDateTimeParts(new Date('2026-12-17T05:00:00.000Z'), BOGOTA);
    expect(parts).toMatchObject({ year: 2026, month: 12, day: 17, hour: 0, minute: 0 });
  });

  it('flags the allowed messaging window boundaries', () => {
    expect(isWithinMessagingWindow(new Date('2026-12-17T11:59:59.000Z'), BOGOTA)).toBe(false);
    expect(isWithinMessagingWindow(new Date('2026-12-17T12:00:00.000Z'), BOGOTA)).toBe(true);
    expect(isWithinMessagingWindow(new Date('2026-12-18T01:59:59.000Z'), BOGOTA)).toBe(true);
    expect(isWithinMessagingWindow(new Date('2026-12-18T02:00:00.000Z'), BOGOTA)).toBe(false);
  });
});

describe('messaging policy: BAJA opt-out processing', () => {
  it('recognizes BAJA commands case-insensitively with optional trailing punctuation', () => {
    expect(isWhatsappOptOutCommand('BAJA')).toBe(true);
    expect(isWhatsappOptOutCommand('  baja  ')).toBe(true);
    expect(isWhatsappOptOutCommand('BAJA.')).toBe(true);
    expect(isWhatsappOptOutCommand('Baja!')).toBe(true);
    expect(isWhatsappOptOutCommand('quiero darme de baja')).toBe(false);
    expect(isWhatsappOptOutCommand('BAJA mañana')).toBe(false);
    expect(isWhatsappOptOutCommand('')).toBe(false);
  });

  it('applies the opt-out transition setting opt_in=false and opted_out_at=now', () => {
    const now = new Date('2026-12-17T15:00:00.000Z');
    const transition = applyOptOutTransition(now);
    expect(transition).toEqual({
      whatsappOptIn: false,
      whatsappOptedOutAt: '2026-12-17T15:00:00.000Z',
    });
    expect(hasWhatsappConsent(transition)).toBe(false);
    expect(hasWhatsappConsent(CONSENTED)).toBe(true);
    expect(
      hasWhatsappConsent({ whatsappOptIn: true, whatsappOptedOutAt: '2026-12-01T00:00:00.000Z' }),
    ).toBe(false);
  });

  it('checks the mandatory BAJA footer on rendered bodies', () => {
    expect(hasOptOutInstruction(`Hola. ${WHATSAPP_OPT_OUT_INSTRUCTION}`)).toBe(true);
    expect(hasOptOutInstruction('Hola sin pie de baja')).toBe(false);
  });
});

describe('messaging policy: dedupe keys and cron windows', () => {
  it('builds the canonical dedupe keys from SPEC §11', () => {
    expect(buildReminderDedupeKey(42)).toBe('reminder_2h:42');
    expect(buildTurnNearDedupeKey(7)).toBe('turn_near:7');
    const now = new Date('2026-12-17T20:35:00.000Z'); // 15:35 Bogotá
    expect(buildSlotOfferDedupeKey(7, now, BOGOTA)).toBe('slot_offer:7:202612171535');
    const key = buildReactivationDedupeKey(9, now);
    expect(key).toBe(`reactivation:9:${getReactivationCycle(now)}`);
    expect(buildReactivationDedupeKey(9, new Date(now.getTime() + 5 * 86_400_000))).toBe(key);
    expect(
      getReactivationCycle(new Date(now.getTime() + 14 * 86_400_000)),
    ).toBe(getReactivationCycle(now) + 1);
  });

  it('marks reminders due only in the 115–125 minute window', () => {
    const now = new Date('2026-12-17T15:00:00.000Z'); // 10:00 Bogotá
    expect(
      isAppointmentReminderDue(new Date(now.getTime() + 114 * 60_000), now, BOGOTA),
    ).toBe(false);
    expect(
      isAppointmentReminderDue(new Date(now.getTime() + 115 * 60_000), now, BOGOTA),
    ).toBe(true);
    expect(
      isAppointmentReminderDue(new Date(now.getTime() + 120 * 60_000), now, BOGOTA),
    ).toBe(true);
    expect(
      isAppointmentReminderDue(new Date(now.getTime() + 125 * 60_000), now, BOGOTA),
    ).toBe(true);
    expect(
      isAppointmentReminderDue(new Date(now.getTime() + 126 * 60_000), now, BOGOTA),
    ).toBe(false);
    expect(isAppointmentReminderDue(now, now, BOGOTA)).toBe(false);
  });

  it('marks early reminders due at 07:05 local for same-day appointments before 09:00', () => {
    const at0705 = new Date('2026-12-17T12:05:00.000Z'); // 07:05 Bogotá
    const appt0830 = new Date('2026-12-17T13:30:00.000Z'); // 08:30 Bogotá
    const appt0915 = new Date('2026-12-17T14:15:00.000Z'); // 09:15 Bogotá
    const apptNextDay = new Date('2026-12-18T13:00:00.000Z'); // next day 08:00
    expect(isAppointmentReminderDue(appt0830, at0705, BOGOTA)).toBe(true);
    expect(isAppointmentReminderDue(appt0915, at0705, BOGOTA)).toBe(false);
    expect(isAppointmentReminderDue(apptNextDay, at0705, BOGOTA)).toBe(false);

    const at0700 = new Date('2026-12-17T12:00:00.000Z');
    expect(isAppointmentReminderDue(appt0830, at0700, BOGOTA)).toBe(false);
  });

  it('opens the reactivation window only between 10:00 and 11:00 local', () => {
    expect(isReactivationWindowOpen(new Date('2026-12-17T14:59:00.000Z'), BOGOTA)).toBe(false);
    expect(isReactivationWindowOpen(new Date('2026-12-17T15:00:00.000Z'), BOGOTA)).toBe(true);
    expect(isReactivationWindowOpen(new Date('2026-12-17T15:59:00.000Z'), BOGOTA)).toBe(true);
    expect(isReactivationWindowOpen(new Date('2026-12-17T16:00:00.000Z'), BOGOTA)).toBe(false);
  });

  it('requires 14 days inactive, no future appointment and 2 real slots for reactivation', () => {
    const now = new Date('2026-12-17T15:30:00.000Z');
    const base = {
      now,
      hasActiveFutureAppointment: false,
      availableSlotCount: 2,
    };
    expect(
      isReactivationEligible({
        ...base,
        lastCompletedSessionAt: new Date(now.getTime() - 14 * 86_400_000).toISOString(),
      }),
    ).toBe(true);
    expect(
      isReactivationEligible({
        ...base,
        lastCompletedSessionAt: new Date(now.getTime() - 14 * 86_400_000 + 60_000).toISOString(),
      }),
    ).toBe(false);
    expect(
      isReactivationEligible({
        ...base,
        lastCompletedSessionAt: new Date(now.getTime() - 20 * 86_400_000).toISOString(),
        hasActiveFutureAppointment: true,
      }),
    ).toBe(false);
    expect(
      isReactivationEligible({
        ...base,
        lastCompletedSessionAt: new Date(now.getTime() - 20 * 86_400_000).toISOString(),
        availableSlotCount: 1,
      }),
    ).toBe(false);
    expect(
      isReactivationEligible({
        ...base,
        lastCompletedSessionAt: null,
      }),
    ).toBe(false);
  });

  it('formats COP and Bogotá date-time labels for templates', () => {
    expect(formatCopLabel(35000)).toBe('$ 35.000');
    expect(formatMessageDateTimeLabel('2026-12-17T20:30:00.000Z', BOGOTA)).toBe(
      'jue, 17 de dic · 15:30',
    );
  });
});
