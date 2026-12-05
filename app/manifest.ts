import type { MetadataRoute } from 'next';

export const dynamic = 'force-static'; // required for output: 'export'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Student Financial Hub',
    short_name: 'FinHub',
    description: 'Local-first finance tracker for Hong Kong students',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#020617',
    theme_color: '#020617',
    icons: [
      { src: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
