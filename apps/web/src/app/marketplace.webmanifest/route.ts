import { PLATFORM_NAME } from '@/lib/platform';

/**
 * App do cliente: o marketplace (lojas da cidade). As lojas abertas por ele ficam no endereço da
 * plataforma (/c/loja/unidade), dentro do app. O painel tem o próprio app (/painel).
 * Só a página inicial do domínio da plataforma aponta para este manifesto: o link próprio de cada loja não oferece instalar.
 */
export function GET() {
  return Response.json(
    {
      id: '/',
      name: PLATFORM_NAME,
      short_name: PLATFORM_NAME,
      description: 'Peça delivery das lojas da sua cidade.',
      lang: 'pt-BR',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#FFCC00',
      theme_color: '#FFCC00',
      icons: [
        { src: '/app-icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/app-icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
