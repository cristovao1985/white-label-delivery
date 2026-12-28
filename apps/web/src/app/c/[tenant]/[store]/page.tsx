import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OxeLoading } from '@/components/catalog/oxe-loading';
import { Storefront } from '@/components/catalog/storefront';
import { brandStyle, fetchPublic, type PublicMenu } from '@/lib/catalog';
import { catalogBase } from '@/lib/catalog-server';
import { isDemoStore, SITE_URL } from '@/lib/seo';

type Props = PageProps<'/c/[tenant]/[store]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, store } = await params;
  const data = await fetchPublic<PublicMenu>(`/${tenant}/stores/${store}`);
  if (!data) return { title: 'Loja não encontrada' };
  // o mesmo cardápio abre com ?origem=instagram, ?mesa=3…: o Google deve guardar um endereço só (no domínio próprio da loja, quem manda é ele)
  const base = await catalogBase(tenant);
  return {
    ...(base ? { alternates: { canonical: `${SITE_URL}/c/${data.tenantSlug}/${data.store.slug}` } } : {}),
    title: `${data.branding.displayName}: cardápio e pedidos em ${data.store.city}, ${data.store.state}`,
    description: `Peça online: ${data.categories.map((c) => c.name).join(', ')}`.slice(0, 160),
    ...(isDemoStore(data.tenantSlug, data.store.slug) ? { robots: { index: false } } : {}),
    icons: data.branding.faviconUrl ? [data.branding.faviconUrl] : undefined,
  };
}

async function Menu({ params }: { params: Props['params'] }) {
  const { tenant, store } = await params;
  const data = await fetchPublic<PublicMenu>(`/${tenant}/stores/${store}`);
  if (!data) notFound();
  const base = await catalogBase(tenant);
  return (
    <div style={brandStyle(data.branding)} className="min-h-screen bg-zinc-50">
      <Storefront menu={data} tenantKey={tenant} base={base} />
    </div>
  );
}

export default function StorePage({ params }: Props) {
  return (
    <Suspense fallback={<OxeLoading text="Carregando cardápio…" />}>
      <Menu params={params} />
    </Suspense>
  );
}
