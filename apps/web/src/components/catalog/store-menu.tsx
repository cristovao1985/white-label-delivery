import 'server-only';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Storefront } from '@/components/catalog/storefront';
import { brandStyle, fetchPublic, type PublicMenu } from '@/lib/catalog';
import { storePath, tenantPath } from '@/lib/catalog-path';
import { catalogBase } from '@/lib/catalog-server';
import { isDemoStore, SITE_URL } from '@/lib/seo';

export async function storeMenuMetadata(tenant: string, store: string): Promise<Metadata> {
  const data = await fetchPublic<PublicMenu>(`/${tenant}/stores/${store}`);
  if (!data) return { title: 'Loja não encontrada' };
  // o mesmo cardápio abre com ?origem=instagram, ?mesa=3, no link antigo…: o Google deve guardar um endereço só (no domínio próprio da loja, quem manda é ele)
  const base = await catalogBase(tenant);
  return {
    ...(base ? { alternates: { canonical: `${SITE_URL}${storePath(tenantPath(data.tenantSlug), data.store.slug, data.onlyStore)}` } } : {}),
    title: `${data.branding.displayName}: cardápio e pedidos em ${data.store.city}, ${data.store.state}`,
    description: `Peça online: ${data.categories.map((c) => c.name).join(', ')}`.slice(0, 160),
    ...(isDemoStore(data.tenantSlug, data.store.slug) ? { robots: { index: false } } : {}),
    icons: data.branding.faviconUrl ? [data.branding.faviconUrl] : undefined,
  };
}

/** Cardápio de uma loja, aberto pelo link da unidade ou, com uma loja só, pelo link do cliente. */
export async function StoreMenu({ tenant, store }: { tenant: string; store: string }) {
  const data = await fetchPublic<PublicMenu>(`/${tenant}/stores/${store}`);
  if (!data) notFound();
  const base = await catalogBase(tenant);
  return (
    <div style={brandStyle(data.branding)} className="min-h-screen bg-zinc-50">
      <Storefront menu={data} tenantKey={tenant} base={base} />
    </div>
  );
}
