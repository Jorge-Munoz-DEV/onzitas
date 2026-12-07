import { primaryCommercialVertical } from './barber';
import { demoMinimalVertical } from './demo_minimal';
import type { VerticalDefinition } from './types';

const REGISTERED_VERTICALS: readonly VerticalDefinition[] = [
  primaryCommercialVertical,
  demoMinimalVertical,
];

const VERTICAL_BY_KEY = new Map<string, VerticalDefinition>(
  REGISTERED_VERTICALS.map((vertical) => [vertical.manifest.key, vertical]),
);

export const DEFAULT_VERTICAL_KEY: string = primaryCommercialVertical.manifest.key;

export function listVerticals(): readonly VerticalDefinition[] {
  return REGISTERED_VERTICALS;
}

export function listVerticalKeys(): readonly string[] {
  return REGISTERED_VERTICALS.map((vertical) => vertical.manifest.key);
}

export function isRegisteredVerticalKey(key: string): boolean {
  return VERTICAL_BY_KEY.has(key);
}

export function getVertical(key?: string | null): VerticalDefinition {
  if (!key) {
    return primaryCommercialVertical;
  }
  const found = VERTICAL_BY_KEY.get(key);
  if (!found) {
    throw new Error(`Vertical no registrada: "${key}".`);
  }
  return found;
}

export function resolveVerticalOrDefault(key?: string | null): VerticalDefinition {
  if (!key) {
    return primaryCommercialVertical;
  }
  return VERTICAL_BY_KEY.get(key) ?? primaryCommercialVertical;
}
