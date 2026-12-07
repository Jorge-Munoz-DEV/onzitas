import type { Clock } from '@/core';

function toEpochMs(instant: Date | string | number): number {
  const ms = instant instanceof Date ? instant.getTime() : new Date(instant).getTime();
  if (Number.isNaN(ms)) {
    throw new Error('Instante de tiempo inválido para FakeClock.');
  }
  return ms;
}

export class FakeClock implements Clock {
  private currentMs: number;

  constructor(initialInstant: Date | string | number) {
    this.currentMs = toEpochMs(initialInstant);
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  set(instant: Date | string | number): void {
    this.currentMs = toEpochMs(instant);
  }

  advanceMs(deltaMs: number): void {
    this.currentMs += deltaMs;
  }

  advanceSeconds(deltaSeconds: number): void {
    this.advanceMs(deltaSeconds * 1_000);
  }

  advanceMinutes(deltaMinutes: number): void {
    this.advanceMs(deltaMinutes * 60_000);
  }
}
