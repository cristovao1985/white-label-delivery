import { COURIER_APP_NAME } from '@/lib/courier-app';
import { PLATFORM_NAME } from '@/lib/platform';

/** App do entregador: extrato das lojas para quem ele entrega. Escopo só /entregador. */
export function GET() {
  return Response.json(
    {
      id: '/entregador',
      name: `${PLATFORM_NAME} · Entregador`,
      short_name: COURIER_APP_NAME,
      description: 'Suas entregas e quanto você tem a receber de cada loja.',
      lang: 'pt-BR',
      start_url: '/entregador',
      scope: '/entregador',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#FFFFFF',
      theme_color: '#FFFFFF',
      icons: [
        { src: '/app-icons/entregador-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/entregador-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/entregador-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
