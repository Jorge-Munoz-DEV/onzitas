/**
 * Pure domain layer (`src/core/`).
 * Must never import framework, UI, or infrastructure packages.
 */
export interface EntityRef {
  readonly id: number;
  readonly uuid: string;
}
