import { WAITER_APP_NAME } from '@/lib/waiter-app';
import { PLATFORM_NAME } from '@/lib/platform';

/** Site do garçom, instalável no celular. Escopo só /garcom. */
export function GET() {
  return Response.json(
    {
      id: '/garcom',
      name: `${PLATFORM_NAME} · Garçom`,
      short_name: WAITER_APP_NAME,
      description: 'Lance os pedidos das mesas pelo celular.',
      lang: 'pt-BR',
      start_url: '/garcom',
      scope: '/garcom',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#FFFFFF',
      theme_color: '#FFFFFF',
      icons: [
        { src: '/app-icons/garcom-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/garcom-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/garcom-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
