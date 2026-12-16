export interface FreezeServiceInput {
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
}

export interface FrozenSessionItemSnapshot {
  readonly serviceName: string;
  readonly unitPriceCop: number;
  readonly plannedDurationMin: number;
  readonly quantity: number;
  readonly isExtra: boolean;
}

export interface BuildSessionReceiptSummaryInput {
  readonly startedAt: string;
  readonly endedAt: string;
  readonly appointmentStartsAt?: string | null;
  readonly items: readonly FrozenSessionItemSnapshot[];
}

export interface SessionReceiptSummary {
  readonly durationSec: number;
  readonly arrivalDelaySec: number | null;
  readonly plannedSubtotalCop: number;
  readonly extrasSubtotalCop: number;
  readonly subtotalCop: number;
  readonly items: readonly FrozenSessionItemSnapshot[];
}

/**
 * Produces an immutable, deeply frozen line-item snapshot detached from the
 * live service catalog so later price or name edits never mutate past receipts.
 */
export function freezeSessionItemSnapshot(
  service: FreezeServiceInput,
  options?: { readonly isExtra?: boolean; readonly quantity?: number },
): FrozenSessionItemSnapshot {
  const cleanName = service.name.trim();
  if (cleanName.length === 0) {
    throw new Error('El nombre del servicio no puede estar vacío.');
  }
  if (!Number.isInteger(service.priceCop) || service.priceCop < 0) {
    throw new Error('El precio del servicio debe ser un entero COP no negativo.');
  }
  if (!Number.isInteger(service.durationMin) || service.durationMin <= 0) {
    throw new Error('La duración del servicio debe ser un entero positivo.');
  }

  const quantity = options?.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('La cantidad del ítem debe ser un entero positivo.');
  }

  return Object.freeze({
    serviceName: cleanName,
    unitPriceCop: service.priceCop,
    plannedDurationMin: service.durationMin,
    quantity,
    isExtra: options?.isExtra ?? false,
  });
}

/**
 * Computes arrival delay in seconds for appointment-backed sessions
 * (`startedAt - appointmentStartsAt`), or `null` for queue-backed sessions.
 */
export function computeArrivalDelaySec(
  startedAtIso: string,
  appointmentStartsAtIso: string | null | undefined,
): number | null {
  if (!appointmentStartsAtIso) {
    return null;
  }

  const startedAtMs = Date.parse(startedAtIso);
  const appointmentStartsAtMs = Date.parse(appointmentStartsAtIso);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(appointmentStartsAtMs)) {
    throw new Error('Las marcas de tiempo de inicio o cita no son válidas.');
  }

  return Math.round((startedAtMs - appointmentStartsAtMs) / 1000);
}

/**
 * Builds the immutable receipt summary for a closed session with frozen
 * snapshots and separated planned vs extra subtotals in integer COP.
 */
export function buildSessionReceiptSummary(
  input: BuildSessionReceiptSummaryInput,
): SessionReceiptSummary {
  const startedAtMs = Date.parse(input.startedAt);
  const endedAtMs = Date.parse(input.endedAt);
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(endedAtMs)) {
    throw new Error('Las marcas de tiempo de la sesión no son válidas.');
  }
  if (endedAtMs < startedAtMs) {
    throw new Error('La hora de cierre no puede ser anterior al inicio.');
  }

  const durationSec = Math.max(0, Math.round((endedAtMs - startedAtMs) / 1000));
  const arrivalDelaySec = computeArrivalDelaySec(input.startedAt, input.appointmentStartsAt);

  const frozenItems = Object.freeze(
    input.items.map((item) =>
      freezeSessionItemSnapshot(
        {
          name: item.serviceName,
          priceCop: item.unitPriceCop,
          durationMin: item.plannedDurationMin,
        },
        { isExtra: item.isExtra, quantity: item.quantity },
      ),
    ),
  );

  let plannedSubtotalCop = 0;
  let extrasSubtotalCop = 0;

  for (const item of frozenItems) {
    const lineTotal = item.unitPriceCop * item.quantity;
    if (item.isExtra) {
      extrasSubtotalCop += lineTotal;
    } else {
      plannedSubtotalCop += lineTotal;
    }
  }

  return Object.freeze({
    durationSec,
    arrivalDelaySec,
    plannedSubtotalCop,
    extrasSubtotalCop,
    subtotalCop: plannedSubtotalCop + extrasSubtotalCop,
    items: frozenItems,
  });
}
