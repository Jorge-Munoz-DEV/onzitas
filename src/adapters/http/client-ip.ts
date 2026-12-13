import 'server-only';

import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

export interface HeaderReader {
  get(name: string): string | null;
}

/**
 * Canonicalizes a single IPv4 or IPv6 literal (`::ffff:203.0.113.10` -> `203.0.113.10`)
 * and rejects ports, hostnames, or malformed strings.
 */
export function normalizeIpLiteral(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 64) {
    return null;
  }

  const candidate = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  return isIP(candidate) !== 0 ? candidate : null;
}

function rightmostValidForwardedIp(rawForwardedFor: string | null): string | null {
  if (!rawForwardedFor) {
    return null;
  }
  const segments = rawForwardedFor.split(',');
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const valid = normalizeIpLiteral(segments[index]);
    if (valid) {
      return valid;
    }
  }
  return null;
}

/**
 * Extracts the client IP without blindly trusting spoofable client headers:
 * - On Vercel (`VERCEL=1`), trusts `x-vercel-forwarded-for` (overwritten at the Vercel Edge)
 *   with fallback to `x-real-ip`.
 * - In local/test environments (`NODE_ENV !== 'production'`), accepts `x-real-ip` or the
 *   rightmost valid IP in `x-forwarded-for`.
 * - On non-Vercel production hosts without an explicit trusted proxy flag, returns `null`
 *   so per-phone + PostgREST gateway buckets enforce rate limits without header spoofing.
 */
export function resolveTrustedClientIp(
  headers: HeaderReader,
  envSource: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (envSource.VERCEL === '1') {
    const vercelForwarded = headers.get('x-vercel-forwarded-for');
    if (vercelForwarded) {
      const firstSegment = vercelForwarded.split(',')[0];
      const valid = normalizeIpLiteral(firstSegment);
      if (valid) {
        return valid;
      }
    }
    return normalizeIpLiteral(headers.get('x-real-ip'));
  }

  if (envSource.NODE_ENV !== 'production') {
    return (
      normalizeIpLiteral(headers.get('x-real-ip')) ??
      rightmostValidForwardedIp(headers.get('x-forwarded-for'))
    );
  }

  return null;
}

/**
 * Hashes a canonical client IP with SHA-256 so raw IP addresses are never persisted.
 */
export function hashClientIpForRateLimit(ip: string): string {
  const canonical = normalizeIpLiteral(ip);
  if (!canonical) {
    throw new Error('Cannot hash an invalid IP literal for rate limiting.');
  }
  return createHash('sha256').update(`ip:${canonical}`, 'utf8').digest('hex');
}
