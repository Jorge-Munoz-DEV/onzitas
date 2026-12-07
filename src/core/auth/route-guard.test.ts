import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRIVATE_PATH,
  isPrivatePath,
  LOGIN_PATH,
  resolveAuthRedirect,
  sanitizeNextPath,
} from './route-guard';

describe('route-guard', () => {
  it('detects private professional routes and ignores public routes', () => {
    expect(isPrivatePath('/hoy')).toBe(true);
    expect(isPrivatePath('/hoy/detalle')).toBe(true);
    expect(isPrivatePath('/agenda')).toBe(true);
    expect(isPrivatePath('/servicios')).toBe(true);
    expect(isPrivatePath('/perfil')).toBe(true);
    expect(isPrivatePath('/onboarding')).toBe(true);
    expect(isPrivatePath('/app/mensajes')).toBe(true);

    expect(isPrivatePath('/')).toBe(false);
    expect(isPrivatePath('/login')).toBe(false);
    expect(isPrivatePath('/estudio-central')).toBe(false);
    expect(isPrivatePath('/t/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false);
    expect(isPrivatePath('/hoy-especial')).toBe(false);
  });

  it('sanitizes redirect paths to prevent open redirects and loops', () => {
    expect(sanitizeNextPath('/agenda?day=2026-12-06')).toBe('/agenda?day=2026-12-06');
    expect(sanitizeNextPath(undefined)).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('')).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('https://evil.example/phish')).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('//evil.example')).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('/\\evil.example')).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('/login')).toBe(DEFAULT_PRIVATE_PATH);
    expect(sanitizeNextPath('/auth/callback')).toBe(DEFAULT_PRIVATE_PATH);
  });

  it('redirects unauthenticated visitors away from private routes to login', () => {
    expect(
      resolveAuthRedirect({
        pathname: '/hoy',
        search: '',
        isAuthenticated: false,
      }),
    ).toBe(`${LOGIN_PATH}?next=%2Fhoy`);

    expect(
      resolveAuthRedirect({
        pathname: '/agenda',
        search: '?fecha=hoy',
        isAuthenticated: false,
      }),
    ).toBe(`${LOGIN_PATH}?next=%2Fagenda%3Ffecha%3Dhoy`);
  });

  it('redirects authenticated professionals away from /login to sanitized next target', () => {
    expect(
      resolveAuthRedirect({
        pathname: '/login',
        search: '?next=%2Fservicios',
        isAuthenticated: true,
      }),
    ).toBe('/servicios');

    expect(
      resolveAuthRedirect({
        pathname: '/login',
        search: '?next=%2F%2Fevil.example',
        isAuthenticated: true,
      }),
    ).toBe('/hoy');
  });

  it('allows public routes regardless of auth state', () => {
    expect(
      resolveAuthRedirect({
        pathname: '/estudio-central/reservar',
        search: '',
        isAuthenticated: false,
      }),
    ).toBeNull();
  });
});
