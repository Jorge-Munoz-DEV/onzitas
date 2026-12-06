export const BRAND_NAME = 'OnZitas' as const;
export const BRAND_SHORT_NAME = 'OnZitas' as const;
export const BRAND_SLUG = 'onzitas' as const;

export const BRAND = {
  name: BRAND_NAME,
  shortName: BRAND_SHORT_NAME,
  prefix: 'On',
  suffix: 'Zitas',
  slug: BRAND_SLUG,
  description: 'Agenda de citas y cola virtual en tiempo real para profesionales.',
  defaultTimezone: 'America/Bogota',
  defaultLocale: 'es-CO',
  currencyCode: 'COP',
  defaultCountryCallingCode: '+57',
} as const;

export type BrandConfig = typeof BRAND;
