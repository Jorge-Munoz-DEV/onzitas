// Keep in sync with public.is_reserved_business_slug() in
// supabase/migrations/20261207000000_atomic_professional_onboarding.sql
export const RESERVED_BUSINESS_SLUGS = [
  'login',
  'onboarding',
  'app',
  'hoy',
  'agenda',
  'servicios',
  'perfil',
  'api',
  't',
  'admin',
  'privacy',
  'terms',
  'manifest-webmanifest',
  'reservar',
  'cola',
  'auth',
  'callback',
  '_next',
  'favicon-ico',
  'icon',
  'apple-icon',
  'opengraph-image',
  'twitter-image',
  'robots-txt',
  'sitemap-xml',
  'sw-js',
] as const;

export type ReservedBusinessSlug = (typeof RESERVED_BUSINESS_SLUGS)[number];

export function isReservedBusinessSlug(slug: string): boolean {
  return RESERVED_BUSINESS_SLUGS.includes(slug as ReservedBusinessSlug);
}

export function suggestBusinessSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');

  return slug.length >= 3 ? slug : 'mi-negocio';
}

export function isValidBusinessSlug(slug: string): boolean {
  return (
    slug.length >= 3 &&
    slug.length <= 40 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    !isReservedBusinessSlug(slug)
  );
}
