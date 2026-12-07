import { describe, expect, it } from 'vitest';
import { BRAND } from '@/config/brand';
import manifest from './manifest';

describe('PWA webmanifest', () => {
  it('derives name, short_name, description, and locale from centralized BRAND config', () => {
    const generated = manifest();

    expect(generated.name).toBe(BRAND.name);
    expect(generated.short_name).toBe(BRAND.shortName);
    expect(generated.description).toBe(BRAND.description);
    expect(generated.lang).toBe(BRAND.defaultLocale);
    expect(generated.display).toBe('standalone');
    expect(generated.start_url).toBe('/hoy');
    expect(generated.icons?.length).toBeGreaterThanOrEqual(2);
  });
});
