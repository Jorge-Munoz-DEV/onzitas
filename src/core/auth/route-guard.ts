export const LOGIN_PATH = '/login' as const;
export const DEFAULT_PRIVATE_PATH = '/hoy' as const;

export const PRIVATE_ROUTE_PREFIXES = [
  '/hoy',
  '/agenda',
  '/servicios',
  '/perfil',
  '/onboarding',
  '/app',
] as const;

export function isPrivatePath(pathname: string): boolean {
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function sanitizeNextPath(
  rawNext: string | null | undefined,
  fallback: string = DEFAULT_PRIVATE_PATH,
): string {
  if (!rawNext) {
    return fallback;
  }
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('://') ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return fallback;
  }
  const pathOnly = trimmed.split(/[?#]/)[0] ?? '';
  if (
    pathOnly === LOGIN_PATH ||
    pathOnly.startsWith(`${LOGIN_PATH}/`) ||
    pathOnly === '/auth' ||
    pathOnly.startsWith('/auth/')
  ) {
    return fallback;
  }
  return trimmed;
}

export interface AuthGuardInput {
  readonly pathname: string;
  readonly search: string;
  readonly isAuthenticated: boolean;
}

export function resolveAuthRedirect(input: AuthGuardInput): string | null {
  const { pathname, search, isAuthenticated } = input;

  if (isPrivatePath(pathname) && !isAuthenticated) {
    const destination = `${pathname}${search}`;
    return `${LOGIN_PATH}?next=${encodeURIComponent(destination)}`;
  }

  if (pathname === LOGIN_PATH && isAuthenticated) {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return sanitizeNextPath(params.get('next'));
  }

  return null;
}
