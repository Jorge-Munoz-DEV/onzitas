export const SESSION_EXTRA_ERROR_CODES = [
  'invalid_input',
  'not_found',
  'session_already_ended',
  'service_not_available',
  'service_already_planned',
  'unauthorized',
  'unavailable',
  'upstream_error',
] as const;

export type SessionExtraErrorCode = (typeof SESSION_EXTRA_ERROR_CODES)[number];

export interface SessionLineItem {
  readonly serviceUuid: string | null;
  readonly serviceName: string;
  readonly unitPriceCop: number;
  readonly plannedDurationMin: number;
  readonly quantity: number;
  readonly isExtra: boolean;
}

export interface SessionCatalogService {
  readonly uuid: string;
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
  readonly isActive: boolean;
  readonly sortOrder: number;
}

export interface SessionExtraOption {
  readonly serviceUuid: string;
  readonly name: string;
  readonly priceCop: number;
  readonly durationMin: number;
  readonly isSelected: boolean;
}

export type SetSessionExtraResult =
  | {
      readonly ok: true;
      readonly sessionUuid: string;
      readonly serviceUuid: string;
      readonly included: boolean;
      readonly subtotalCop: number;
    }
  | { readonly ok: false; readonly code: SessionExtraErrorCode };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownExtraErrorCode(value: unknown): value is SessionExtraErrorCode {
  return (
    typeof value === 'string' &&
    (SESSION_EXTRA_ERROR_CODES as readonly string[]).includes(value)
  );
}

/**
 * Computes integer COP subtotal from session line items (`unitPriceCop * quantity`).
 */
export function computeSessionSubtotalCop(items: readonly SessionLineItem[]): number {
  return items.reduce((sum, item) => sum + item.unitPriceCop * item.quantity, 0);
}

/**
 * Builds the one-tap extra service chips for the active session screen.
 * Excludes services already included as planned items (`isExtra === false`) and
 * preserves any currently selected extra whose catalog service was later deactivated
 * so the professional can still remove it in one tap.
 */
export function buildSessionExtraOptions(
  catalogServices: readonly SessionCatalogService[],
  items: readonly SessionLineItem[],
): readonly SessionExtraOption[] {
  const plannedServiceUuids = new Set<string>();
  const selectedExtraByUuid = new Map<string, SessionLineItem>();

  for (const item of items) {
    if (!item.serviceUuid) {
      continue;
    }
    if (!item.isExtra) {
      plannedServiceUuids.add(item.serviceUuid);
    } else if (!selectedExtraByUuid.has(item.serviceUuid)) {
      selectedExtraByUuid.set(item.serviceUuid, item);
    }
  }

  const options: SessionExtraOption[] = [];
  const seenServiceUuids = new Set<string>();
  const sortedCatalog = catalogServices
    .slice()
    .sort((left, right) => left.sortOrder - right.sortOrder);

  for (const service of sortedCatalog) {
    if (plannedServiceUuids.has(service.uuid)) {
      continue;
    }
    const selectedItem = selectedExtraByUuid.get(service.uuid);
    if (!service.isActive && !selectedItem) {
      continue;
    }

    seenServiceUuids.add(service.uuid);
    options.push({
      serviceUuid: service.uuid,
      name: selectedItem ? selectedItem.serviceName : service.name,
      priceCop: selectedItem ? selectedItem.unitPriceCop : service.priceCop,
      durationMin: selectedItem ? selectedItem.plannedDurationMin : service.durationMin,
      isSelected: selectedItem !== undefined,
    });
  }

  for (const [serviceUuid, selectedItem] of selectedExtraByUuid.entries()) {
    if (plannedServiceUuids.has(serviceUuid) || seenServiceUuids.has(serviceUuid)) {
      continue;
    }
    options.push({
      serviceUuid,
      name: selectedItem.serviceName,
      priceCop: selectedItem.unitPriceCop,
      durationMin: selectedItem.plannedDurationMin,
      isSelected: true,
    });
  }

  return options;
}

/**
 * Applies an optimistic one-tap extra toggle without touching planned items (`isExtra === false`).
 */
export function applyOptimisticExtraToggle(
  items: readonly SessionLineItem[],
  option: SessionExtraOption,
  nextIncluded: boolean,
): readonly SessionLineItem[] {
  if (nextIncluded) {
    const isPlanned = items.some(
      (item) => !item.isExtra && item.serviceUuid === option.serviceUuid,
    );
    const alreadyExtra = items.some(
      (item) => item.isExtra && item.serviceUuid === option.serviceUuid,
    );
    if (isPlanned || alreadyExtra) {
      return items;
    }
    return [
      ...items,
      {
        serviceUuid: option.serviceUuid,
        serviceName: option.name,
        unitPriceCop: option.priceCop,
        plannedDurationMin: option.durationMin,
        quantity: 1,
        isExtra: true,
      },
    ];
  }

  return items.filter(
    (item) => !(item.isExtra && item.serviceUuid === option.serviceUuid),
  );
}

/**
 * Maps raw output from `set_professional_session_extra` without leaking SQL details.
 */
export function mapSetSessionExtraRpcResponse(
  payload: unknown,
  rpcError?: { readonly code?: string | null; readonly message?: string | null } | null,
): SetSessionExtraResult {
  if (rpcError) {
    if (rpcError.code === '28000' || rpcError.code === '42501') {
      return { ok: false, code: 'unauthorized' };
    }
    if (rpcError.code === '22023') {
      return { ok: false, code: 'invalid_input' };
    }
    return { ok: false, code: 'upstream_error' };
  }

  if (!isRecord(payload) || typeof payload.ok !== 'boolean') {
    return { ok: false, code: 'upstream_error' };
  }

  if (!payload.ok) {
    return {
      ok: false,
      code: isKnownExtraErrorCode(payload.code) ? payload.code : 'upstream_error',
    };
  }

  const sessionUuid = payload.session_uuid;
  const serviceUuid = payload.service_uuid;
  const included = payload.included;
  const subtotalCop = payload.subtotal_cop;

  if (
    typeof sessionUuid !== 'string' ||
    !UUID_PATTERN.test(sessionUuid) ||
    typeof serviceUuid !== 'string' ||
    !UUID_PATTERN.test(serviceUuid) ||
    typeof included !== 'boolean' ||
    typeof subtotalCop !== 'number' ||
    !Number.isInteger(subtotalCop) ||
    subtotalCop < 0
  ) {
    return { ok: false, code: 'upstream_error' };
  }

  return {
    ok: true,
    sessionUuid,
    serviceUuid,
    included,
    subtotalCop,
  };
}
