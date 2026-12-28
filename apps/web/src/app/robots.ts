import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

/** áreas com login e aparelhos da loja: nada para mostrar em busca */
const PRIVATE = ['/painel', '/plataforma', '/revenda', '/garcom', '/entregador', '/monitor', '/totem', '/tv', '/rota', '/entrega'];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', ...PRIVATE.flatMap((p) => [`${p}$`, `${p}/`])] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
