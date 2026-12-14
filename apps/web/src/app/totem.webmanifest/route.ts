import { PLATFORM_NAME } from '@/lib/platform';

/**
 * App do totem de autoatendimento (tablet da loja). Escopo só /totem, em tela cheia (sem barra de
 * endereço, para o cliente não sair do cardápio). Ícone preto, igual ao app do lojista.
 */
export function GET() {
  return Response.json(
    {
      id: '/totem',
      name: `${PLATFORM_NAME} · Totem`,
      short_name: 'Totem',
      description: 'Totem de autoatendimento: o cliente faz o pedido sozinho e paga no caixa.',
      lang: 'pt-BR',
      start_url: '/totem',
      scope: '/totem',
      display: 'fullscreen',
      display_override: ['fullscreen', 'standalone'],
      // totem em pé ou deitado, como a loja montar
      orientation: 'any',
      background_color: '#111111',
      theme_color: '#111111',
      icons: [
        { src: '/app-icons/totem-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/totem-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/totem-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
