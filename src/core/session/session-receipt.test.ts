import { describe, expect, it } from 'vitest';
import {
  buildSessionReceiptSummary,
  computeArrivalDelaySec,
  freezeSessionItemSnapshot,
} from './session-receipt';

describe('session receipt & snapshot freezing (T-030)', () => {
  it('freezes item snapshots so mutating catalog objects later never alters historical receipts', () => {
    const liveService = {
      name: 'Servicio Clásico',
      priceCop: 28000,
      durationMin: 35,
    };

    const frozenItem = freezeSessionItemSnapshot(liveService, { isExtra: false, quantity: 1 });
    const extraItem = freezeSessionItemSnapshot(
      { name: 'Adicional Premium', priceCop: 14000, durationMin: 15 },
      { isExtra: true, quantity: 1 },
    );

    const receipt = buildSessionReceiptSummary({
      startedAt: '2026-12-17T15:05:00.000Z',
      endedAt: '2026-12-17T15:48:30.000Z',
      appointmentStartsAt: '2026-12-17T15:00:00.000Z',
      items: [frozenItem, extraItem],
    });

    // Mutate catalog object after receipt generation
    liveService.name = 'Servicio Nuevo Caro';
    liveService.priceCop = 90000;
    liveService.durationMin = 90;

    expect(Object.isFrozen(frozenItem)).toBe(true);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(receipt).toEqual({
      durationSec: 2610,
      arrivalDelaySec: 300,
      plannedSubtotalCop: 28000,
      extrasSubtotalCop: 14000,
      subtotalCop: 42000,
      items: [
        {
          serviceName: 'Servicio Clásico',
          unitPriceCop: 28000,
          plannedDurationMin: 35,
          quantity: 1,
          isExtra: false,
        },
        {
          serviceName: 'Adicional Premium',
          unitPriceCop: 14000,
          plannedDurationMin: 15,
          quantity: 1,
          isExtra: true,
        },
      ],
    });
  });

  it('computes arrivalDelaySec accurately for early, on-time, late, and queue sessions', () => {
    expect(computeArrivalDelaySec('2026-12-17T15:00:00.000Z', null)).toBeNull();
    expect(
      computeArrivalDelaySec('2026-12-17T14:58:00.000Z', '2026-12-17T15:00:00.000Z'),
    ).toBe(-120);
    expect(
      computeArrivalDelaySec('2026-12-17T15:00:00.000Z', '2026-12-17T15:00:00.000Z'),
    ).toBe(0);
    expect(
      computeArrivalDelaySec('2026-12-17T15:07:30.000Z', '2026-12-17T15:00:00.000Z'),
    ).toBe(450);
  });

  it('rejects invalid timestamps and invalid service values', () => {
    expect(() =>
      buildSessionReceiptSummary({
        startedAt: '2026-12-17T15:30:00.000Z',
        endedAt: '2026-12-17T15:20:00.000Z',
        items: [],
      }),
    ).toThrow(/anterior/);

    expect(() =>
      freezeSessionItemSnapshot({ name: '  ', priceCop: 1000, durationMin: 10 }),
    ).toThrow(/vacío/);

    expect(() =>
      freezeSessionItemSnapshot({ name: 'Servicio', priceCop: -1, durationMin: 10 }),
    ).toThrow(/COP/);
  });
});
