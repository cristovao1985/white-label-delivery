import { RESERVED_SLUGS } from './reserved-slugs';

/**
 * Endereço público do cardápio da loja, igual ao do painel (apps/web/src/lib/catalog-link.ts):
 * domínio próprio do cliente ou, sem ele, o endereço da plataforma (APP_URL).
 * Com uma loja só, sem o nome da unidade.
 */
export function menuUrl(s: { tenantSlug: string; customDomain: string | null; storeSlug: string; onlyStore?: boolean }) {
  const store = s.onlyStore ? '' : `/${encodeURIComponent(s.storeSlug)}`;
  if (s.customDomain) return `https://${s.customDomain}${store}`;
  const app = (process.env.APP_URL || process.env.WEB_ORIGIN?.split(',')[0] || '').trim().replace(/\/$/, '');
  // sem https (ambiente local ou servidor mal configurado): melhor sem link do que um que não abre
  return app.startsWith('https://') ? `${app}/${RESERVED_SLUGS.has(s.tenantSlug) ? 'c/' : ''}${encodeURIComponent(s.tenantSlug)}${store}` : null;
}
