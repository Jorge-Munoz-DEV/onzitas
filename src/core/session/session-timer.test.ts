import { describe, expect, it } from 'vitest';
import type { Clock } from '../ports/clock';
import {
  computeSessionTimer,
  DEFAULT_SESSION_TARGET_MIN,
  formatElapsedDuration,
} from './session-timer';

function clockAt(iso: string): Clock {
  return { now: () => new Date(iso) };
}

describe('session timer (T-028)', () => {
  it('formats seconds as MM:SS and switches to H:MM:SS after one hour', () => {
    expect(formatElapsedDuration(-10)).toBe('00:00');
    expect(formatElapsedDuration(0)).toBe('00:00');
    expect(formatElapsedDuration(65)).toBe('01:05');
    expect(formatElapsedDuration(2700)).toBe('45:00');
    expect(formatElapsedDuration(3600)).toBe('1:00:00');
    expect(formatElapsedDuration(3725)).toBe('1:02:05');
  });

  it('computes elapsed duration from startedAt across simulated reloads', () => {
    const startedAt = '2026-12-16T15:00:00.000Z';

    const firstRead = computeSessionTimer(clockAt('2026-12-16T15:18:42.000Z'), startedAt);
    expect(firstRead).toEqual({
      elapsedSec: 1122,
      targetDurationSec: DEFAULT_SESSION_TARGET_MIN * 60,
      isOverTarget: false,
      overTargetSec: 0,
      formattedElapsed: '18:42',
    });

    // After reopening the browser 28 minutes later, the timer continues from startedAt.
    const reloadedRead = computeSessionTimer(clockAt('2026-12-16T15:46:42.000Z'), startedAt);
    expect(reloadedRead).toEqual({
      elapsedSec: 2802,
      targetDurationSec: 2700,
      isOverTarget: true,
      overTargetSec: 102,
      formattedElapsed: '46:42',
    });
  });

  it('treats exact 45:00 as within target and 45:01 as over target', () => {
    const startedAt = '2026-12-16T15:00:00.000Z';

    expect(
      computeSessionTimer(clockAt('2026-12-16T15:45:00.000Z'), startedAt).isOverTarget,
    ).toBe(false);
    expect(
      computeSessionTimer(clockAt('2026-12-16T15:45:01.000Z'), startedAt).isOverTarget,
    ).toBe(true);
  });

  it('clamps minor clock skew to zero and rejects invalid inputs', () => {
    expect(
      computeSessionTimer(clockAt('2026-12-16T14:59:55.000Z'), '2026-12-16T15:00:00.000Z'),
    ).toMatchObject({
      elapsedSec: 0,
      isOverTarget: false,
      formattedElapsed: '00:00',
    });

    expect(() =>
      computeSessionTimer(clockAt('2026-12-16T15:00:00.000Z'), 'invalid-date'),
    ).toThrow();
    expect(() =>
      computeSessionTimer(clockAt('2026-12-16T15:00:00.000Z'), '2026-12-16T15:00:00.000Z', 0),
    ).toThrow();
  });
});
