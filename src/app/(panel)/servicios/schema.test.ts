import { describe, expect, it } from 'vitest';
import {
  reorderServicesSchema,
  saveServiceSubmissionSchema,
  toggleServiceActiveSchema,
} from './schema';

describe('services management schemas (T-013)', () => {
  it('validates integer COP price, 5..480 duration, and optional UUID/photoPath', () => {
    const validCreate = saveServiceSubmissionSchema.safeParse({
      serviceUuid: null,
      name: '  Servicio integral  ',
      priceCop: '35000',
      durationMin: '45',
      photoPath: '11111111-2222-4333-8444-555555555555/services/foto.webp',
      isActive: true,
    });
    expect(validCreate.success).toBe(true);
    if (validCreate.success) {
      expect(validCreate.data.name).toBe('Servicio integral');
      expect(validCreate.data.priceCop).toBe(35000);
      expect(validCreate.data.durationMin).toBe(45);
    }

    expect(
      saveServiceSubmissionSchema.safeParse({
        serviceUuid: null,
        name: 'Con decimales',
        priceCop: '35000.50',
        durationMin: '45',
        photoPath: null,
        isActive: true,
      }).success,
    ).toBe(false);

    expect(
      saveServiceSubmissionSchema.safeParse({
        serviceUuid: null,
        name: 'Duración fuera de rango',
        priceCop: '20000',
        durationMin: '4',
        photoPath: null,
        isActive: true,
      }).success,
    ).toBe(false);
  });

  it('validates instant active switch and deduplicated UUID ordering', () => {
    expect(
      toggleServiceActiveSchema.safeParse({
        serviceUuid: '11111111-2222-4333-8444-555555555555',
        isActive: false,
      }).success,
    ).toBe(true);

    expect(
      reorderServicesSchema.safeParse({
        orderedServiceUuids: [
          '11111111-2222-4333-8444-555555555555',
          '22222222-3333-4444-8555-666666666666',
        ],
      }).success,
    ).toBe(true);

    expect(
      reorderServicesSchema.safeParse({
        orderedServiceUuids: [
          '11111111-2222-4333-8444-555555555555',
          '11111111-2222-4333-8444-555555555555',
        ],
      }).success,
    ).toBe(false);
  });
});
