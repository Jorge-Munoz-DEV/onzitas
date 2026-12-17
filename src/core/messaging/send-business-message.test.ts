import { describe, expect, it, vi } from 'vitest';
import {
  sendBusinessMessage,
  type BlockedMessageLogEntry,
  type SendBusinessMessageCommand,
} from './send-business-message';
import type { MessageProvider, SendMessageInput, SendMessageResult } from '../ports/message-provider';
import { WHATSAPP_OPT_OUT_INSTRUCTION } from './policy';

const BODY = `Hola Camila, tu cita es hoy. ${WHATSAPP_OPT_OUT_INSTRUCTION}`;

function baseCommand(overrides: Partial<SendBusinessMessageCommand> = {}): SendBusinessMessageCommand {
  return {
    businessId: 10,
    customerId: 20,
    recipientPhoneE164: '+573001234567',
    templateKey: 'appointment_reminder',
    renderedBody: BODY,
    dedupeKey: 'reminder_2h:99',
    billingMonth: '2026-12',
    timeZone: 'America/Bogota',
    now: new Date('2026-12-17T15:00:00.000Z'), // 10:00 Bogotá
    customer: { whatsappOptIn: true, whatsappOptedOutAt: null },
    monthlySentCount: 0,
    monthlyLimit: 250,
    ...overrides,
  };
}

function makeDeps() {
  const send = vi.fn<
    (input: SendMessageInput) => Promise<SendMessageResult>
  >(async () => ({
    provider: 'simulator',
    status: 'simulated',
    sentAt: new Date('2026-12-17T15:00:00.000Z'),
    deduplicated: false,
  }));
  const provider: MessageProvider = { name: 'simulator', send };
  const recordBlocked = vi.fn<(entry: BlockedMessageLogEntry) => Promise<{ deduplicated: boolean }>>(
    async () => ({ deduplicated: false }),
  );
  return { provider, log: { recordBlocked }, send, recordBlocked };
}

describe('sendBusinessMessage use case (T-035)', () => {
  it('delegates to the provider when all rules pass', async () => {
    const deps = makeDeps();
    const result = await sendBusinessMessage(baseCommand(), deps);
    expect(result).toMatchObject({ provider: 'simulator', status: 'simulated', deduplicated: false });
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.recordBlocked).not.toHaveBeenCalled();
  });

  it('records blocked_opt_out without calling the provider', async () => {
    const deps = makeDeps();
    const result = await sendBusinessMessage(
      baseCommand({ customer: { whatsappOptIn: false, whatsappOptedOutAt: null } }),
      deps,
    );
    expect(result).toMatchObject({ status: 'blocked_opt_out', sentAt: null });
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.recordBlocked).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'blocked_opt_out',
        dedupeKey: 'blocked:reminder_2h:99',
        errorMessage: 'customer_without_whatsapp_consent',
      }),
    );
  });

  it('records blocked_limit at the monthly cap', async () => {
    const deps = makeDeps();
    const result = await sendBusinessMessage(
      baseCommand({ monthlySentCount: 250, monthlyLimit: 250 }),
      deps,
    );
    expect(result).toMatchObject({ status: 'blocked_limit' });
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('records blocked_quiet_hours for automated templates outside 07:00–21:00', async () => {
    const deps = makeDeps();
    const result = await sendBusinessMessage(
      baseCommand({ now: new Date('2026-12-18T03:00:00.000Z') }), // 22:00 Bogotá
      deps,
    );
    expect(result).toMatchObject({ status: 'blocked_quiet_hours' });
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('allows immediate templates during quiet hours', async () => {
    const deps = makeDeps();
    const result = await sendBusinessMessage(
      baseCommand({
        templateKey: 'receipt_summary',
        dedupeKey: 'receipt_summary:5',
        now: new Date('2026-12-18T03:00:00.000Z'),
      }),
      deps,
    );
    expect(result).toMatchObject({ status: 'simulated' });
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it('propagates deduplicated results from the blocked log', async () => {
    const deps = makeDeps();
    deps.recordBlocked.mockResolvedValueOnce({ deduplicated: true });
    const result = await sendBusinessMessage(
      baseCommand({ monthlySentCount: 5, monthlyLimit: 5 }),
      deps,
    );
    expect(result).toMatchObject({ status: 'blocked_limit', deduplicated: true });
  });

  it('rejects rendered bodies without the mandatory BAJA footer', async () => {
    const deps = makeDeps();
    await expect(
      sendBusinessMessage(baseCommand({ renderedBody: 'Hola sin pie de baja' }), deps),
    ).rejects.toThrow('BAJA');
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.recordBlocked).not.toHaveBeenCalled();
  });
});
