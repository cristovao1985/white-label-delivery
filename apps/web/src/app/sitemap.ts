import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { LANDINGS } from '@/lib/landings';
import { listedStores, SITE_URL } from '@/lib/seo';

/** Páginas públicas da plataforma e os cardápios das lojas que escolheram aparecer na vitrine. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // na hora do pedido, não na geração do site: as lojas mudam sem publicar de novo
  await connection();
  const paths = ['', '/para-empresas', '/indicar', '/privacidade', ...Object.keys(LANDINGS).map((slug) => `/para-empresas/${slug}`), ...(await listedStores()).map((s) => s.path)];
  return paths.map((p) => ({ url: `${SITE_URL}${p}` }));
}
