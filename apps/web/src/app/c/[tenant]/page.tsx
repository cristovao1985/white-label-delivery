import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ActiveOrderBanner } from '@/components/catalog/my-orders';
import { OxeLoading } from '@/components/catalog/oxe-loading';
import { StoreMenu, storeMenuMetadata } from '@/components/catalog/store-menu';
import { brandStyle, fetchPublic, type PublicTenant } from '@/lib/catalog';
import { catalogBase } from '@/lib/catalog-server';
import { cleanSource, withSource } from '@/lib/order-source';

export async function generateMetadata({ params }: PageProps<'/c/[tenant]'>): Promise<Metadata> {
  const { tenant } = await params;
  const data = await fetchPublic<PublicTenant>(`/${tenant}`);
  if (data?.stores.length === 1) return storeMenuMetadata(tenant, data.stores[0].slug);
  return data
    ? { title: data.branding.displayName, icons: data.branding.faviconUrl ? [data.branding.faviconUrl] : undefined }
    : { title: 'Loja não encontrada' };
}

async function StoreList({ params, searchParams }: { params: PageProps<'/c/[tenant]'>['params']; searchParams: PageProps<'/c/[tenant]'>['searchParams'] }) {
  const { tenant } = await params;
  // link marcado (?origem=instagram): a marcação segue para o cardápio da unidade
  const sp = await searchParams;
  const origem = cleanSource(sp.origem ?? sp.utm_source);
  const data = await fetchPublic<PublicTenant>(`/${tenant}`);
  if (!data) notFound();
  // uma loja só: o cardápio abre aqui mesmo, sem redirecionar
  if (data.stores.length === 1) return <StoreMenu tenant={tenant} store={data.stores[0].slug} />;
  const base = await catalogBase(tenant);

  const { branding } = data;
  return (
    <div style={brandStyle(branding)} className="min-h-screen bg-zinc-50">
      <header className="bg-brand-secondary px-4 pb-10 pt-12 text-center text-brand-secondary-contrast">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="mx-auto mb-3 h-20 w-20 rounded-2xl bg-white object-contain" />
        ) : (
          <div className="mx-auto mb-3 flex h-20 w-20 items-center justify-center rounded-2xl bg-brand text-3xl font-bold text-brand-contrast">
            {branding.displayName[0]}
          </div>
        )}
        <h1 className="text-2xl font-semibold">{branding.displayName}</h1>
        <p className="mt-1 opacity-80">Escolha a unidade mais perto de você</p>
      </header>
      <ul className="mx-auto -mt-6 flex max-w-xl flex-col gap-3 px-4 pb-10">
        <li className="empty:hidden">
          <ActiveOrderBanner tenantKey={tenant} base={base} className="" />
        </li>
        {data.stores.map((s) => (
          <li key={s.slug}>
            <Link href={withSource(`${base}/${s.slug}`, origem)} className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 hover:ring-brand">
              <div className="flex-1">
                <div className="font-semibold">{s.name}</div>
                <div className="text-sm text-zinc-500">
                  {s.street}, {s.number} · {s.neighborhood}, {s.city}
                </div>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.isOpenNow ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-100 text-zinc-600'}`}>
                {s.isOpenNow ? 'Aberta' : 'Fechada'}
              </span>
            </Link>
          </li>
        ))}
        {data.stores.length === 0 && <li className="text-center text-zinc-500">Nenhuma unidade disponível no momento.</li>}
      </ul>
    </div>
  );
}

export default function TenantPage({ params, searchParams }: PageProps<'/c/[tenant]'>) {
  return (
    <Suspense fallback={<OxeLoading text="Carregando cardápio…" />}>
      <StoreList params={params} searchParams={searchParams} />
    </Suspense>
  );
}
