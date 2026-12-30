/**
 * Endereço do cardápio no site da plataforma: /{cliente} (uma loja só) ou /{cliente}/{unidade}.
 * O proxy reconhece o nome do cliente e abre a mesma página de /c/{cliente}/…, que continua valendo
 * para os links e QR Codes antigos.
 */

/** Primeira parte do endereço das páginas do site (pastas de src/app e de public): nunca é um cliente. Página nova entra aqui e em reserved-slugs.ts da API. */
export const APP_ROUTES = new Set([
  'api', 'app-icons', 'apresentacao', 'buscar', 'c', 'cadastro', 'entrar', 'entrega', 'entregador', 'esqueci-senha', 'fonts', 'fotos', 'garcom', 'indicar', 'monitor', 'painel',
  'para-empresas', 'pedidos', 'plataforma', 'plugin', 'privacidade', 'privacidade-whatsapp', 'redefinir-senha', 'revenda', 'rota', 'totem', 'tv',
]);

/** Caminho do cliente: /pizzaria-teste (com nome igual ao de uma página do site, o caminho antigo). */
export const tenantPath = (slug: string) => (APP_ROUTES.has(slug) ? `/c/${slug}` : `/${slug}`);

/** Cardápio de uma loja a partir do caminho do cliente; com uma loja só, sem o nome da unidade. */
export const storePath = (base: string, storeSlug: string, onlyStore?: boolean) => (onlyStore ? base || '/' : `${base}/${storeSlug}`);
