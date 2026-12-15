/**
 * Shared mapping of anonymized queue context rows into prediction inputs.
 *
 * The RPCs never expose sequential IDs or customer data; durations are
 * estimated in the pure domain using the single-service moving average.
 */

import {
  estimateTurnDurationMin,
  MAX_ESTIMATED_DURATION_MIN,
  MIN_ESTIMATED_DURATION_MIN,
  type SingleServiceSessionSample,
} from './duration-estimate';
import type { PredictionQueueEntry, PredictionQueueStatus } from './queue-prediction';

export interface QueueContextService {
  readonly serviceUuid: string;
  readonly durationMin: number;
}

export interface QueueContextEntry {
  readonly position: number;
  readonly status: PredictionQueueStatus;
  readonly manualOffsetMin: number;
  readonly durationMin: number;
  readonly services: readonly QueueContextService[];
}

export interface QueueContextHistorySample {
  readonly serviceUuid: string;
  readonly endedAt: string;
  readonly durationSec: number;
}

export function groupHistorySamplesByService(
  history: readonly QueueContextHistorySample[],
): Map<string, SingleServiceSessionSample[]> {
  const samples = new Map<string, SingleServiceSessionSample[]>();
  for (const sample of history) {
    const bucket = samples.get(sample.serviceUuid) ?? [];
    bucket.push({ endedAt: sample.endedAt, durationSec: sample.durationSec });
    samples.set(sample.serviceUuid, bucket);
  }
  return samples;
}

function clampDuration(value: number): number {
  return Math.min(MAX_ESTIMATED_DURATION_MIN, Math.max(MIN_ESTIMATED_DURATION_MIN, value));
}

/**
 * Estimates each active queue turn from its snapshot services and the
 * professional's completed single-service history, preserving the public
 * position as the entry identity.
 */
export function buildPredictionQueueEntries(
  entries: readonly QueueContextEntry[],
  history: readonly QueueContextHistorySample[],
): PredictionQueueEntry[] {
  const samplesByService = groupHistorySamplesByService(history);
  return entries.map((entry) => {
    const durationMin =
      entry.services.length === 0
        ? clampDuration(entry.durationMin)
        : estimateTurnDurationMin(
            entry.services.map((service) => ({
              serviceId: service.serviceUuid,
              catalogDurationMin: service.durationMin,
              samples: samplesByService.get(service.serviceUuid) ?? [],
            })),
          );

    return {
      id: entry.position,
      position: entry.position,
      status: entry.status,
      durationMin,
      manualOffsetMin: entry.manualOffsetMin,
    };
  });
}
