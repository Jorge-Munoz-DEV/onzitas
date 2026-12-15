/**
 * Service duration estimation (SPEC §9.1).
 *
 * Per service: simple moving average of the last 20 completed sessions of the
 * professional where that service was the ONLY charged item. With fewer than 3 valid
 * samples the catalog `services.duration_min` is used. Multi-service turns sum the
 * per-service estimates.
 */

export const MOVING_AVERAGE_WINDOW = 20;
export const MIN_HISTORY_SAMPLES = 3;
export const MIN_ESTIMATED_DURATION_MIN = 5;
export const MAX_ESTIMATED_DURATION_MIN = 9600;

export interface SingleServiceSessionSample {
  readonly endedAt: string;
  readonly durationSec: number;
}

export interface ServiceDurationInput {
  readonly serviceId: number | string;
  readonly catalogDurationMin: number;
  /** Completed single-service sessions of this service, in any order. */
  readonly samples?: readonly SingleServiceSessionSample[];
}

function invalidEstimate(detail: string): never {
  throw new Error(`Estimación de duración inválida: ${detail}.`);
}

function assertCatalogDuration(value: number): void {
  if (
    !Number.isInteger(value) ||
    value < MIN_ESTIMATED_DURATION_MIN ||
    value > MAX_ESTIMATED_DURATION_MIN
  ) {
    invalidEstimate('la duración de catálogo debe ser un entero entre 5 y 9600 minutos');
  }
}

/** Returns the estimated duration in whole minutes for one service. */
export function estimateServiceDurationMin(input: ServiceDurationInput): number {
  assertCatalogDuration(input.catalogDurationMin);

  const valid = (input.samples ?? [])
    .map((sample) => ({ endedMs: Date.parse(sample.endedAt), durationSec: sample.durationSec }))
    .filter(
      (sample) =>
        Number.isFinite(sample.endedMs) &&
        Number.isFinite(sample.durationSec) &&
        sample.durationSec > 0,
    )
    .sort((left, right) => right.endedMs - left.endedMs)
    .slice(0, MOVING_AVERAGE_WINDOW);

  if (valid.length < MIN_HISTORY_SAMPLES) {
    return input.catalogDurationMin;
  }

  const meanSec = valid.reduce((sum, sample) => sum + sample.durationSec, 0) / valid.length;
  const meanMin = Math.round(meanSec / 60);
  return Math.min(MAX_ESTIMATED_DURATION_MIN, Math.max(MIN_ESTIMATED_DURATION_MIN, meanMin));
}

/** Sums per-service estimates for a turn with one or more services. */
export function estimateTurnDurationMin(services: readonly ServiceDurationInput[]): number {
  if (services.length === 0) {
    invalidEstimate('el turno debe tener al menos un servicio');
  }
  const total = services.reduce((sum, service) => sum + estimateServiceDurationMin(service), 0);
  return Math.min(MAX_ESTIMATED_DURATION_MIN, total);
}
