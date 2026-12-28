import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OxeLoading } from '@/components/catalog/oxe-loading';
import { StoreMenu, storeMenuMetadata } from '@/components/catalog/store-menu';

type Props = PageProps<'/c/[tenant]/[store]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenant, store } = await params;
  return storeMenuMetadata(tenant, store);
}

async function Menu({ params }: { params: Props['params'] }) {
  const { tenant, store } = await params;
  return <StoreMenu tenant={tenant} store={store} />;
}

export default function StorePage({ params }: Props) {
  return (
    <Suspense fallback={<OxeLoading text="Carregando cardápio…" />}>
      <Menu params={params} />
    </Suspense>
  );
}
