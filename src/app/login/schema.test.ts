import { describe, expect, it } from 'vitest';
import { authCallbackParamsSchema, magicLinkLoginSchema } from './schema';

describe('login and callback schemas', () => {
  it('normalizes and validates professional email input', () => {
    const parsed = magicLinkLoginSchema.safeParse({
      email: '  Profesional@Ejemplo.co  ',
      next: '/hoy',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe('profesional@ejemplo.co');
      expect(parsed.data.next).toBe('/hoy');
    }
  });

  it('rejects malformed email addresses', () => {
    const parsed = magicLinkLoginSchema.safeParse({
      email: 'correo-invalido',
    });
    expect(parsed.success).toBe(false);
  });

  it('validates callback parameters for PKCE code and OTP token hash', () => {
    expect(
      authCallbackParamsSchema.safeParse({
        code: 'pkce-code-123',
        next: '/agenda',
      }).success,
    ).toBe(true);

    expect(
      authCallbackParamsSchema.safeParse({
        token_hash: 'hash-abc',
        type: 'magiclink',
      }).success,
    ).toBe(true);
  });
});
