import { PLATFORM_NAME } from '@/lib/platform';
import { PLATFORM_APP_NAME } from '@/lib/platform-app';

/** App do super admin (celular e PC). Escopo só /plataforma; abrir o painel de um cliente (suporte) fica fora dele. */
export function GET() {
  return Response.json(
    {
      id: '/plataforma',
      name: `${PLATFORM_NAME} · Admin`,
      short_name: PLATFORM_APP_NAME,
      description: 'Clientes, solicitações, visitas e prospecção.',
      lang: 'pt-BR',
      start_url: '/plataforma',
      scope: '/plataforma',
      display: 'standalone',
      background_color: '#18181B',
      theme_color: '#18181B',
      icons: [
        { src: '/app-icons/admin-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/admin-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/admin-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
