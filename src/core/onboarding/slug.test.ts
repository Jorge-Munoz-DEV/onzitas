import { describe, expect, it } from 'vitest';
import { isValidBusinessSlug, suggestBusinessSlug } from './slug';

describe('business slug helpers', () => {
  it('suggests a readable lowercase slug and removes accents', () => {
    expect(suggestBusinessSlug('Café & Bienestar Norte')).toBe('cafe-bienestar-norte');
  });

  it('uses a safe fallback for names without enough slug characters', () => {
    expect(suggestBusinessSlug('Á')).toBe('mi-negocio');
  });

  it('validates length, format and reserved application paths', () => {
    expect(isValidBusinessSlug('estudio-luna')).toBe(true);
    expect(isValidBusinessSlug('ab')).toBe(false);
    expect(isValidBusinessSlug('Estudio Luna')).toBe(false);
    expect(isValidBusinessSlug('onboarding')).toBe(false);
    expect(isValidBusinessSlug('manifest-webmanifest')).toBe(false);
  });
});
