import { PLATFORM_LOGO_TEXT, PLATFORM_NAME } from '@/lib/platform';

/**
 * App do painel da loja (PC, Android e iPhone). Escopo só /painel (o login fica em /painel/entrar),
 * separado do app do marketplace, que cobre o resto do site.
 */
export function GET() {
  return Response.json(
    {
      id: '/painel/',
      name: `${PLATFORM_NAME} · Lojista`,
      short_name: `${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Lojista`,
      description: 'Pedidos, cardápio, entregas e relatórios da sua loja.',
      lang: 'pt-BR',
      start_url: '/painel/pedidos',
      scope: '/painel/',
      display: 'standalone',
      // sempre em pé no celular/tablet (no PC o navegador ignora)
      orientation: 'portrait',
      background_color: '#111111',
      theme_color: '#111111',
      icons: [
        { src: '/app-icons/painel-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/painel-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/painel-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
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
