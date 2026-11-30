import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Storefront } from '@/components/catalog/storefront';
import { brandStyle, fetchPublic, type PublicMenu } from '@/lib/catalog';
import { catalogBase } from '@/lib/catalog-server';

type Props = PageProps<'/c/[tenant]/[store]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, store } = await params;
  const data = await fetchPublic<PublicMenu>(`/${tenant}/stores/${store}`);
  if (!data) return { title: 'Loja não encontrada' };
  return {
    title: `${data.branding.displayName} · ${data.store.name}`,
    description: `Peça online: ${data.categories.map((c) => c.name).join(', ')}`,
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
    <Suspense fallback={<div className="p-10 text-center text-zinc-400">Carregando cardápio…</div>}>
      <Menu params={params} />
    </Suspense>
  );
}
