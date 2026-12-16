import { describe, expect, it } from 'vitest';
import {
  mapProfessionalQueueRpcResponse,
  normalizeQueueOffsetDelta,
} from './professional-queue-controls';

const UUID = '3f2b8a52-9c1e-4c71-8b53-1f0e2a9d7c44';

describe('mapProfessionalQueueRpcResponse', () => {
  it('maps a created entry', () => {
    expect(mapProfessionalQueueRpcResponse({ ok: true, queue_uuid: UUID, position: 3 })).toEqual({
      ok: true,
      queueUuid: UUID,
      position: 3,
      manualOffsetMin: null,
      status: null,
    });
  });

  it('maps offset and status payloads', () => {
    expect(
      mapProfessionalQueueRpcResponse({ ok: true, queue_uuid: UUID, manual_offset_min: -5 }),
    ).toMatchObject({ ok: true, manualOffsetMin: -5 });
    expect(
      mapProfessionalQueueRpcResponse({ ok: true, queue_uuid: UUID, status: 'llamado' }),
    ).toMatchObject({ ok: true, status: 'llamado' });
  });

  it('ignores malformed uuids instead of trusting them', () => {
    expect(mapProfessionalQueueRpcResponse({ ok: true, queue_uuid: '1' })).toMatchObject({
      ok: true,
      queueUuid: null,
    });
  });

  it('passes through known domain errors and hides unknown ones', () => {
    expect(mapProfessionalQueueRpcResponse({ ok: false, code: 'already_in_queue' })).toEqual({
      ok: false,
      code: 'already_in_queue',
    });
    for (const conflictCode of [
      'slot_taken',
      'outside_working_hours',
      'break_conflict',
      'time_off_conflict',
    ] as const) {
      expect(mapProfessionalQueueRpcResponse({ ok: false, code: conflictCode })).toEqual({
        ok: false,
        code: conflictCode,
      });
    }
    expect(mapProfessionalQueueRpcResponse({ ok: false, code: 'select * from x' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });

  it('sanitizes Postgres errors', () => {
    expect(mapProfessionalQueueRpcResponse(null, { code: '28000', message: 'x' })).toEqual({
      ok: false,
      code: 'unauthorized',
    });
    expect(mapProfessionalQueueRpcResponse(null, { code: '23505', message: 'x' })).toEqual({
      ok: false,
      code: 'already_in_queue',
    });
    expect(mapProfessionalQueueRpcResponse(null, { code: 'XX000', message: 'boom' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapProfessionalQueueRpcResponse('nope')).toEqual({ ok: false, code: 'upstream_error' });
  });
});

describe('normalizeQueueOffsetDelta', () => {
  it('accepts non-zero multiples of 5 up to 60', () => {
    expect(normalizeQueueOffsetDelta(5)).toBe(5);
    expect(normalizeQueueOffsetDelta(-5)).toBe(-5);
    expect(normalizeQueueOffsetDelta(60)).toBe(60);
  });

  it('rejects zero, non multiples, out of range and fractions', () => {
    for (const bad of [0, 3, 65, -65, 2.5, Number.NaN]) {
      expect(normalizeQueueOffsetDelta(bad)).toBeNull();
    }
  });
});
