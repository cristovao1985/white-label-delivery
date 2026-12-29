import { NextResponse, type NextRequest } from 'next/server';
import { APP_ROUTES } from '@/lib/catalog-path';

/**
 * Catálogo white label por endereço:
 *   suaplataforma.com.br/pizzaria         -> /c/pizzaria                 (link curto: o que não é página do site é cliente)
 *   pizzaria.suaplataforma.com.br/centro  -> /c/pizzaria/centro          (subdomínio = slug do cliente ou o nome curto salvo no endereço dele)
 *   pedidos.pizzariax.com.br/centro       -> /c/pedidos.pizzariax.com.br/centro (domínio próprio; a API resolve)
 *   pizzaria.localhost:3000/centro        -> /c/pizzaria/centro          (desenvolvimento)
 *
 * O painel continua no domínio principal (PLATFORM_HOSTS).
 */
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? 'suaplataforma.com.br';
const PLATFORM_HOSTS = new Set(
  (process.env.PLATFORM_HOSTS ?? `localhost,127.0.0.1,${ROOT_DOMAIN},www.${ROOT_DOMAIN},app.${ROOT_DOMAIN}`).split(',').map((h) => h.trim()),
);
// Caminhos do painel que não viram catálogo, mesmo num domínio de cliente
const PANEL_PATHS = ['/painel', '/entrar', '/cadastro', '/esqueci-senha', '/redefinir-senha', '/entrega', '/rota', '/monitor', '/totem', '/tv', '/c/'];

function tenantKeyFromHost(host: string): string | null {
  if (PLATFORM_HOSTS.has(host)) return null;
  if (host.endsWith(`.${ROOT_DOMAIN}`)) return host.slice(0, -ROOT_DOMAIN.length - 1);
  if (host.endsWith('.localhost')) return host.slice(0, -'.localhost'.length);
  return host; // domínio próprio
}

export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  // nunca confiar neste cabeçalho vindo de fora
  headers.delete('x-catalog-base');

  const host = (request.headers.get('host') ?? '').split(':')[0].toLowerCase();
  const key = tenantKeyFromHost(host);
  const { pathname } = request.nextUrl;

  // endereço antigo do login (links de e-mail e do site): o login fica dentro do app do painel
  if (pathname === '/entrar' || pathname === '/entrar/') {
    const url = request.nextUrl.clone();
    url.pathname = '/painel/entrar';
    return NextResponse.redirect(url, 308);
  }

  // link curto no site da plataforma: /pizzaria, /pizzaria/centro, /pizzaria/pedido/…
  if (!key) {
    const slug = pathname.split('/')[1].toLowerCase();
    if (/^[a-z0-9-]+$/.test(slug) && !APP_ROUTES.has(slug)) {
      headers.set('x-catalog-base', `/${slug}`);
      const url = request.nextUrl.clone();
      url.pathname = `/c/${slug}${pathname.slice(slug.length + 1)}`;
      return NextResponse.rewrite(url, { request: { headers } });
    }
  }

  if (!key || PANEL_PATHS.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))) {
    return NextResponse.next({ request: { headers } });
  }

  headers.set('x-catalog-base', '');
  const url = request.nextUrl.clone();
  url.pathname = `/c/${encodeURIComponent(key)}${pathname === '/' ? '' : pathname}`;
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  // tudo, menos arquivos internos do Next e arquivos estáticos
  matcher: ['/((?!_next/|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};
