import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  hashClientIpForRateLimit,
  normalizeIpLiteral,
  resolveTrustedClientIp,
} from './client-ip';

describe('trusted client IP extraction and hashing (T-018)', () => {
  it('normalizes IPv4, IPv6, and IPv4-mapped IPv6 literals while rejecting hostnames or ports', () => {
    expect(normalizeIpLiteral(' 203.0.113.42 ')).toBe('203.0.113.42');
    expect(normalizeIpLiteral('::ffff:203.0.113.42')).toBe('203.0.113.42');
    expect(normalizeIpLiteral('2001:DB8::1')).toBe('2001:db8::1');
    expect(normalizeIpLiteral('203.0.113.42:8080')).toBeNull();
    expect(normalizeIpLiteral('evil.example.com')).toBeNull();
    expect(normalizeIpLiteral('')).toBeNull();
  });

  it('trusts x-vercel-forwarded-for on Vercel and ignores spoofed x-forwarded-for', () => {
    const headers = new Headers({
      'x-vercel-forwarded-for': '198.51.100.77',
      'x-forwarded-for': '1.2.3.4',
    });

    expect(resolveTrustedClientIp(headers, { VERCEL: '1', NODE_ENV: 'production' })).toBe(
      '198.51.100.77',
    );
  });

  it('refuses unverified x-forwarded-for on non-Vercel production hosts', () => {
    const headers = new Headers({
      'x-forwarded-for': '198.51.100.77',
    });

    expect(resolveTrustedClientIp(headers, { NODE_ENV: 'production' })).toBeNull();
  });

  it('takes the rightmost valid IP from x-forwarded-for in local/test environments', () => {
    const headers = new Headers({
      'x-forwarded-for': '1.1.1.1, 203.0.113.9',
    });

    expect(resolveTrustedClientIp(headers, { NODE_ENV: 'test' })).toBe('203.0.113.9');
  });

  it('produces a 64-hex SHA-256 digest without exposing the raw IP', () => {
    const digestA = hashClientIpForRateLimit('203.0.113.42');
    const digestB = hashClientIpForRateLimit('::ffff:203.0.113.42');

    expect(digestA).toMatch(/^[0-9a-f]{64}$/);
    expect(digestA).toBe(digestB);
    expect(digestA).not.toContain('203.0.113.42');
  });
});
