import { cacheLife } from 'next/cache';
import { COMPANY } from './company';
import { SERVER_API_URL } from './catalog';
import { storePath, tenantPath } from './catalog-path';
import { PLATFORM_LOGO_TEXT, PLATFORM_NAME } from './platform';
import { PRESENTATIONS } from './presentations';

/** Endereço público do site, sem barra no fim (mapa do site, endereço oficial das páginas). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://oxedelivery.com').replace(/\/+$/, '');

/** Título, descrição e endereço oficial, iguais no Google e no link enviado pelo WhatsApp. */
export function pageMeta(path: string, title: string, description: string) {
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}${path}` },
    openGraph: { title, description, url: `${SITE_URL}${path}`, siteName: PLATFORM_NAME, locale: 'pt_BR', type: 'website' as const, images: [{ url: `${SITE_URL}/app-icons/icon-512.png`, width: 512, height: 512 }] },
  };
}

/** Quem é a empresa, para os buscadores. Só o que estiver preenchido em lib/company. */
export const organizationData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${SITE_URL}/#empresa`,
      name: PLATFORM_NAME,
      alternateName: PLATFORM_LOGO_TEXT,
      url: SITE_URL,
      logo: `${SITE_URL}/app-icons/icon-512.png`,
      description: 'Cardápio digital com a marca da loja, pedidos de delivery, mesa e balcão no mesmo painel, sem comissão nos pedidos do próprio link.',
      ...(COMPANY.legalName ? { legalName: COMPANY.legalName } : {}),
      ...(COMPANY.email ? { email: COMPANY.email } : {}),
      ...(COMPANY.whatsapp ? { telephone: `+55${COMPANY.whatsapp}` } : {}),
    },
    { '@type': 'WebSite', '@id': `${SITE_URL}/#site`, url: SITE_URL, name: PLATFORM_NAME, inLanguage: 'pt-BR', publisher: { '@id': `${SITE_URL}/#empresa` } },
  ],
};

export interface ListedStore {
  name: string;
  path: string;
  city: string;
  state: string;
}

async function publicJson<T>(path: string): Promise<T> {
  const res = await fetch(`${SERVER_API_URL}/public/marketplace${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Vitrine: ${res.status}`);
  return res.json();
}

/** Lojas que escolheram aparecer na vitrine. API fora do ar: lista vazia, e tenta de novo em minutos. */
export async function listedStores(): Promise<ListedStore[]> {
  'use cache';
  try {
    const cities = await publicJson<{ city: string; state: string }[]>('/cities');
    const lists = await Promise.all(
      cities.map((c) => publicJson<{ tenantSlug: string; storeSlug: string; onlyStore?: boolean; brandName: string; storeName: string; neighborhood: string; city: string; state: string }[]>(`/stores?${new URLSearchParams({ city: c.city, state: c.state })}`)),
    );
    cacheLife('hours');
    const stores = lists.flat().filter((s) => !isDemoStore(s.tenantSlug, s.storeSlug));
    // marca com mais de uma loja: o bairro diferencia
    const repeated = (s: (typeof stores)[number]) => stores.filter((o) => o.tenantSlug === s.tenantSlug).length > 1;
    return stores.map((s) => ({ name: repeated(s) ? `${s.brandName} · ${s.neighborhood || s.storeName}` : s.brandName, path: storePath(tenantPath(s.tenantSlug), s.storeSlug, s.onlyStore), city: s.city, state: s.state }));
  } catch (e) {
    console.warn('Lojas para os buscadores:', e);
    cacheLife('minutes');
    return [];
  }
}

/** lojas de teste e as montadas para uma apresentação não vão para os buscadores */
export const isDemoStore = (tenant: string, store: string) =>
  /(^|-)teste(-|$)/.test(tenant) || Object.values(PRESENTATIONS).some((p) => p.demo.tenant === tenant && p.demo.store === store);
