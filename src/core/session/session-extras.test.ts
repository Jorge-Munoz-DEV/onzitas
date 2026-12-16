import { describe, expect, it } from 'vitest';
import {
  applyOptimisticExtraToggle,
  buildSessionExtraOptions,
  computeSessionSubtotalCop,
  mapSetSessionExtraRpcResponse,
  type SessionCatalogService,
  type SessionLineItem,
} from './session-extras';

const SESSION_UUID = '11111111-2222-4333-8444-555555555555';
const SVC_BASE = 'aaaaaaaa-2222-4333-8444-555555555501';
const SVC_EXTRA_1 = 'aaaaaaaa-2222-4333-8444-555555555502';
const SVC_EXTRA_2 = 'aaaaaaaa-2222-4333-8444-555555555503';
const SVC_INACTIVE = 'aaaaaaaa-2222-4333-8444-555555555504';

describe('session extras pure rules (T-029)', () => {
  const catalog: readonly SessionCatalogService[] = [
    {
      uuid: SVC_EXTRA_2,
      name: 'Cejas',
      priceCop: 10000,
      durationMin: 15,
      isActive: true,
      sortOrder: 2,
    },
    {
      uuid: SVC_BASE,
      name: 'Servicio Base',
      priceCop: 30000,
      durationMin: 40,
      isActive: true,
      sortOrder: 0,
    },
    {
      uuid: SVC_EXTRA_1,
      name: 'Perfilado',
      priceCop: 18000,
      durationMin: 20,
      isActive: true,
      sortOrder: 1,
    },
    {
      uuid: SVC_INACTIVE,
      name: 'Pausado',
      priceCop: 12000,
      durationMin: 15,
      isActive: false,
      sortOrder: 3,
    },
  ];

  const baseItems: readonly SessionLineItem[] = [
    {
      serviceUuid: SVC_BASE,
      serviceName: 'Servicio Base',
      unitPriceCop: 30000,
      plannedDurationMin: 40,
      quantity: 1,
      isExtra: false,
    },
  ];

  it('excludes planned items and inactive unselected services while sorting by sortOrder', () => {
    const options = buildSessionExtraOptions(catalog, baseItems);
    expect(options).toEqual([
      {
        serviceUuid: SVC_EXTRA_1,
        name: 'Perfilado',
        priceCop: 18000,
        durationMin: 20,
        isSelected: false,
      },
      {
        serviceUuid: SVC_EXTRA_2,
        name: 'Cejas',
        priceCop: 10000,
        durationMin: 15,
        isSelected: false,
      },
    ]);
  });

  it('preserves frozen snapshot price of selected extra and updates subtotal immediately on toggle', () => {
    const withFrozenExtra: readonly SessionLineItem[] = [
      ...baseItems,
      {
        serviceUuid: SVC_EXTRA_1,
        serviceName: 'Perfilado anterior',
        unitPriceCop: 15000,
        plannedDurationMin: 20,
        quantity: 1,
        isExtra: true,
      },
      {
        serviceUuid: SVC_INACTIVE,
        serviceName: 'Pausado incluido',
        unitPriceCop: 12000,
        plannedDurationMin: 15,
        quantity: 1,
        isExtra: true,
      },
    ];

    const options = buildSessionExtraOptions(catalog, withFrozenExtra);
    expect(options).toEqual([
      {
        serviceUuid: SVC_EXTRA_1,
        name: 'Perfilado anterior',
        priceCop: 15000,
        durationMin: 20,
        isSelected: true,
      },
      {
        serviceUuid: SVC_EXTRA_2,
        name: 'Cejas',
        priceCop: 10000,
        durationMin: 15,
        isSelected: false,
      },
      {
        serviceUuid: SVC_INACTIVE,
        name: 'Pausado incluido',
        priceCop: 12000,
        durationMin: 15,
        isSelected: true,
      },
    ]);
    expect(computeSessionSubtotalCop(withFrozenExtra)).toBe(57000);

    const added = applyOptimisticExtraToggle(withFrozenExtra, options[1]!, true);
    expect(computeSessionSubtotalCop(added)).toBe(67000);

    const removed = applyOptimisticExtraToggle(added, options[0]!, false);
    expect(computeSessionSubtotalCop(removed)).toBe(52000);
    expect(removed.some((item) => !item.isExtra && item.serviceUuid === SVC_BASE)).toBe(true);
  });

  it('never duplicates or removes planned items on optimistic toggles', () => {
    const options = buildSessionExtraOptions(catalog, baseItems);
    const once = applyOptimisticExtraToggle(baseItems, options[0]!, true);
    const twice = applyOptimisticExtraToggle(once, options[0]!, true);
    expect(twice).toHaveLength(2);

    const fakePlannedOption = {
      serviceUuid: SVC_BASE,
      name: 'Servicio Base',
      priceCop: 30000,
      durationMin: 40,
      isSelected: false,
    };
    const untouched = applyOptimisticExtraToggle(twice, fakePlannedOption, false);
    expect(untouched).toHaveLength(2);
    expect(computeSessionSubtotalCop(untouched)).toBe(48000);
  });

  it('maps RPC responses cleanly without leaking SQL errors', () => {
    expect(
      mapSetSessionExtraRpcResponse({
        ok: true,
        session_uuid: SESSION_UUID,
        service_uuid: SVC_EXTRA_1,
        included: true,
        subtotal_cop: 48000,
      }),
    ).toEqual({
      ok: true,
      sessionUuid: SESSION_UUID,
      serviceUuid: SVC_EXTRA_1,
      included: true,
      subtotalCop: 48000,
    });

    expect(mapSetSessionExtraRpcResponse({ ok: false, code: 'session_already_ended' })).toEqual({
      ok: false,
      code: 'session_already_ended',
    });
    expect(mapSetSessionExtraRpcResponse(null, { code: '42501', message: 'rls' })).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(mapSetSessionExtraRpcResponse({ ok: true, session_uuid: 'bad' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });
});
