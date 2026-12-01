import { PLATFORM_NAME } from '@/lib/platform';

/**
 * Manifesto do app instalável do painel (PC, Android e iPhone).
 * Só as páginas do painel e do login apontam para ele: o catálogo dos clientes não vira app.
 */
export function GET() {
  return Response.json(
    {
      id: '/painel',
      name: `${PLATFORM_NAME} · Painel`,
      short_name: PLATFORM_NAME,
      description: 'Pedidos, cardápio, entregas e relatórios da sua loja.',
      lang: 'pt-BR',
      start_url: '/painel/pedidos',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#FFCC00',
      theme_color: '#111111',
      icons: [
        { src: '/app-icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [
        { name: 'Pedidos', url: '/painel/pedidos' },
        { name: 'Cardápio', url: '/painel/cardapio' },
        { name: 'Entregadores', url: '/painel/entregadores' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
