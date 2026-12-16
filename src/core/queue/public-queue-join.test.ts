import { describe, expect, it } from 'vitest';
import {
  httpStatusForPublicQueueJoinError,
  mapPublicQueueJoinRpcResponse,
  PUBLIC_QUEUE_JOIN_ERROR_CODES,
} from '@/core';

describe('public queue join response mapping (T-024)', () => {
  it('maps a successful new entry without changing its identity fields', () => {
    expect(
      mapPublicQueueJoinRpcResponse({
        ok: true,
        queue_uuid: '11111111-2222-4333-8444-555555555555',
        access_token: '0123456789abcdef0123456789abcdef',
        position: 3,
        queue_date: '2026-12-15',
      }),
    ).toEqual({
      ok: true,
      queueUuid: '11111111-2222-4333-8444-555555555555',
      accessToken: '0123456789abcdef0123456789abcdef',
      position: 3,
      queueDate: '2026-12-15',
    });
  });

  it('never leaks a token from a duplicate active entry', () => {
    expect(
      mapPublicQueueJoinRpcResponse({
        ok: false,
        code: 'already_in_queue',
        access_token: '0123456789abcdef0123456789abcdef',
      }),
    ).toEqual({ ok: false, code: 'already_in_queue' });
    expect(
      mapPublicQueueJoinRpcResponse(null, { code: '23505', message: 'unique violation' }),
    ).toEqual({ ok: false, code: 'already_in_queue' });
  });

  it('keeps rate limit retry seconds and sanitizes unknown errors', () => {
    expect(
      mapPublicQueueJoinRpcResponse({
        ok: false,
        code: 'rate_limited',
        retry_after_sec: 420,
      }),
    ).toEqual({ ok: false, code: 'rate_limited', retryAfterSec: 420 });
    expect(
      mapPublicQueueJoinRpcResponse(
        { ok: false, code: 'rate_limited', retry_after_sec: 0 },
      ),
    ).toEqual({ ok: false, code: 'rate_limited' });
    expect(
      mapPublicQueueJoinRpcResponse({
        ok: false,
        code: 'business_closed',
      }),
    ).toEqual({ ok: false, code: 'business_closed' });
    expect(
      mapPublicQueueJoinRpcResponse(
        { ok: false, code: 'unexpected' },
      ),
    ).toEqual({ ok: false, code: 'upstream_error' });
    expect(
      mapPublicQueueJoinRpcResponse(null, { code: 'XX000', message: 'internal +573001234567' }),
    ).toEqual({ ok: false, code: 'upstream_error' });
    expect(
      mapPublicQueueJoinRpcResponse(null, { code: '22023', message: 'bad input' }),
    ).toEqual({ ok: false, code: 'invalid_input' });
  });

  it('rejects malformed success payloads without returning partial tokens', () => {
    const valid = {
      ok: true,
      queue_uuid: '11111111-2222-4333-8444-555555555555',
      access_token: '0123456789abcdef0123456789abcdef',
      position: 1,
      queue_date: '2026-12-15',
    };
    expect(mapPublicQueueJoinRpcResponse({ ...valid, queue_uuid: '123' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapPublicQueueJoinRpcResponse({ ...valid, access_token: 'short' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapPublicQueueJoinRpcResponse({ ...valid, position: 0 })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapPublicQueueJoinRpcResponse({ ...valid, queue_date: '2026-02-30' })).toEqual({
      ok: false,
      code: 'upstream_error',
    });
    expect(mapPublicQueueJoinRpcResponse('not-an-object')).toEqual({
      ok: false,
      code: 'upstream_error',
    });
  });

  it('exposes only the documented error codes with stable HTTP statuses', () => {
    expect(PUBLIC_QUEUE_JOIN_ERROR_CODES).toEqual([
      'request_rejected',
      'invalid_input',
      'data_policy_required',
      'rate_limited',
      'business_not_found',
      'business_closed',
      'service_not_available',
      'already_in_queue',
      'unavailable',
      'upstream_error',
    ]);
    expect(httpStatusForPublicQueueJoinError('request_rejected')).toBe(400);
    expect(httpStatusForPublicQueueJoinError('invalid_input')).toBe(400);
    expect(httpStatusForPublicQueueJoinError('data_policy_required')).toBe(400);
    expect(httpStatusForPublicQueueJoinError('business_not_found')).toBe(404);
    expect(httpStatusForPublicQueueJoinError('business_closed')).toBe(409);
    expect(httpStatusForPublicQueueJoinError('already_in_queue')).toBe(409);
    expect(httpStatusForPublicQueueJoinError('service_not_available')).toBe(422);
    expect(httpStatusForPublicQueueJoinError('rate_limited')).toBe(429);
    expect(httpStatusForPublicQueueJoinError('unavailable')).toBe(503);
    expect(httpStatusForPublicQueueJoinError('upstream_error')).toBe(500);
  });
});
