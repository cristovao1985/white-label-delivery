import { tenantPath } from './catalog-path';

/**
 * Link do catálogo de um cliente, para o painel mostrar, copiar e pôr no QR Code.
 * - Com endereço do catálogo (subdomínio ou domínio próprio, definido na plataforma):
 *     https://ps-delivery.oxedelivery.com/loja-1   (ou só https://ps-delivery.oxedelivery.com com uma loja)
 * - Sem: https://oxedelivery.com/ps-delivery/loja-1 (ou só https://oxedelivery.com/ps-delivery com uma loja)
 */
export function catalogUrl(brand: { slug?: string | null; customDomain?: string | null }, storeSlug?: string | null) {
  const store = storeSlug ? `/${storeSlug}` : '';
  if (brand.customDomain) return `https://${brand.customDomain}${store}`;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return brand.slug ? `${origin}${tenantPath(brand.slug)}${store}` : '';
}

/** Link mais curto possível: com uma loja só, sem o nome da unidade (o site abre direto nela). */
export function shortCatalogUrl(brand: { slug?: string | null; customDomain?: string | null }, storeSlug: string | null | undefined, storeCount: number) {
  return catalogUrl(brand, storeCount === 1 ? null : storeSlug);
}
