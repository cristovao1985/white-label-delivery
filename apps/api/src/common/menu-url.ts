/**
 * Endereço público do cardápio da loja, igual ao do painel (apps/web/src/lib/catalog-link.ts):
 * domínio próprio do cliente ou, sem ele, o endereço da plataforma (APP_URL).
 */
export function menuUrl(s: { tenantSlug: string; customDomain: string | null; storeSlug: string }) {
  const store = encodeURIComponent(s.storeSlug);
  if (s.customDomain) return `https://${s.customDomain}/${store}`;
  const app = (process.env.APP_URL || process.env.WEB_ORIGIN?.split(',')[0] || '').trim().replace(/\/$/, '');
  // sem https (ambiente local ou servidor mal configurado): melhor sem link do que um que não abre
  return app.startsWith('https://') ? `${app}/c/${encodeURIComponent(s.tenantSlug)}/${store}` : null;
}
