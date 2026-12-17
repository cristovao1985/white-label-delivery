'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CustomersView } from '@/components/customers/customers-view';
import { Alert } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';

function Customers() {
  const params = useSearchParams();
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => setStores(list.filter((s) => s.isActive)))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  if (!stores.length) return <p className="text-zinc-600">Cadastre uma loja para ver os clientes.</p>;

  const initial = stores.find((s) => s.id === params.get('loja'))?.id ?? stores[0].id;
  return <CustomersView stores={stores} initialStoreId={initial} initialTab={params.get('aba') === 'fiado' ? 'tabs' : 'list'} />;
}

export default function CustomersPage() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  );
}
