import type { MetadataRoute } from 'next';
import { BRAND } from '@/config/brand';
import { DEFAULT_PRIVATE_PATH } from '@/core';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name,
    short_name: BRAND.shortName,
    description: BRAND.description,
    start_url: DEFAULT_PRIVATE_PATH,
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F7F4EF',
    theme_color: '#18181B',
    lang: BRAND.defaultLocale,
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
