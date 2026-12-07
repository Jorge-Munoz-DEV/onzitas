/**
 * Pure domain layer (`src/core/`).
 * Must never import framework, UI, or infrastructure packages.
 */
export interface EntityRef {
  readonly id: number;
  readonly uuid: string;
}

export {
  DEFAULT_PRIVATE_PATH,
  isPrivatePath,
  LOGIN_PATH,
  PRIVATE_ROUTE_PREFIXES,
  resolveAuthRedirect,
  sanitizeNextPath,
  type AuthGuardInput,
} from './auth/route-guard';
