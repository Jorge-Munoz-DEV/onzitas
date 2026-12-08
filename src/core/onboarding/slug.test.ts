import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isReservedBusinessSlug,
  isValidBusinessSlug,
  RESERVED_BUSINESS_SLUGS,
  suggestBusinessSlug,
} from './slug';

describe('business slug helpers', () => {
  it('suggests a readable lowercase slug and removes accents', () => {
    expect(suggestBusinessSlug('Café & Bienestar Norte')).toBe('cafe-bienestar-norte');
  });

  it('uses a safe fallback for names without enough slug characters', () => {
    expect(suggestBusinessSlug('Á')).toBe('mi-negocio');
  });

  it('truncates long names at 40 characters without a trailing hyphen', () => {
    const suggested = suggestBusinessSlug(`${'suavemente '.repeat(6)}`);
    expect(suggested.length).toBeLessThanOrEqual(40);
    expect(suggested.endsWith('-')).toBe(false);
    expect(isValidBusinessSlug(suggested)).toBe(true);
  });

  it('validates length boundaries and URL-safe format', () => {
    expect(isValidBusinessSlug('abc')).toBe(true);
    expect(isValidBusinessSlug('a'.repeat(40))).toBe(true);
    expect(isValidBusinessSlug('a'.repeat(41))).toBe(false);
    expect(isValidBusinessSlug('ab')).toBe(false);
    expect(isValidBusinessSlug('estudio-luna')).toBe(true);
    expect(isValidBusinessSlug('estudio--luna')).toBe(false);
    expect(isValidBusinessSlug('-estudio')).toBe(false);
    expect(isValidBusinessSlug('estudio-')).toBe(false);
    expect(isValidBusinessSlug('Estudio Luna')).toBe(false);
    expect(isValidBusinessSlug('estudio_luna')).toBe(false);
    expect(isValidBusinessSlug('café')).toBe(false);
  });

  it('rejects every reserved application route and metadata slug', () => {
    for (const reserved of RESERVED_BUSINESS_SLUGS) {
      expect(isReservedBusinessSlug(reserved)).toBe(true);
      expect(isValidBusinessSlug(reserved)).toBe(false);
    }
    expect(isReservedBusinessSlug('estudio-luna')).toBe(false);
  });

  it('keeps the SQL reserved slug list in sync with the TypeScript list', () => {
    const migrationPath = join(
      process.cwd(),
      'supabase/migrations/20261207000000_atomic_professional_onboarding.sql',
    );
    const migration = readFileSync(migrationPath, 'utf8');
    const match = migration.match(/p_slug = any \(array\[([\s\S]*?)\]::text\[\]\)/);

    expect(match?.[1]).toBeDefined();
    const sqlSlugs = Array.from(match?.[1]?.matchAll(/'([a-z0-9_-]+)'/g) ?? [], (item) => item[1]);

    expect(new Set(sqlSlugs)).toEqual(new Set(RESERVED_BUSINESS_SLUGS));
    expect(sqlSlugs).toHaveLength(RESERVED_BUSINESS_SLUGS.length);
  });
});
