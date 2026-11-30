'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { SalesReportView } from '@/components/reports/sales-report';
import { Alert } from '@/components/ui';
import { api, type StoreSummary } from '@/lib/api';

function Reports() {
  const fromBoard = useSearchParams().get('loja');
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => setStores(list.filter((s) => s.isActive)))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  if (!stores.length) return <p className="text-zinc-600">Cadastre uma loja para ver os relatórios.</p>;

  const initial = stores.find((s) => s.id === fromBoard)?.id ?? stores[0].id;
  return <SalesReportView stores={stores} initialStoreId={initial} />;
}

export default function ReportsPage() {
  return (
    <Suspense>
      <Reports />
    </Suspense>
  );
}
