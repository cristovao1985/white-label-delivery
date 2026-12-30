/**
 * Endereços que não podem virar cliente: o cardápio abre em plataforma/{slug}, então o nome de
 * uma página do site (apps/web/src/lib/catalog-path.ts, APP_ROUTES) ou de um subdomínio nosso não serve.
 */
export const RESERVED_SLUGS = new Set([
  // páginas do site
  'api', 'app-icons', 'apresentacao', 'c', 'cadastro', 'entrar', 'entrega', 'entregador', 'esqueci-senha', 'fonts', 'fotos', 'garcom', 'indicar', 'monitor', 'painel',
  'para-empresas', 'plataforma', 'plugin', 'privacidade-whatsapp', 'redefinir-senha', 'revenda', 'rota', 'totem', 'tv',
  // subdomínios
  'www', 'app', 'admin', 'static', 'cdn', 'mail',
  // páginas que ainda podem existir
  'ajuda', 'blog', 'buscar', 'cardapio', 'cidades', 'contato', 'cozinha', 'login', 'lojas', 'marketplace', 'pedido', 'pedidos', 'planos', 'precos', 'privacidade', 'sobre', 'suporte', 'termos', 'vitrine',
]);
